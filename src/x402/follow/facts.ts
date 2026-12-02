// The payment's facts list, in words: pure, so the facts are unit-tested (facts.test.ts) without the UI library.
import { amountOf, settledLegs, type FollowRead } from "./model";

/**
 * Where the money is, with its amounts, from the escrow's own status: one row for what was four (in escrow, paid to the
 * merchant, refunded to the buyer, state). Every amount that is not zero is named.
 */
export function moneyWords(read: FollowRead): string {
  const p = read.status.payment;
  if (!p) return "Not found";
  const usdc = amountOf(read.status);
  const held = usdc(p.authorizedAmount - p.capturedAmount);
  const paid = p.capturedAmount > 0n ? `, ${usdc(p.capturedAmount)} paid to the merchant` : "";
  switch (p.status) {
    case "Authorized":
      return `${held} in escrow, window ${read.status.stage === "window-closed" ? "closed" : "open"}${paid}`;
    case "Disputed":
      return `${held} in escrow, disputed${paid}`;
    case "Resolved":
      return `${held} in escrow, ruled, payout pending${paid}`;
    case "Captured":
    case "Voided": {
      const legs = settledLegs(p);
      if (legs.merchant > 0n && legs.buyer > 0n) return `${usdc(legs.merchant)} paid to the merchant, ${usdc(legs.buyer)} refunded to the buyer`;
      return legs.merchant > 0n ? `${usdc(legs.merchant)} paid to the merchant` : `${usdc(legs.buyer)} refunded to the buyer`;
    }
    default:
      return p.status;
  }
}
