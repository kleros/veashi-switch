import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import type { KlerosX402DisputeProgress } from "kleros-x402-sdk";
import { PAGE_BLOCKS, type PaymentRead, type RowRead } from "./feedModel";
import { FEED_KEY, loadFeed, loadOlder, pagedEvents, refreshFeed, rowsOf, toFeedEvents, type FeedDeps, type OperatorLog } from "./feedSource";

const H = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const PAYER = "0x4b077478F25649783598390c6e8F1989AF4ef36c" as const;
const DEPLOY = 74_933_790n;

const authorized = (hash: Hex, block: bigint, logIndex = 0): OperatorLog => ({
  eventName: "PaymentAuthorized",
  args: { _paymentHash: hash, _payer: PAYER, _receiver: PAYER, _amount: 10_000n, _disputeWindowEnd: 0 },
  blockNumber: block,
  logIndex,
  blockTimestamp: block / 2n,
});

/** A fake Arc: its logs, its payments, and a record of every eth_getLogs range and dispute read asked for. */
function fakeArc(opts: { head: bigint; logs?: OperatorLog[]; payments?: Record<string, PaymentRead["status"]>; refuse?: boolean }) {
  const calls = { getLogs: [] as { from: bigint; to: bigint }[], payment: [] as Hex[], dispute: [] as { hash: Hex; from: bigint | undefined; at: number }[] };
  let head = opts.head;
  let logs = opts.logs ?? [];
  let clock = 0;
  const client = { getBlock: async () => ({ number: head }) };
  const read = async (from: bigint, to: bigint) => {
    calls.getLogs.push({ from, to });
    if (opts.refuse) throw new Error("query exceeds max block range 10000");
    if (to - from + 1n > 10_000n) throw new Error("query exceeds max block range 10000");
    return logs.filter((l) => l.blockNumber! >= from && l.blockNumber! <= to);
  };
  const deps: FeedDeps = {
    head: async () => ({ number: head, timestamp: Number(head / 2n) }),
    events: pagedEvents(client, read),
    payment: async (hash) => {
      calls.payment.push(hash);
      return { status: opts.payments?.[hash] ?? "Captured", disputeWindowEnd: 0, authorizedAmount: 10_000n, payer: PAYER };
    },
    dispute: async (hash, from) => {
      const at = ++clock;
      calls.dispute.push({ hash, from, at });
      await new Promise((r) => setTimeout(r, 1));
      return { disputeID: 2n, disputeHash: H(99), step: "case-open", caseNumber: 221n } satisfies KlerosX402DisputeProgress;
    },
  };
  return {
    deps,
    calls,
    setHead: (h: bigint) => (head = h),
    addLogs: (more: OperatorLog[]) => (logs = [...logs, ...more]),
  };
}

const cfg = (seeds: Hex[] = []) => ({ deployBlock: DEPLOY, seeds, pageBlocks: PAGE_BLOCKS });

