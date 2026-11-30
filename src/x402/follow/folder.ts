// The agreement folder of a disputed payment, opened the way jurors open it: through the Court's IPFS gateway. The
// buyer pins it when disputing (one folder: agreement.json and the file the buyer received, named delivered.<ext>), and
// its URI is the payment's agreementURI. The buyer chooses what is uploaded, so the page states what the files say
// and how they hash, never that the merchant sent them. Everything here fails soft: a missing piece is left out.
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

/** GET with a time limit and a size cap; null on any failure. */
export async function fetchCapped(url: string, maxBytes: number, timeoutMs = 20_000): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !res.body) return null;
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      await res.body.cancel();
      return null;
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
        return null;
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
    return null;
  }
}

export interface FolderView {
  /** The agreementURI as recorded, shown as text when it is not an IPFS URI. */
  uri: string;
  folderUrl?: string;
  agreementUrl?: string;
  delivered?: { name: string; url: string; sha256?: string; isImage: boolean };
  offer?: Offer;
  /** keccak256(agreement) equals the payment's salt; undefined when the agreement could not be read. */
  saltMatches?: boolean;
  /** The pinned file hashes to the SHA-256 the offer names; undefined when either is unknown. */
  hashMatches?: boolean;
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
export async function readFolder(uri: string, salt: bigint): Promise<FolderView> {
  const path = ipfsPath(uri);
  if (!path) return { uri };
  const listing = await fetchCapped(`${gatewayUrl(path)}/`, MAX_LISTING);
  const html = listing ? new TextDecoder().decode(listing) : "";
  const isFolder = listingHasAgreement(html);
  const agreementUrl = isFolder ? `${gatewayUrl(path)}/${AGREEMENT_FILE}` : gatewayUrl(path);
  const view: FolderView = { uri, agreementUrl, ...(isFolder && { folderUrl: gatewayUrl(path) }) };
  const agreement = await fetchCapped(agreementUrl, MAX_AGREEMENT);
  if (agreement) {
    view.saltMatches = agreementMatchesSalt(agreement, salt);
    view.offer = offerOf(new TextDecoder().decode(agreement));
  }
  const name = isFolder ? deliveredNameFromListing(html) : null;
  if (name) {
    const url = `${gatewayUrl(path)}/${name}`;
    const file = await fetchCapped(url, MAX_DELIVERED);
    const sha256 = file ? await sha256Hex(file) : undefined;
    view.delivered = { name, url, isImage: IMAGE.test(name), ...(sha256 && { sha256 }) };
    if (sha256 && view.offer?.sha256) view.hashMatches = sha256 === view.offer.sha256;
  }
  return view;
}
