import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { X402 } from "../config";
import { cheatModeFrom, cheats, CRACKED_BULB, LIT_BULB, OFFERED_SHA256, offerDescription, sha256Hex } from "./shop";

const file = (name: string) => new Uint8Array(readFileSync(new URL(`./images/${name}`, import.meta.url)));

describe("the shop's pictures", () => {
  it("embeds the bytes of the two files in ./images", () => {
    expect(LIT_BULB).toEqual(file("bulb-lit.png"));
    expect(CRACKED_BULB).toEqual(file("bulb-cracked.png"));
  });
  it("offers the lit bulb by the SHA-256 the config and the live payments name, and the cracked bulb differs", () => {
    expect(OFFERED_SHA256).toBe(X402.offeredSha256);
    expect(sha256Hex(CRACKED_BULB)).not.toBe(OFFERED_SHA256);
    expect(sha256Hex(CRACKED_BULB)).toBe("42a5898fc02b4dadeca56da6e1ed9c0ab41abbec465a00a4d9df48b8190e4a79");
  });
  it("describes the offer in the words the juror policy reads the hash from", () => {
    expect(offerDescription(OFFERED_SHA256)).toBe(
      "bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: " +
        "0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e",
    );
  });
});

describe("cheating", () => {
  it("reads X402_CHEAT, random when unset or empty", () => {
    expect(cheatModeFrom(undefined)).toBe("random");
    expect(cheatModeFrom("  ")).toBe("random");
    expect(cheatModeFrom("always")).toBe("always");
    expect(cheatModeFrom("never")).toBe("never");
    expect(() => cheatModeFrom("sometimes")).toThrow(/random, always or never/);
  });
  it("cheats always, never, or 1 in 3 at random", () => {
    expect(cheats("always", () => 0.99)).toBe(true);
    expect(cheats("never", () => 0)).toBe(false);
    expect(cheats("random", () => 0.3)).toBe(true);
    expect(cheats("random", () => 0.34)).toBe(false);
  });
});
