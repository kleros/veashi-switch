import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import type { KlerosX402DisputeProgress } from "kleros-x402-sdk";
import {
  FEED_STEP,
  MAX_LOG_SPAN,
  PAGE_BLOCKS,
  courtSettings,
  coverText,
  dedupeEvents,
  formatDuration,
  isPaymentHash,
  logChunks,
  loopCost,
  mergeRows,
  needsRead,
  pageRange,
  rowState,
  shortLeft,
  timeAgo,
  type FeedEvent,
  type FeedRow,
  type PaymentRead,
  type RowRead,
} from "./feedModel";

const H = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const PAYER = "0x4b077478F25649783598390c6e8F1989AF4ef36c" as const;
const ev = (name: FeedEvent["name"], hash: Hex, block: number, extra: Partial<FeedEvent> = {}): FeedEvent => ({
  name,
  paymentHash: hash,
  block: BigInt(block),
  logIndex: 0,
  ...extra,
});
const pay = (status: PaymentRead["status"], disputeWindowEnd = 2_000): PaymentRead => ({
  status,
  disputeWindowEnd,
  authorizedAmount: 10_000n,
  payer: PAYER,
});
const row = (events: FeedEvent[] = [], hash = H(1)): FeedRow => ({ hash, seed: false, events });
const read = (payment: PaymentRead, now = 1_000, extra: Partial<RowRead> = {}): RowRead => ({ payment, now, eventCount: 0, ...extra });
const progress = (step: KlerosX402DisputeProgress["step"], caseNumber?: bigint): KlerosX402DisputeProgress => ({
  disputeID: 2n,
  disputeHash: H(99),
  step,
  ...(caseNumber !== undefined && { caseNumber }),
});

describe("feed window paging", () => {
  it("a page is about 6 hours of Arc and every log read asks for at most 9,999 blocks", () => {
    expect(PAGE_BLOCKS).toBe(42_520n);
    expect(MAX_LOG_SPAN).toBe(9_999n);
    const chunks = logChunks(1n, PAGE_BLOCKS);
    expect(chunks).toHaveLength(5);
    expect(chunks.every((c) => c.to - c.from + 1n <= 9_999n)).toBe(true);
    expect(chunks[0].from).toBe(1n);
    expect(chunks.at(-1)!.to).toBe(PAGE_BLOCKS);
    for (let i = 1; i < chunks.length; i++) expect(chunks[i].from).toBe(chunks[i - 1].to + 1n);
  });

  it("page 0 ends at the head; older pages follow without gap or overlap", () => {
    const head = 1_000_000n;
    const p0 = pageRange(head, 0n, 100n, 0)!;
    const p1 = pageRange(head, 0n, 100n, 1)!;
    const p2 = pageRange(head, 0n, 100n, 2)!;
    expect(p0).toEqual({ from: 999_901n, to: 1_000_000n });
    expect(p1).toEqual({ from: 999_801n, to: 999_900n });
    expect(p2.to + 1n).toBe(p1.from);
  });

  it("no page starts before the deploy block, and none exists after it is reached", () => {
    expect(pageRange(1_000n, 950n, 100n, 0)).toEqual({ from: 950n, to: 1_000n });
    expect(pageRange(1_000n, 950n, 100n, 1)).toBeNull();
    expect(pageRange(1_049n, 900n, 100n, 1)).toEqual({ from: 900n, to: 949n });
    expect(pageRange(1_049n, 900n, 100n, 2)).toBeNull();
    expect(() => pageRange(1n, 0n, 0n, 0)).toThrow(/at least 1/);
  });

  it("says how far back the loaded pages reach", () => {
    expect(coverText(1, false)).toBe("Payments from the last 6 hours");
    expect(coverText(3, false)).toBe("Payments from the last 18 hours");
    expect(coverText(2, true)).toBe("Every payment since the escrow opened");
    expect(FEED_STEP).toBeGreaterThan(0);
  });
});