describe("feed source: bounded reads", () => {
  it("a head a million blocks past the deploy reads only the newest page: 5 eth_getLogs of at most 9,999 blocks", async () => {
    const head = DEPLOY + 1_000_000n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head - 10n), authorized(H(2), DEPLOY + 5n)] });
    const data = await loadFeed(arc.deps, cfg());
    expect(arc.calls.getLogs).toHaveLength(5);
    expect(arc.calls.getLogs.every((c) => c.to - c.from + 1n <= 9_999n)).toBe(true);
    expect(arc.calls.getLogs[0].from).toBe(head - PAGE_BLOCKS + 1n);
    expect(arc.calls.getLogs.at(-1)!.to).toBe(head);
    expect(data).toMatchObject({ pages: 1, reachedStart: false, logsError: null, newestFrom: head - PAGE_BLOCKS + 1n });
    expect(rowsOf(data, cfg()).map((r) => r.hash)).toEqual([H(1)]); // the old payment is not read until asked for
  });

  it("older pages are read on demand, page by page, and stop at the deploy block", async () => {
    const head = DEPLOY + PAGE_BLOCKS * 2n + 100n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head), authorized(H(2), head - PAGE_BLOCKS - 5n), authorized(H(3), DEPLOY)] });
    let data = await loadFeed(arc.deps, cfg());
    expect(rowsOf(data, cfg())).toHaveLength(1);
    const before = arc.calls.getLogs.length;
    data = await loadOlder(arc.deps, cfg(), data);
    const page1 = arc.calls.getLogs.slice(before);
    expect(page1[0].from).toBe(head - 2n * PAGE_BLOCKS + 1n);
    expect(page1.at(-1)!.to).toBe(head - PAGE_BLOCKS);
    expect(data).toMatchObject({ pages: 2, reachedStart: false });
    expect(rowsOf(data, cfg()).map((r) => r.hash)).toEqual([H(1), H(2)]);
    data = await loadOlder(arc.deps, cfg(), data);
    expect(data).toMatchObject({ pages: 3, reachedStart: true });
    expect(arc.calls.getLogs.at(-1)).toEqual({ from: DEPLOY, to: DEPLOY + 100n });
    expect(rowsOf(data, cfg()).map((r) => r.hash)).toEqual([H(1), H(2), H(3)]);
    const n = arc.calls.getLogs.length;
    expect(await loadOlder(arc.deps, cfg(), data)).toBe(data);
    expect(arc.calls.getLogs).toHaveLength(n);
  });

  it("a young operator: one page from the deploy block, nothing older to offer", async () => {
    const arc = fakeArc({ head: DEPLOY + 6_618n });
    const data = await loadFeed(arc.deps, cfg());
    expect(arc.calls.getLogs).toEqual([{ from: DEPLOY, to: DEPLOY + 6_618n }]);
    expect(data.reachedStart).toBe(true);
  });

  it("a poll reads only the blocks after the last read and leaves settled payments alone", async () => {
    const head = DEPLOY + 500_000n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head - 3n)], payments: { [H(1)]: "Captured" } });
    let data = await loadFeed(arc.deps, cfg());
    expect(arc.calls.payment).toEqual([H(1)]);
    arc.setHead(head + 50n);
    arc.addLogs([authorized(H(2), head + 40n)]);
    const before = arc.calls.getLogs.length;
    data = await refreshFeed(arc.deps, cfg(), data);
    const polled = arc.calls.getLogs.slice(before);
    expect(polled).toHaveLength(1);
    expect(polled[0].to).toBe(head + 50n);
    expect(polled[0].from).toBeGreaterThan(head - 100n); // the newest blocks only (the pager re-reads its last 64)
    expect(rowsOf(data, cfg()).map((r) => r.hash)).toEqual([H(2), H(1)]);
    expect(arc.calls.payment).toEqual([H(1), H(2)]); // H(1) is settled: not read again
    expect(data.head.number).toBe(head + 50n);
  });
});

