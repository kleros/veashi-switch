// The pin function: POST /.netlify/functions/x402-pin pins a payment's dispute files (the agreement and the file the
// payer received) as one IPFS folder with the site's Pinata key, for the payer of a payment that can be disputed now.
// The buy page's FolderPinner for `klerosX402GatewayClient.dispute` calls it: one wallet signature, then the dispute.
//
// Body: { paymentHash, agreement: <base64>, delivered: { name, file: <base64> }, signature }, `signature` being the
// payer's personal_sign of pinMessageFor(paymentHash, agreement, delivered) (pinMessage.ts). Answers { uri: "/ipfs/<cid>" }
// or { error } with a 4xx or 5xx status and a plain reason. The hashes are computed here from the bytes received.
//
// The site's Pinata plan is shared, so the function pins only what a dispute of this shop's sales needs: the delivered
// file must be one of the two pictures the shop sends (by SHA-256), pinned as `delivered.png` whatever the request calls
// it, next to an agreement of at most 64,000 bytes. A repeat of a request already pinned answers the folder pinned
// before, without pinning again (per function instance: Netlify may run several, and nothing here is durable).
import { AGREEMENT_FILE_NAME, deliveredFileName, type FolderPinner } from "kleros-x402-sdk";
import { hexToBigInt, isAddressEqual, keccak256, recoverMessageAddress, type Address, type Hex } from "viem";
import { json, refuse } from "./http";
import { pinMessageFor } from "./pinMessage";
import { CRACKED_BULB, LIT_BULB, sha256Hex } from "./shop";

/** The largest delivered file the function pins: 2 MB. */
export const MAX_DELIVERED_BYTES = 2 * 1024 * 1024;
/** The largest agreement it pins: the payment page reads at most this much of it (follow/folder.ts). */
export const MAX_AGREEMENT_BYTES = 64_000;
/** The largest request body read: a 2 MB file in base64 plus the agreement and the rest. */
export const MAX_BODY_CHARS = 3 * 1024 * 1024;
/** How many pinned folders an instance remembers, to answer repeats without pinning again. */
const REMEMBERED_PINS = 1000;

/**
 * The files this site's shop delivers, by SHA-256, with the name each is pinned under: the lit bulb it offers and the
 * cracked bulb it sends when it cheats. Both are PNG.
 */
export const SHOP_DELIVERIES: Readonly<Record<string, string>> = {
  [sha256Hex(LIT_BULB)]: "delivered.png",
  [sha256Hex(CRACKED_BULB)]: "delivered.png",
};

/** What the function reads about the payment on Arc, from the operator. */
export interface PinPayment {
  /** The operator's Status: None, Authorized, Disputed, Resolved, Captured, Voided. */
  status: string;
  /** Unix seconds; a dispute is open to the payer while Arc's latest block is older. */
  disputeWindowEnd: bigint;
  payer: Address;
  /** PaymentInfo.salt: the keccak256 of the agreement the payment was signed with. */
  salt: bigint;
}

export interface PinConfig {
  readPayment(paymentHash: Hex): Promise<PinPayment>;
  /** Arc's latest block time, which the dispute window is compared with (not this server's clock). */
  chainTime(): Promise<bigint>;
  /** Undefined when the site has no Pinata key: every request is refused before any chain read. */
  pinFolder?: FolderPinner;
  /** The delivered files it pins, by SHA-256 hex, with their pinned names. Default: the shop's two pictures. */
  deliveries?: Readonly<Record<string, string>>;
  log?: (line: string) => void;
}

interface PinRequest {
  paymentHash: Hex;
  agreement: Uint8Array;
  delivered: { name: string; file: Uint8Array };
  signature: Hex;
}

const isBase64 = (value: unknown): value is string =>
  typeof value === "string" && value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value);
const fromBase64 = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** The body as text, or undefined once it passes `max` bytes: read in chunks, never buffered whole first. */
async function readBounded(req: Request, max: number): Promise<string | undefined> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}

/** The request's fields, checked and decoded, or the reason it is malformed. */
function parseBody(body: unknown): PinRequest | string {
  if (typeof body !== "object" || body === null) return "The request body must be a JSON object.";
  const { paymentHash, agreement, delivered, signature } = body as Record<string, unknown>;
  if (typeof paymentHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(paymentHash)) return "paymentHash must be a 32-byte hex hash.";
  if (!isBase64(agreement) || agreement === "") return "agreement must be the agreement file in base64.";
  if (typeof delivered !== "object" || delivered === null) return "delivered must be { name, file }.";
  const { name, file } = delivered as Record<string, unknown>;
  if (typeof name !== "string" || name === "") return "delivered.name must be the delivered file's name.";
  if (!isBase64(file) || file === "") return "delivered.file must be the delivered file in base64.";
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) return "signature must be a 65-byte hex signature.";
  return {
    paymentHash: paymentHash as Hex,
    agreement: fromBase64(agreement),
    delivered: { name, file: fromBase64(file) },
    signature: signature as Hex,
  };
}