describe("merge with seeds and dedupe", () => {
  it("one row per payment, the latest activity first, then the seeds no event names, in their order", () => {
    const a = H(1);
    const b = H(2);
    const events = [
      ev("PaymentAuthorized", a, 10, { payer: PAYER, time: 100 }),
      ev("PaymentAuthorized", b, 20, { time: 200 }),
      ev("DisputeOpened", a, 30, { time: 300, disputeID: 2n }),
    ];
    const rows = mergeRows(events, [H(9), b, H(8)]);
    expect(rows.map((r) => r.hash)).toEqual([a, b, H(9), H(8)]);
    expect(rows[0]).toMatchObject({ seed: false, payer: PAYER, lastBlock: 30n, lastTime: 300 });
    expect(rows[0].events.map((e) => e.name)).toEqual(["PaymentAuthorized", "DisputeOpened"]);
    expect(rows[1].seed).toBe(true); // a seed with events read is an ordinary row, marked as a seed
    expect(rows[2]).toEqual({ hash: H(9), seed: true, events: [] });
  });

  it("the same log read twice (two pages, a poll) counts once; hashes match whatever their case", () => {
    const upper = `0x${"AB".repeat(32)}` as Hex;
    const lower = upper.toLowerCase() as Hex;
    const e = ev("PaymentAuthorized", upper, 5);
    expect(dedupeEvents([e, { ...e }, ev("PayerAccepted", lower, 6)])).toHaveLength(2);
    const rows = mergeRows([e, e, ev("PayerAccepted", lower, 6)], [upper, upper]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ hash: lower, seed: true });
    expect(rows[0].events).toHaveLength(2);
  });

  it("orders events in a block by log index", () => {
    const a = H(1);
    const b = H(2);
    const rows = mergeRows([ev("PaymentAuthorized", a, 7, { logIndex: 3 }), ev("PaymentAuthorized", b, 7, { logIndex: 1 })], []);
    expect(rows.map((r) => r.hash)).toEqual([a, b]);
  });

  it("reads a row again on new events, after a failed read, and while in dispute; not otherwise", () => {
    const r = row([ev("PaymentAuthorized", H(1), 1)]);
    expect(needsRead(r)).toBe(true);
    expect(needsRead(r, read(pay("Captured"), 0, { eventCount: 1 }))).toBe(false);
    expect(needsRead(r, read(pay("Voided"), 0, { eventCount: 0 }))).toBe(true);
    // An Authorized payment changes by an event (polled) or by time (judged against the latest head): no re-read.
    expect(needsRead(r, read(pay("Authorized"), 0, { eventCount: 1 }))).toBe(false);
    expect(needsRead(r, read(pay("Disputed"), 0, { eventCount: 1 }))).toBe(true);
    expect(needsRead(r, read(pay("Resolved"), 0, { eventCount: 1 }))).toBe(true);
    expect(needsRead(r, { error: "boom", now: 0, eventCount: 1 })).toBe(true);
  });
});