describe("feed source: seeds, states and errors", () => {
  it("always adds the seed payments, read like any row", async () => {
    const arc = fakeArc({ head: DEPLOY + 1_000_000n });
    const seeds = [H(7), H(8)];
    const data = await loadFeed(arc.deps, cfg(seeds));
    expect(rowsOf(data, cfg(seeds)).map((r) => [r.hash, r.seed])).toEqual([
      [H(7), true],
      [H(8), true],
    ]);
    expect(Object.keys(data.reads).sort()).toEqual([H(7), H(8)]);
  });

  it("reads the court progress only of payments in dispute, from their first event (a seed: from where it starts), the oldest alone first", async () => {
    const head = DEPLOY + 1_000_000n;
    const arc = fakeArc({
      head,
      logs: [authorized(H(1), head - 1n), authorized(H(2), head - 2n), authorized(H(3), head - 3n)],
      payments: { [H(1)]: "Disputed", [H(2)]: "Authorized", [H(3)]: "Resolved", [H(4)]: "Disputed" },
    });
    const data = await loadFeed(arc.deps, cfg([H(4)]));
    const calls = arc.calls.dispute;
    expect(calls.map((d) => d.hash)).toEqual([H(4), H(3), H(1)]); // oldest start first: the seed with no event read
    // The seed has no event read: the source finds where it starts (undefined here); the others start at their event.
    expect(calls.map((d) => d.from)).toEqual([undefined, head - 3n, head - 1n]);
    expect(calls.every((d) => d.from === undefined || d.from >= data.newestFrom)).toBe(true); // never from the deploy block
    expect(data.reads[H(1)].dispute?.caseNumber).toBe(221n);
    expect(data.reads[H(2)].dispute).toBeUndefined();
  });

  it("a row in court is pending until its court progress is read, so the feed never shows a made-up stage", async () => {
    const head = DEPLOY + 1_000_000n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head - 1n)], payments: { [H(1)]: "Disputed" } });
    const seen: (RowRead | undefined)[] = [];
    const data = await loadFeed(arc.deps, cfg([]), (partial) => seen.push(partial.reads[H(1)]));
    const first = seen.find((r) => r?.payment);
    expect(first).toMatchObject({ disputePending: true });
    expect(first?.dispute).toBeUndefined();
    expect(data.reads[H(1)].disputePending).toBeUndefined();
    expect(data.reads[H(1)].dispute?.caseNumber).toBe(221n);
  });

  it("the first dispute read finishes before the others start", async () => {
    const head = DEPLOY + 1_000_000n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head - 1n), authorized(H(2), head - 2n)], payments: { [H(1)]: "Disputed", [H(2)]: "Disputed" } });
    const order: string[] = [];
    const dispute = arc.deps.dispute;
    arc.deps.dispute = async (hash, from) => {
      order.push(`start ${hash.slice(-1)}`);
      const r = await dispute(hash, from);
      order.push(`end ${hash.slice(-1)}`);
      return r;
    };
    await loadFeed(arc.deps, cfg());
    expect(order.slice(0, 2)).toEqual(["start 2", "end 2"]);
  });

  it("an RPC that refuses the logs is an error the page shows; the seeds are still read", async () => {
    const arc = fakeArc({ head: DEPLOY + 1_000_000n, refuse: true });
    const data = await loadFeed(arc.deps, cfg([H(7)]));
    expect(data.logsError).toMatch(/max block range/);
    expect(data.reads[H(7)].payment?.status).toBe("Captured");
  });

  it("keeps a failed court-progress read on the row, and clears it once a read works", async () => {
    const head = DEPLOY + 1_000_000n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head - 1n)], payments: { [H(1)]: "Disputed" } });
    const works = arc.deps.dispute;
    arc.deps.dispute = async () => {
      throw new Error("rate limit exceeded");
    };
    let data = await loadFeed(arc.deps, cfg());
    expect(data.reads[H(1)]).toMatchObject({ disputeError: "rate limit exceeded" });
    expect(data.reads[H(1)].dispute).toBeUndefined();
    arc.deps.dispute = works;
    data = await refreshFeed(arc.deps, cfg(), data);
    expect(data.reads[H(1)].disputeError).toBeUndefined();
    expect(data.reads[H(1)].dispute?.caseNumber).toBe(221n);
  });

  it("hands the rows over as soon as they are known, then as each is read", async () => {
    const head = DEPLOY + 1_000_000n;
    const arc = fakeArc({ head, logs: [authorized(H(1), head - 1n), authorized(H(2), head - 2n)] });
    const seen: number[] = [];
    await loadFeed(arc.deps, cfg([H(9)]), (d) => seen.push(Object.keys(d.reads).length));
    expect(seen[0]).toBe(0); // the rows, before any state
    expect(seen.at(-1)).toBe(3);
  });

  it("a payment that cannot be read is a row in error, not a missing row", async () => {
    const arc = fakeArc({ head: DEPLOY + 10n });
    arc.deps.payment = async () => {
      throw new Error("execution reverted");
    };
    const data = await loadFeed(arc.deps, cfg([H(7)]));
    expect(data.reads[H(7)].error).toMatch(/reverted/);
  });

  it("the newest page is read under its key, so a remount polls instead of reading the page again", async () => {
    const arc = fakeArc({ head: DEPLOY + 10n });
    const seen: (string | undefined)[] = [];
    const events = arc.deps.events;
    arc.deps.events = (from, to, key) => (seen.push(key), events(from, to, key));
    await loadFeed(arc.deps, cfg());
    expect(seen).toEqual([FEED_KEY]);
  });
});

describe("decoding", () => {
  it("keeps the payment events with a block, lower-cases the hash and takes the block time from the log", () => {
    const upper = `0x${"AB".repeat(32)}` as Hex;
    const events = toFeedEvents([
      authorized(upper, 10n, 2),
      { eventName: "DisputeOpened", args: { _paymentHash: upper, _disputeID: 2n }, blockNumber: 11n, logIndex: 0 },
      { eventName: "RulingExecuted", args: { _paymentHash: upper, _ruling: 1n }, blockNumber: 12n, logIndex: 0, blockTimestamp: null },
      { eventName: "GovernorChanged", args: {}, blockNumber: 13n, logIndex: 0 },
      { eventName: "PayerAccepted", args: { _paymentHash: upper }, blockNumber: null, logIndex: null },
    ]);
    expect(events).toHaveLength(3);
    expect(events[0]).toEqual({
      name: "PaymentAuthorized",
      paymentHash: upper.toLowerCase(),
      block: 10n,
      logIndex: 2,
      time: 5,
      payer: PAYER,
      amount: 10_000n,
    });
    expect(events[1]).toMatchObject({ name: "DisputeOpened", disputeID: 2n });
    expect(events[1].time).toBeUndefined();
    expect(events[2]).toMatchObject({ name: "RulingExecuted", ruling: 1n });
  });
});