/** Why a payment in this state cannot be disputed now, or undefined when it can. */
function notDisputable(payment: PinPayment, now: bigint): string | undefined {
  switch (payment.status) {
    case "Authorized":
      if (now < payment.disputeWindowEnd) return undefined;
      return `its dispute window closed at ${new Date(Number(payment.disputeWindowEnd) * 1000).toISOString()}.`;
    case "Disputed":
    case "Resolved":
      return "it is already in dispute.";
    case "Captured":
      return "it was already paid to the merchant.";
    case "Voided":
      return "it was already refunded.";
    default:
      return `its state is ${payment.status}.`;
  }
}

export function pinHandler(config: PinConfig): (req: Request) => Promise<Response> {
  const { readPayment, chainTime, pinFolder, deliveries = SHOP_DELIVERIES, log = console.log } = config;
  /** Folders pinned (or being pinned) by this instance, keyed by payment and both files' hashes. */
  const pinned = new Map<string, Promise<string>>();
  return async (req) => {
    if (req.method !== "POST") return refuse(405, "Use POST to pin a payment's dispute files.", { Allow: "POST" });
    if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) return refuse(415, "Send the request as JSON.");
    const length = Number(req.headers.get("content-length") ?? "0");
    if (length > MAX_BODY_CHARS) return refuse(413, "The request is too large: the delivered file can be at most 2 MB.");
    const text = await readBounded(req, MAX_BODY_CHARS);
    if (text === undefined) return refuse(413, "The request is too large: the delivered file can be at most 2 MB.");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return refuse(400, "The request body is not valid JSON.");
    }
    const parsed = parseBody(body);
    if (typeof parsed === "string") return refuse(400, parsed);
    const { paymentHash, agreement, delivered, signature } = parsed;
    if (delivered.file.length > MAX_DELIVERED_BYTES) return refuse(413, "The delivered file is larger than 2 MB.");
    if (agreement.length > MAX_AGREEMENT_BYTES) return refuse(413, "The agreement file is larger than 64,000 bytes.");
    let requestedName: string;
    try {
      requestedName = deliveredFileName(delivered.name);
    } catch (error) {
      return refuse(400, error instanceof Error ? error.message : String(error));
    }
    const deliveredSha256 = sha256Hex(delivered.file);
    const deliveredName = deliveries[deliveredSha256];
    if (!deliveredName) {
      return refuse(422, "The delivered file is not one this shop sends, so it cannot be pinned here.");
    }
    // The name follows from the file: the request cannot pin the same bytes under another extension.
    if (requestedName !== deliveredName) {
      return refuse(422, `The delivered file is pinned as ${deliveredName}; its name must have the same extension.`);
    }
    if (!pinFolder) return refuse(503, "Pinning is not set up on this site, so a dispute cannot be opened from here yet.");

    let payment: PinPayment;
    let now: bigint;
    try {
      payment = await readPayment(paymentHash);
      now = await chainTime();
    } catch (error) {
      console.error(error);
      return refuse(502, "The payment could not be read on Arc. Try again in a moment.");
    }
    if (payment.status === "None") return refuse(404, "There is no payment with this hash on Arc.");

    let signer: Address;
    try {
      signer = await recoverMessageAddress({ message: pinMessageFor(paymentHash, agreement, delivered.file), signature });
    } catch {
      return refuse(400, "The signature is not valid.");
    }
    if (!isAddressEqual(signer, payment.payer)) {
      return refuse(403, "Only the payer of this payment can pin its dispute files, signing these exact files.");
    }
    const reason = notDisputable(payment, now);
    if (reason) return refuse(409, `This payment cannot be disputed now: ${reason}`);
    if (hexToBigInt(keccak256(agreement)) !== payment.salt) {
      return refuse(422, "The agreement file is not the offer this payment was signed with: its keccak256 is not the payment's salt.");
    }

    const key = `${paymentHash.toLowerCase()} ${keccak256(agreement)} ${deliveredSha256}`;
    let pinning = pinned.get(key);
    const repeat = pinning !== undefined;
    if (!pinning) {
      if (pinned.size >= REMEMBERED_PINS) pinned.delete(pinned.keys().next().value!);
      pinning = pinFolder([
        { name: AGREEMENT_FILE_NAME, file: agreement },
        { name: deliveredName, file: delivered.file },
      ] as Parameters<FolderPinner>[0]);
      pinned.set(key, pinning);
      // A failure is not remembered: the next request tries again.
      pinning.catch(() => pinned.delete(key));
    }
    try {
      const uri = await pinning;
      log(`pin: ${paymentHash} ${repeat ? "already pinned" : "pinned"} at ${uri}`);
      return json({ uri });
    } catch (error) {
      console.error(error);
      return refuse(502, "Pinning failed. Nothing was pinned; try again in a moment.");
    }
  };
}