describe("state labels", () => {
  it("before a read, and when the read fails or finds nothing", () => {
    expect(rowState(row())).toMatchObject({ key: "loading", final: false });
    expect(rowState(row(), { error: "refused", now: 0, eventCount: 0 })).toMatchObject({ key: "unreadable", tone: "err" });
    expect(rowState(row(), read(pay("None")))).toMatchObject({ key: "not-found", feed: "No payment with this ID on Arc" });
  });

  it("window open until its end, then closed and not yet paid to the merchant", () => {
    const open = rowState(row(), read(pay("Authorized", 2_000), 1_999));
    expect(open).toMatchObject({ key: "window-open", tone: "open", windowEnd: 2_000, attention: true, final: false });
    expect(open.feed).toBe("In escrow. The buyer can still dispute");
    const closed = rowState(row(), read(pay("Authorized", 2_000), 2_000));
    expect(closed).toMatchObject({ key: "window-closed", pill: "Window closed", final: false, attention: false });
    expect(closed.feed).toBe("Window closed. The merchant can collect it");
    // Read while open, judged later against a newer head: closed without reading the payment again.
    expect(rowState(row(), read(pay("Authorized", 2_000), 1_999), 2_001).key).toBe("window-closed");
  });

  it("a case that could not open reopens the window, with the court part of the fee refundable, then refunded", () => {
    const failed = [ev("DisputeOpened", H(1), 1, { disputeID: 4n }), ev("DisputeCreationFailed", H(1), 2, { disputeID: 4n })];
    const s = rowState(row(failed), read(pay("Authorized", 2_000), 1_000));
    expect(s).toMatchObject({ key: "case-not-opened", tone: "err", attention: true });
    expect(s.mine).toMatch(/can be refunded/);
    const claimed = rowState(row([...failed, ev("FeeRefundClaimed", H(1), 3, { disputeID: 4n })]), read(pay("Authorized"), 1_000));
    expect(claimed.mine).toMatch(/was refunded/);
    // Disputed again after the failure: back to an open window, then court.
    const again = rowState(row([...failed, ev("DisputeOpened", H(1), 5, { disputeID: 5n })]), read(pay("Authorized"), 1_000));
    expect(again.key).toBe("window-open");
    // Reopened, then the window ran out.
    expect(rowState(row(failed), read(pay("Authorized", 2_000), 2_500)).key).toBe("window-closed");
  });

  it("every dispute step the reader returns", () => {
    const at = (step?: KlerosX402DisputeProgress["step"], caseNumber?: bigint, status: PaymentRead["status"] = "Disputed") =>
      rowState(row(), read(pay(status), 1_000, step ? { dispute: progress(step, caseNumber) } : {}));
    expect(at()).toMatchObject({ key: "in-court", pill: "Disputed", feed: "Disputed. The case is on its way to the court" });
    expect(at("sent").feed).toBe("Disputed. The case is on its way to the court");
    expect(at("delivered").feed).toBe("Disputed. The case waits to open on Arbitrum");
    expect(at("case-open", 221n)).toMatchObject({ pill: "In court · case 221", feed: "In court: case 221", caseNumber: 221n });
    expect(at("case-open", 221n).mine).toBe("Jurors decide it on Arbitrum.");
    expect(at("ruled", 221n).mine).toBe("The ruling of case 221 is on its way back to Arc.");
    expect(at("ruled", 221n).feed).toBe("Ruled on case 221. The ruling is on its way back");
    for (const step of ["ruling-received", "settlement-deferred", "executed"] as const)
      expect(at(step, 221n, "Resolved")).toMatchObject({ key: "in-court", pill: "Ruling back" });
    for (const step of ["creation-failed", "failure-received"] as const)
      expect(at(step)).toMatchObject({ key: "case-not-opened", tone: "err", feed: "The court case could not open" });
    expect(at("reopened").key).toBe("in-court");
  });

  it("says a disputed payment's court progress is unread, never a made-up step", () => {
    const failed = rowState(row(), { ...read(pay("Disputed"), 1_000), disputeError: "rate limit exceeded" });
    expect(failed).toMatchObject({ key: "in-court", tone: "err" });
    expect(failed.feed).toMatch(/court progress could not be read/);
    expect(failed.feed).not.toMatch(/on its way/);
    // with an earlier good read, that read stands
    const kept = rowState(row(), { ...read(pay("Disputed"), 1_000, { dispute: progress("case-open", 221n) }), disputeError: "x" });
    expect(kept.feed).toBe("In court: case 221");
  });

  it("says a disputed payment's court progress is being read while it is, never a made-up step", () => {
    const pending = rowState(row(), { ...read(pay("Disputed"), 1_000), disputePending: true });
    expect(pending).toMatchObject({ key: "in-court", tone: "court", feed: "Disputed. Reading its court progress…" });
    expect(pending.feed).not.toMatch(/on its way/);
    // with an earlier good read, that read stands while the new one is read
    const kept = rowState(row(), { ...read(pay("Disputed"), 1_000, { dispute: progress("ruled", 221n) }), disputePending: true });
    expect(kept.feed).toMatch(/^Ruled on case 221/);
  });

  it("settled: who was paid comes from Captured or Voided, how from the events", () => {
    const s = (status: PaymentRead["status"], events: FeedEvent[]) => rowState(row(events), read(pay(status)));
    const ruled = (ruling: bigint) => [ev("RulingExecuted", H(1), 9, { ruling })];
    expect(s("Captured", ruled(2n))).toMatchObject({ key: "settled", final: true, feed: "The court ruled for the merchant" });
    expect(s("Captured", ruled(0n)).feed).toBe("The court gave no ruling, so the merchant was paid");
    expect(s("Voided", ruled(1n))).toMatchObject({ tone: "ok", feed: "The court refunded the buyer" });
    expect(s("Voided", ruled(0n)).feed).toBe("The court gave no ruling, so the buyer was refunded");
    expect(s("Captured", [ev("PayerAccepted", H(1), 9)])).toMatchObject({ pill: "Released", feed: "The buyer released the payment" });
    expect(s("Captured", [ev("CapturedUnchallenged", H(1), 9)]).feed).toBe("Window closed. Paid to the merchant");
    expect(s("Voided", [ev("MerchantRefunded", H(1), 9)]).feed).toBe("The merchant refunded the buyer");
    // A seed whose events are older than the pages read: only who was paid is known.
    expect(s("Captured", [])).toMatchObject({ final: true, feed: "Paid to the merchant" });
    expect(s("Voided", [])).toMatchObject({ final: true, feed: "Refunded to the buyer" });
  });

  it("labels stay short: a feed line at most 12 words, a payer's line at most 18, and the payer's line never opens with its pill", () => {
    const failed = [ev("DisputeOpened", H(1), 1, { disputeID: 4n }), ev("DisputeCreationFailed", H(1), 2, { disputeID: 4n })];
    const ruled = (ruling: bigint) => [ev("RulingExecuted", H(1), 9, { ruling })];
    const disputed = (step: KlerosX402DisputeProgress["step"]) => rowState(row(), read(pay("Disputed"), 1_000, { dispute: progress(step, 221n) }));
    const all = [
      rowState(row()),
      rowState(row(), { error: "refused", now: 0, eventCount: 0 }),
      rowState(row(), read(pay("None"))),
      rowState(row(), read(pay("Authorized", 2_000), 1_000)),
      rowState(row(), read(pay("Authorized", 2_000), 2_000)),
      rowState(row(failed), read(pay("Authorized", 2_000), 1_000)),
      rowState(row(), { ...read(pay("Disputed"), 1_000), disputeError: "x" }),
      rowState(row(), { ...read(pay("Disputed"), 1_000), disputePending: true }),
      ...(["sent", "delivered", "case-open", "ruled", "ruling-received", "creation-failed", "reopened"] as const).map(disputed),
      ...[ruled(0n), ruled(2n), [ev("PayerAccepted", H(1), 9)], [ev("CapturedUnchallenged", H(1), 9)], []].map((e) =>
        rowState(row(e), read(pay("Captured"))),
      ),
      ...[ruled(0n), ruled(1n), [ev("MerchantRefunded", H(1), 9)], []].map((e) => rowState(row(e), read(pay("Voided")))),
    ];
    const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
    for (const s of all) {
      expect(words(s.feed), s.feed).toBeLessThanOrEqual(12);
      expect(words(s.mine), s.mine).toBeLessThanOrEqual(18);
      // The pill sits beside the payer's line: the line goes on from it, never opens by saying it again.
      if (s.key !== "loading" && s.key !== "not-found") expect(s.mine.toLowerCase().startsWith(s.pill.toLowerCase()), s.mine).toBe(false);
    }
  });

  it("no label uses an em dash", () => {
    const all = [
      rowState(row(), read(pay("Authorized", 2_000), 1_000)),
      rowState(row(), read(pay("Disputed"), 1_000, { dispute: progress("case-open", 1n) })),
      rowState(row([ev("PayerAccepted", H(1), 1)]), read(pay("Captured"))),
    ];
    for (const s of all) for (const t of [s.pill, s.feed, s.mine]) expect(t).not.toMatch(/—/);
  });
});

