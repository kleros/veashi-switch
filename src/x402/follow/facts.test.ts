import { describe, expect, it } from "vitest";
import { moneyWords } from "./facts";
import { FIXTURES, type FixtureName } from "./fixtures";

describe("the payment's facts", () => {
  it.each<[FixtureName, string]>([
    ["window-open", "0.01 USDC in escrow, window open"],
    ["window-closed", "0.01 USDC in escrow, window closed"],
    ["case-open", "0.01 USDC in escrow, disputed"],
    ["settlement-deferred", "0.01 USDC in escrow, ruled, payout pending"],
    ["released", "0.01 USDC paid to the merchant"],
    ["merchant-refunded", "0.01 USDC refunded to the buyer"],
    ["ruled-for-buyer", "0.01 USDC refunded to the buyer"],
    ["ruled-refused", "0.01 USDC paid to the merchant"],
    ["reopened", "0.01 USDC in escrow, window open"],
    ["reopened-closed", "0.01 USDC in escrow, window closed"],
  ])("says where the money is: %s", (name, words) => {
    expect(moneyWords(FIXTURES[name])).toBe(words);
  });

  it("names both legs of a split, and a part already paid while the rest waits", () => {
    const base = FIXTURES.captured;
    const split = { ...base, status: { ...base.status, payment: { ...base.status.payment!, capturedAmount: 6_000n } } };
    expect(moneyWords(split)).toBe("0.006 USDC paid to the merchant, 0.004 USDC refunded to the buyer");
    const open = FIXTURES["window-open"];
    const part = { ...open, status: { ...open.status, payment: { ...open.status.payment!, capturedAmount: 4_000n } } };
    expect(moneyWords(part)).toBe("0.006 USDC in escrow, window open, 0.004 USDC paid to the merchant");
  });
});
