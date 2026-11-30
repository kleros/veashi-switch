// The text a payer signs (EIP-191 personal_sign) to have the pin function pin a payment's dispute files. The buy page
// builds it with these functions and the pin function rebuilds it from the bytes it receives, so both must give the
// same text. Browser-safe: viem only, no Node.
//
// Exactly three lines, joined by "\n", no trailing newline:
//   Pin the dispute files of x402 payment <paymentHash>
//   agreement keccak256 <keccak256 of the agreement bytes: 0x + 64 lower-case hex, as viem's keccak256 prints it>
//   delivered sha256 <SHA-256 of the delivered file's bytes: 64 lower-case hex, no 0x, as sha256sum prints it>
// <paymentHash> is the hash as sent in the request's `paymentHash`, unchanged.
import { keccak256, sha256, type Hex } from "viem";

export interface PinMessageParts {
  paymentHash: Hex;
  /** keccak256 of the agreement bytes, 0x-prefixed lower-case hex. */
  agreementKeccak256: Hex;
  /** SHA-256 of the delivered file, 64 lower-case hex digits without 0x. */
  deliveredSha256: string;
}

/** The text to sign, from its parts. */
export const pinMessage = ({ paymentHash, agreementKeccak256, deliveredSha256 }: PinMessageParts): string =>
  `Pin the dispute files of x402 payment ${paymentHash}\nagreement keccak256 ${agreementKeccak256}\ndelivered sha256 ${deliveredSha256}`;

/** The text to sign for these bytes: what the buy page asks the wallet to sign, and what the pin function checks. */
export const pinMessageFor = (paymentHash: Hex, agreement: Uint8Array, delivered: Uint8Array): string =>
  pinMessage({ paymentHash, agreementKeccak256: keccak256(agreement), deliveredSha256: sha256(delivered).slice(2) });

const PIN_MESSAGE =
  /^Pin the dispute files of x402 payment (0x[0-9a-fA-F]{64})\nagreement keccak256 (0x[0-9a-f]{64})\ndelivered sha256 ([0-9a-f]{64})$/;

/** The parts of a pin text, or undefined when the text is not one (the test signer signs no other text). */
export function parsePinMessage(text: string): PinMessageParts | undefined {
  const match = PIN_MESSAGE.exec(text);
  if (!match) return undefined;
  return { paymentHash: match[1] as Hex, agreementKeccak256: match[2] as Hex, deliveredSha256: match[3] };
}
