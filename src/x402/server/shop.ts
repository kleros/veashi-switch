// The image shop the merchant function runs, after kleros-x402 demo/shop.ts: one picture for sale, a lit light bulb.
// Its offer (the 402's PAYMENT-REQUIRED header, which the buyer's agreement file keeps verbatim) states the file's
// SHA-256, so the buyer, and a juror, can check what was delivered. The merchant cheats at random: some sales deliver
// a cracked bulb instead.
import { sha256 } from "viem";
import { CRACKED_BULB_BASE64, LIT_BULB_BASE64 } from "./picturesData";

const fromBase64 = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** The picture the offer names, and the one a cheating merchant sends instead. */
export const LIT_BULB = fromBase64(LIT_BULB_BASE64);
export const CRACKED_BULB = fromBase64(CRACKED_BULB_BASE64);

/** SHA-256 in hex as `sha256sum` prints it (no 0x), the form the offer states. */
export const sha256Hex = (bytes: Uint8Array): string => sha256(bytes).slice(2);

/** From the bytes served, so the offer always names the file sold. */
export const OFFERED_SHA256 = sha256Hex(LIT_BULB);

/** What the offer says it sells: demo/shop.ts's text, which the juror policy reads the hash from. */
export const offerDescription = (hash: string) =>
  `bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: ${hash}`;

export type CheatMode = "random" | "always" | "never";
const CHEAT_MODES: readonly string[] = ["random", "always", "never"];

/** `X402_CHEAT`: random when unset or empty; anything else but the three modes is refused. */
export function cheatModeFrom(value: string | undefined): CheatMode {
  const mode = value?.trim() || "random";
  if (!CHEAT_MODES.includes(mode)) throw new Error(`X402_CHEAT takes random, always or never, not ${JSON.stringify(mode)}`);
  return mode as CheatMode;
}

/** Whether this sale cheats: always, never, or 1 in 3 at random (demo/shop.ts's odds). */
export const cheats = (mode: CheatMode, random: () => number = Math.random) =>
  mode === "always" || (mode === "random" && random() < 1 / 3);
