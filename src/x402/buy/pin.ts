// The dispute's pin: the SDK hands a `FolderPinner` the agreement and the delivered file; this one asks the payer to
// sign what is pinned (EIP-191 personal_sign, free, no transaction) and has the site's pin function pin it, so no
// Pinata key ever reaches the browser. The function checks the signer is the payer, the payment can be disputed, the
// agreement hashes to the salt and the file is at most 2 MB, then answers `{ uri: "/ipfs/<cid>" }`.
import { pinMessage as serverPinMessage } from "../server/pinMessage";
import { keccak256, type Hex } from "viem";
import { AGREEMENT_FILE_NAME, type FolderPinner } from "kleros-x402-sdk";
import { sha256Hex } from "./hash";
import { ShopError } from "./shop";

/** The pin function refuses a delivered file above this. */
export const MAX_DELIVERED_BYTES = 2 * 1024 * 1024;

/**
 * The text the payer signs, byte for byte what the pin function (lane 4, `src/x402/server/pinMessage.ts`) checks:
 * lower-case hex everywhere, the payment hash and keccak256 with `0x`, the SHA-256 without. Built by that module, with
 * every part lower-cased here.
 */
export function pinMessage(paymentHash: Hex, agreementKeccak256: Hex, deliveredSha256: string): string {
  return serverPinMessage({
    paymentHash: paymentHash.toLowerCase() as Hex,
    agreementKeccak256: agreementKeccak256.toLowerCase() as Hex,
    deliveredSha256: deliveredSha256.toLowerCase(),
  });
}

/** Standard base64, in chunks so a 2 MB file does not overflow the argument list. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export interface PinBody {
  paymentHash: Hex;
  agreement: string;
  delivered: { name: string; file: string };
  signature: Hex;
}

export type PinPhase = "sign" | "pin" | "check";

export interface ShopPinnerOptions {
  paymentHash: Hex;
  /** personal_sign by the payer's wallet. */
  signMessage(message: string): Promise<Hex>;
  /** Absolute URL of the pin function. */
  url: string;
  fetch?: typeof fetch;
  onPhase?(phase: PinPhase): void;
}

async function reasonOf(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const json = JSON.parse(text) as { error?: unknown; message?: unknown; reason?: unknown };
    const reason = json.error ?? json.reason ?? json.message;
    if (typeof reason === "string" && reason) return reason;
  } catch {
    // not JSON: the text itself
  }
  return text.trim() || `status ${response.status}`;
}

/** The `pinFolder` for `klerosX402GatewayClient.dispute`: one signature, one POST. */
export function shopFolderPinner({
  paymentHash,
  signMessage,
  url,
  fetch: fetchFn = fetch,
  onPhase,
}: ShopPinnerOptions): FolderPinner {
  return async (files) => {
    const agreement = files.find((f) => f.name === AGREEMENT_FILE_NAME);
    const delivered = files.find((f) => f.name !== AGREEMENT_FILE_NAME);
    if (!agreement || !delivered || files.length !== 2) throw new ShopError("The dispute files are incomplete.");
    if (delivered.file.length > MAX_DELIVERED_BYTES)
      throw new ShopError("The file you received is larger than 2 MB, more than the court folder takes.");
    const message = pinMessage(paymentHash, keccak256(agreement.file), await sha256Hex(delivered.file));
    onPhase?.("sign");
    const signature = await signMessage(message);
    onPhase?.("pin");
    const body: PinBody = {
      paymentHash: paymentHash.toLowerCase() as Hex,
      agreement: bytesToBase64(agreement.file),
      delivered: { name: delivered.name, file: bytesToBase64(delivered.file) },
      signature,
    };
    let response: Response;
    try {
      response = await fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new ShopError(`The pin service does not answer. Nothing was sent to the chain.\n${String(e)}`);
    }
    if (!response.ok)
      throw new ShopError(`The pin service refused the files: ${await reasonOf(response)}. Nothing was sent to the chain.`);
    const json = (await response.json().catch(() => ({}))) as { uri?: unknown };
    if (typeof json.uri !== "string" || !/^\/ipfs\/[A-Za-z0-9]+\/?$/.test(json.uri))
      throw new ShopError(
        `The pin service answered without a folder address. Nothing was sent to the chain.\n${JSON.stringify(json)}`,
      );
    onPhase?.("check");
    return json.uri;
  };
}
