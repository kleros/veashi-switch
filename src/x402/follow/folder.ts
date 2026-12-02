// The agreement folder of a disputed payment, opened the way jurors open it: through the Court's IPFS gateway. The
// buyer pins it when disputing (one folder: agreement.json and the file the buyer received, named delivered.<ext>), and
// its URI is the payment's agreementURI. The buyer chooses what is uploaded, so the page states what the files say
// and how they hash, never that the merchant sent them. A file the gateway could not give (a timeout, a 5xx) is recorded
// as a failed read, apart from a file that is not there, so the page never states an absence it did not see.
import { bytesToHex, hexToBigInt, keccak256 } from "viem";
import { X402 } from "../config";

/** The SDK's names (kleros-x402 sdk: AGREEMENT_FILE_NAME, DELIVERED_FILE_STEM). */
export const AGREEMENT_FILE = "agreement.json";
const DELIVERED_STEM = "delivered";

/** The `<cid>[/path]` of an IPFS URI (`/ipfs/<cid>`, `ipfs://<cid>`, `<cid>`), or null for anything else. */
export function ipfsPath(uri: string): string | null {
  const path = uri
    .trim()
    .replace(/^ipfs:\/\//, "")
    .replace(/^\/ipfs\//, "")
    .replace(/\/+$/, "");
  const [cid, ...rest] = path.split("/");
  const ok = /^[A-Za-z0-9]{10,}$/.test(cid) && rest.every((s) => /^[A-Za-z0-9._-]+$/.test(s) && !/^\.+$/.test(s));
  return ok ? path : null;
}

/** The gateway URL jurors open for an IPFS path. */
export const gatewayUrl = (path: string) => `${X402.ipfsGateway}/ipfs/${path}`;

/** The delivered file's name from the gateway's directory listing: `delivered` plus the extension it was pinned with. */
export function deliveredNameFromListing(html: string): string | null {
  const m = new RegExp(`>(${DELIVERED_STEM}(?:\\.[A-Za-z0-9]{1,16})?)</a>`).exec(html);
  return m ? m[1] : null;
}

/** True when the listing is a folder that holds the agreement file. */
export const listingHasAgreement = (html: string) => html.includes(`>${AGREEMENT_FILE}</a>`);

export interface Offer {
  /** The offer's own words for the file (merchant text: shown as text only). */
  description?: string;
  /** The SHA-256 the offer names for the file. */
  sha256?: string;
}

/** What the agreement file says about the offer: `{"nonce":…,"paymentRequired":{…"resource":{"description":…}}}`. */
export function offerOf(agreementText: string): Offer {
  let description: string | undefined;
  try {
    const parsed = JSON.parse(agreementText) as { paymentRequired?: { resource?: { description?: unknown } } };
    const d = parsed.paymentRequired?.resource?.description;
    if (typeof d === "string") description = d;
  } catch {
    // not JSON: look for a hash in the text as it is
  }
  const m = /SHA-256.{0,40}?\b([0-9a-fA-F]{64})\b/.exec(description ?? agreementText);
  return { ...(description && { description }), ...(m && { sha256: m[1].toLowerCase() }) };
}

/** True when the agreement's keccak256 is the payment's salt: the agreement the payment was signed with. */
export const agreementMatchesSalt = (bytes: Uint8Array, salt: bigint) => hexToBigInt(keccak256(bytes)) === salt;

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest)).slice(2);
}

/** A file read through the gateway, or why not: "missing" when the gateway says it is not there (404). */
export type Fetched = Uint8Array | "missing" | "failed";

/** GET with a time limit and a size cap. A 404 is "missing"; a timeout, another error or an oversize file "failed". */
export async function fetchCapped(url: string, maxBytes: number, timeoutMs = 20_000, get: typeof fetch = fetch): Promise<Fetched> {
  try {
    const res = await get(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 404 || res.status === 410) return "missing";
    if (!res.ok || !res.body) return "failed";
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      await res.body.cancel();
      return "failed";
    }
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        return "failed";
      }
      parts.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  } catch {
    return "failed";
  }
}