describe("helpers", () => {
  it("payment IDs", () => {
    expect(isPaymentHash(H(5))).toBe(true);
    expect(isPaymentHash("0x085aa0d4…9c2e")).toBe(false);
    expect(isPaymentHash(H(5).slice(0, 65))).toBe(false);
  });

  it("court and juror count from the extra data (court 8, 3 jurors, dispute kit 1 on 1 Dec)", () => {
    const extra = `0x${"8".padStart(64, "0")}${"3".padStart(64, "0")}${"1".padStart(64, "0")}` as Hex;
    expect(courtSettings(extra)).toEqual({ court: 8n, jurors: 3n });
    expect(courtSettings("0x")).toBeNull();
  });

  it("the whole loop's cost, rounded up to the cent: 0.01 + 2.545 = 2.56 USDC", () => {
    expect(loopCost(10_000n, 2_545_000_000_000_000_000n)).toBe(2_560_000_000_000_000_000n);
    expect(loopCost(10_000n, 2_540_000_000_000_000_000n)).toBe(2_550_000_000_000_000_000n);
  });

  it("durations and times", () => {
    expect(formatDuration(3600)).toBe("1 hour");
    expect(formatDuration(5400)).toBe("1 hour 30 minutes");
    expect(formatDuration(2700)).toBe("45 minutes");
    expect(formatDuration(172_800)).toBe("2 days");
    expect(shortLeft(42 * 60 + 5)).toBe("42 min");
    expect(shortLeft(3900)).toBe("1 h 5 min");
    expect(shortLeft(30)).toBe("under a minute");
    expect(timeAgo(1_000, 990)).toBe("just now");
    expect(timeAgo(10_000, 10_000 - 12 * 60)).toBe("12 min ago");
    expect(timeAgo(100_000, 100_000 - 3 * 3600)).toBe("3 h ago");
    expect(timeAgo(1_000_000, 1_000_000 - 86_400)).toBe("1 day ago");
  });
});
