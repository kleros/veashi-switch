import { keccak256, sha256 } from "viem";
import { describe, expect, it } from "vitest";
import { parsePinMessage, pinMessage, pinMessageFor } from "./pinMessage";

const paymentHash = "0x085aa0d4832aaddef586093f766f733d1bbb53ecf5df749f5e6be0f102d39c2e";

describe("the pin text", () => {
  it("is exactly the three lines of the spec, hashes computed from the bytes", () => {
    const agreement = new TextEncoder().encode('{"nonce":"0x00","paymentRequired":{}}');
    const delivered = new Uint8Array([1, 2, 3]);
    const text = pinMessageFor(paymentHash, agreement, delivered);
    expect(text).toBe(
      `Pin the dispute files of x402 payment ${paymentHash}\n` +
        `agreement keccak256 ${keccak256(agreement)}\n` +
        `delivered sha256 ${sha256(delivered).slice(2)}`,
    );
    expect(text).toBe(
      "Pin the dispute files of x402 payment 0x085aa0d4832aaddef586093f766f733d1bbb53ecf5df749f5e6be0f102d39c2e\n" +
        `agreement keccak256 ${keccak256(agreement)}\n` +
        "delivered sha256 039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
    );
    expect(text.endsWith("\n")).toBe(false);
  });
  it("parses back into its parts, and nothing else parses", () => {
    const parts = { paymentHash, agreementKeccak256: keccak256("0x01"), deliveredSha256: "ab".repeat(32) } as const;
    expect(parsePinMessage(pinMessage(parts))).toEqual(parts);
    expect(parsePinMessage(pinMessage(parts) + "\n")).toBeUndefined();
    expect(parsePinMessage(pinMessage({ ...parts, deliveredSha256: "AB".repeat(32) }))).toBeUndefined();
    expect(parsePinMessage("Send all my USDC")).toBeUndefined();
  });
});