const isBytes = (f: Fetched): f is Uint8Array => f instanceof Uint8Array;

export interface FolderView {
  /** The agreementURI as recorded, shown as text when it is not an IPFS URI. */
  uri: string;
  folderUrl?: string;
  agreementUrl?: string;
  delivered?: { name: string; url: string; sha256?: string; isImage: boolean };
  offer?: Offer;
  /** keccak256(agreement) equals the payment's salt; undefined when the agreement could not be read. */
  saltMatches?: boolean;
  /**
   * The pinned file hashes to the SHA-256 the agreement names. Set only for the agreement the payment was signed with
   * (`saltMatches`): another agreement.json could name any hash.
   */
  hashMatches?: boolean;
  /** Reads the gateway did not answer: nothing can be said about what they would have shown. */
  failed?: { listing?: true; agreement?: true; delivered?: true };
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif)$/i;
/** The pin function takes files of at most 2 MB; a little more for the listing's own overhead. */
const MAX_DELIVERED = 2_200_000;
const MAX_AGREEMENT = 64_000;
/** The gateway's directory page carries its own styles and icons: about 250 kB for two files. */
const MAX_LISTING = 1_000_000;

/**
 * Reads the folder the way jurors do. Folder or single file, as the URI points: the SDK pins a folder when the buyer
 * disputes with the delivered file, the agreement alone otherwise.
 */
/** The name the SDK gives a delivered PNG: what the dispute flow of this demo pins. Tried when the listing fails. */
const DELIVERED_GUESS = `${DELIVERED_STEM}.png`;

export async function readFolder(uri: string, salt: bigint, get: typeof fetch = fetch): Promise<FolderView> {
  const path = ipfsPath(uri);
  if (!path) return { uri };
  const failed: NonNullable<FolderView["failed"]> = {};
  const listing = await fetchCapped(`${gatewayUrl(path)}/`, MAX_LISTING, undefined, get);
  const html = isBytes(listing) ? new TextDecoder().decode(listing) : "";
  if (listing === "failed") failed.listing = true;
  // Without the listing, the agreement is still tried where the SDK puts it in a folder, and the link points there.
  let isFolder = listingHasAgreement(html);
  let agreementUrl = isFolder || failed.listing ? `${gatewayUrl(path)}/${AGREEMENT_FILE}` : gatewayUrl(path);
  let agreement = await fetchCapped(agreementUrl, MAX_AGREEMENT, undefined, get);
  if (failed.listing && isBytes(agreement)) isFolder = true;
  else if (failed.listing && agreement === "missing") {
    agreementUrl = gatewayUrl(path); // a single file, not a folder
    agreement = await fetchCapped(agreementUrl, MAX_AGREEMENT, undefined, get);
  }
  const view: FolderView = { uri, agreementUrl, ...(isFolder && { folderUrl: gatewayUrl(path) }) };
  if (isBytes(agreement)) {
    view.saltMatches = agreementMatchesSalt(agreement, salt);
    view.offer = offerOf(new TextDecoder().decode(agreement));
  } else if (agreement === "failed") failed.agreement = true;

  const name = isFolder ? (deliveredNameFromListing(html) ?? (failed.listing ? DELIVERED_GUESS : null)) : null;
  if (name) {
    const url = `${gatewayUrl(path)}/${name}`;
    const file = await fetchCapped(url, MAX_DELIVERED, undefined, get);
    if (isBytes(file)) {
      const sha256 = await sha256Hex(file);
      view.delivered = { name, url, isImage: IMAGE.test(name), sha256 };
      if (view.saltMatches && view.offer?.sha256) view.hashMatches = sha256 === view.offer.sha256;
    } else if (file === "failed" || failed.listing) {
      // listed but unreadable, or only guessed while the listing was down: unknown, not absent
      failed.delivered = true;
      if (!failed.listing) view.delivered = { name, url, isImage: IMAGE.test(name) };
    }
  }
  if (Object.keys(failed).length > 0) view.failed = failed;
  return view;
}
