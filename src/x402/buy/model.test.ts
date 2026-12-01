import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import type { KlerosX402DisputeStep, KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { caseLine, formatDuration, LOOP, loopProgress, offeredMoves, payoutOf, secondsLeft, stepOf, type LocalMove } from "./model";

const PAYER = "0x4b077478F25649783598390c6e8F1989AF4ef36c" as Address;
const OTHER = "0x00000000000000000000000000000000000000aa" as Address;
const HASH = `0x${"11".repeat(32)}` as Hex;

function status(stage: KlerosX402PaymentStatus["stage"], extra: Partial<KlerosX402PaymentStatus> = {}, paymentStatus = "Authorized"): KlerosX402PaymentStatus {
  return {
    stage,
    now: 1_000n,
    failedDisputes: [],
    payment: {
      status: paymentStatus,
      disputeWindowEnd: 1_600,
      authorizedAmount: 10_000n,
      disputedAmount: 0n,
      lockedRefundAmount: 0n,
      disputeID: 0n,
      ruling: 0n,
      agreementURI: "",
      capturedAmount: 0n,
      paymentInfo: { payer: PAYER },
    } as unknown as KlerosX402PaymentStatus["payment"],
    ...extra,
  };
}

const dispute = (step: KlerosX402DisputeStep, ruling?: bigint) => ({ dispute: { disputeID: 2n, disputeHash: HASH, step, ruling } });

describe("stepOf", () => {
  it.each([
    [undefined, 2],
    ["not-found", 2],
    ["window-open", 2],
    ["in-court", 3],
    ["case-not-opened", 3],
    ["window-closed", 4],
    ["settled", 4],
  ] as const)("stage %s is step %i", (stage, step) => {
    expect(stepOf(stage ? status(stage) : undefined, null)).toBe(step);
  });

  it("moves on at once after this browser's move, and never back while the chain catches up", () => {
    const released: LocalMove = { kind: "released", hash: HASH };
    const disputed: LocalMove = { kind: "disputed", hash: HASH, disputeID: 2n };
    expect(stepOf(status("window-open"), released)).toBe(4);
    expect(stepOf(status("window-open"), disputed)).toBe(3);
    expect(stepOf(status("settled"), disputed)).toBe(4);
  });
});

describe("secondsLeft and formatDuration", () => {
  it("counts on the chain's clock from when it was read, never below zero", () => {
    expect(secondsLeft(1_600, 1_000n, 0, 0)).toBe(600);
    expect(secondsLeft(1_600, 1_000n, 10_000, 70_500)).toBe(540);
    expect(secondsLeft(1_600, 1_700n, 0, 0)).toBe(0);
  });
  it("reads like a clock", () => {
    expect(formatDuration(3_840)).toBe("1 h 4 min");
    expect(formatDuration(3_600)).toBe("1 h");
    expect(formatDuration(545)).toBe("9 min 05 s");
    expect(formatDuration(42)).toBe("42 s");
    expect(formatDuration(-3)).toBe("0 s");
  });
});

describe("offeredMoves", () => {
  it("offers both moves to the payer on Arc with the files, while the window is open", () => {
    expect(offeredMoves(status("window-open"), 30, PAYER, true, true)).toEqual({ open: true, release: true, dispute: true, reason: null });
  });
  it("offers nothing once the window closed or the payment left Authorized", () => {
    expect(offeredMoves(status("window-open"), 0, PAYER, true, true).open).toBe(false);
    expect(offeredMoves(status("in-court", {}, "Disputed"), 30, PAYER, true, true).open).toBe(false);
    expect(offeredMoves(undefined, 30, PAYER, true, true).open).toBe(false);
  });
  it("names the payer to any other wallet, and asks for a wallet and for Arc", () => {
    const other = offeredMoves(status("window-open"), 30, OTHER, true, true);
    expect(other).toMatchObject({ open: true, release: false, dispute: false });
    expect(other.reason).toContain(PAYER);
    expect(offeredMoves(status("window-open"), 30, null, true, true).reason).toMatch(/Connect the wallet that paid/);
    expect(offeredMoves(status("window-open"), 30, PAYER, false, true).reason).toMatch(/Switch your wallet to Arc/);
  });
  it("keeps release but not dispute in a browser without the files", () => {
    const moves = offeredMoves(status("window-open"), 30, PAYER, true, false);
    expect(moves).toMatchObject({ release: true, dispute: false });
    expect(moves.reason).toMatch(/does not hold the file/);
    // X402BuyPage swaps this reason for "the merchant sent no file" by its opening words: keep them
    expect(moves.reason?.startsWith("This browser does not hold")).toBe(true);
  });
  it("offers a new dispute after a case that could not open reopened the window", () => {
    expect(offeredMoves(status("case-not-opened", dispute("reopened")), 30, PAYER, true, true).dispute).toBe(true);
  });
});

describe("loopProgress and caseLine", () => {
  const steps: KlerosX402DisputeStep[] = [
    "sent",
    "delivered",
    "case-open",
    "ruled",
    "ruling-received",
    "settlement-deferred",
    "executed",
    "creation-failed",
    "failure-received",
    "reopened",
  ];
  it("places every step the reader returns on the loop", () => {
    expect(steps.map((s) => loopProgress(s))).toEqual([
      { done: 2, current: null, failed: null },
      { done: 2, current: 2, failed: null },
      { done: 3, current: 3, failed: null },
      { done: 4, current: 4, failed: null },
      { done: 6, current: 6, failed: null },
      { done: 6, current: 6, failed: null },
      { done: 7, current: null, failed: null },
      { done: 2, current: null, failed: 2 },
      { done: 2, current: null, failed: 2 },
      { done: 2, current: null, failed: 2 },
    ]);
    expect(loopProgress(undefined)).toEqual({ done: 1, current: null, failed: null });
    expect(LOOP).toHaveLength(7);
  });
  it("says in a sentence where each step is", () => {
    for (const s of [undefined, ...steps]) expect(caseLine(s)).toMatch(/^[A-Z].*\.$/);
    // The reader does not say which court period the case is in: the line claims no more than "open".
    expect(caseLine("case-open")).toMatch(/has the case/);
    expect(caseLine("case-open")).not.toMatch(/deciding|voting/);
  });
});

describe("payoutOf", () => {
  const amount = "0.01 USDC";
  it.each([
    ["captured", undefined, "The merchant was paid", "shop"],
    ["released-early", undefined, "You paid the merchant", "shop"],
    ["refunded", undefined, "The merchant refunded you", "buyer"],
    ["ruled", 1n, "The court sided with you", "buyer"],
    ["ruled", 2n, "The court sided with the merchant", "shop"],
    ["ruled", 0n, "The court refused to decide", "shop"],
  ] as const)("settled by %s (ruling %s): %s", (outcome, ruling, title, to) => {
    const s = status("settled", { outcome, ...(ruling !== undefined && dispute("executed", ruling)) }, "Captured");
    expect(payoutOf(s, null, amount)).toMatchObject({ title, to });
  });
  it("tells the buyer the merchant can collect once the window closed unchallenged", () => {
    expect(payoutOf(status("window-closed"), null, amount)).toMatchObject({ to: "shop", title: "The window closed without a dispute" });
  });
  it("words a settlement whose logs were not read from the payment's state", () => {
    expect(payoutOf(status("settled", {}, "Voided"), null, amount).to).toBe("buyer");
    expect(payoutOf(status("settled", {}, "Captured"), null, amount).to).toBe("shop");
  });
  it("shows this browser's release before the chain read does", () => {
    expect(payoutOf(status("window-open"), { kind: "released", hash: HASH }, amount).title).toBe("You paid the merchant");
  });
});
