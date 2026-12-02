// Reads the feed: a bounded window of the operator's events, page by page back to its deploy block, plus the seed
// payments, then each row's state. The chain access comes in as `FeedDeps`, so the tests run it on fakes.
import type { Hex } from "viem";
import { logPager, type KlerosX402BlockSource, type KlerosX402DisputeProgress } from "kleros-x402-sdk";
import {
  MAX_LOG_SPAN,
  dedupeEvents,
  isInDispute,
  mergeRows,
  needsRead,
  pageRange,
  type FeedEvent,
  type FeedEventName,
  type FeedRow,
  type PaymentRead,
  type RowRead,
} from "./feedModel";

export interface Head {
  number: bigint;
  timestamp: number; // unix seconds
}

export interface FeedDeps {
  head(): Promise<Head>;
  /** The operator's payment events in [from, to]. `key` names a read that is polled: later reads of it read only new blocks. */
  events(from: bigint, to: bigint, key?: string): Promise<FeedEvent[]>;
  payment(hash: Hex): Promise<PaymentRead>;
  /**
   * A payment in court: where its dispute is. Its log reads start at `fromBlock`, the payment's first event read, never
   * at the deploy block; with none (a seed whose events are older than the loaded pages), at where the payment itself
   * starts on each chain.
   */
  dispute(hash: Hex, fromBlock: bigint | undefined): Promise<KlerosX402DisputeProgress | undefined>;
}

export interface FeedConfig {
  deployBlock: bigint;
  seeds: readonly Hex[];
  pageBlocks: bigint;
}

export interface FeedData {
  head: Head;
  /** Page 0's first block, fixed for the feed's life: polls read from it (new blocks only) and so do dispute reads. */
  newestFrom: bigint;
  pages: number;
  /** The oldest page loaded starts at the deploy block: there is nothing older. */
  reachedStart: boolean;
  events: FeedEvent[];
  reads: Record<string, RowRead>;
  /** The latest read of the newest page failed: the rows shown may miss recent payments. */
  logsError: string | null;
}

/** The key the newest page's events are kept under, so a poll reads only the blocks after the last one. */
export const FEED_KEY = "x402 feed";

const message = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e));

/** Runs `f` over `items`, at most `limit` at a time. */
async function mapLimit<T, R>(items: T[], limit: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await f(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Reads the rows that need it: the payment of each, then, for those in court, the dispute's progress. A dispute's log
 * reads start at the payment's first event read; a seed with none read starts where the payment itself starts. The
 * oldest (a seed, else the earliest first event) goes alone, so the reader's log cache is filled once and the others
 * read only what is new.
 */
export async function readRows(
  deps: FeedDeps,
  rows: FeedRow[],
  prev: Record<string, RowRead>,
  fromBlock: bigint,
  now: number,
  /** Called as rows are read, with the reads so far: the feed fills in row by row. */
  onProgress?: (reads: Record<string, RowRead>) => void,
): Promise<Record<string, RowRead>> {
  const reads: Record<string, RowRead> = { ...prev };
  const todo = rows.filter((r) => needsRead(r, prev[r.hash]));
  await mapLimit(todo, 6, async (row) => {
    try {
      const payment = await deps.payment(row.hash);
      // In court: keep the last good progress, if any, until the new one is read; never a made-up stage meanwhile.
      reads[row.hash] = isInDispute(payment)
        ? { payment, now, eventCount: row.events.length, dispute: prev[row.hash]?.dispute, disputePending: true }
        : { payment, now, eventCount: row.events.length };
    } catch (e) {
      reads[row.hash] = { error: message(e), now, eventCount: row.events.length };
    }
    onProgress?.({ ...reads });
  });
  const startOf = (r: FeedRow) => r.events[0]?.block ?? fromBlock;
  const disputed = todo
    .filter((r) => isInDispute(reads[r.hash].payment))
    .sort((a, b) => (startOf(a) < startOf(b) ? -1 : startOf(a) > startOf(b) ? 1 : 0));
  const readDispute = async (row: FeedRow) => {
    try {
      const next: RowRead = { ...reads[row.hash], dispute: await deps.dispute(row.hash, row.events[0]?.block) };
      delete next.disputeError;
      delete next.disputePending;
      reads[row.hash] = next;
    } catch (e) {
      // The payment is read; its court progress is not. The row keeps the last good progress, or says it is unread,
      // and the next poll tries again.
      const failed: RowRead = { ...reads[row.hash], dispute: prev[row.hash]?.dispute, disputeError: message(e) };
      delete failed.disputePending;
      reads[row.hash] = failed;
    }
    onProgress?.(reads);
  };
  if (disputed.length) {
    await readDispute(disputed[0]);
    await mapLimit(disputed.slice(1), 4, readDispute);
  }
  return reads;
}

export const rowsOf = (data: Pick<FeedData, "events">, cfg: FeedConfig) => mergeRows(data.events, cfg.seeds);

/**
 * The first load: the head, the newest page's events (a failure is kept as `logsError`), the seeds, every row's state.
 * `onProgress` gets the feed as soon as its rows are known, then again as each row's state is read.
 */
export async function loadFeed(deps: FeedDeps, cfg: FeedConfig, onProgress?: (data: FeedData) => void): Promise<FeedData> {
  const head = await deps.head();
  const page = pageRange(head.number, cfg.deployBlock, cfg.pageBlocks, 0);
  const newestFrom = page?.from ?? head.number;
  let events: FeedEvent[] = [];
  let logsError: string | null = null;
  if (page) {
    try {
      events = dedupeEvents(await deps.events(page.from, page.to, FEED_KEY));
    } catch (e) {
      logsError = message(e);
    }
  }
  const data = { head, newestFrom, pages: 1, reachedStart: !page || page.from === cfg.deployBlock, events, logsError };
  onProgress?.({ ...data, reads: {} });
  const reads = await readRows(deps, rowsOf(data, cfg), {}, newestFrom, head.timestamp, (r) =>
    onProgress?.({ ...data, reads: { ...r } }),
  );
  return { ...data, reads };
}

/** One page older, read once (it is not polled). Throws when its events cannot be read; the data stays as it was. */
export async function loadOlder(deps: FeedDeps, cfg: FeedConfig, data: FeedData): Promise<FeedData> {
  if (data.reachedStart) return data;
  // Pages are counted from the head of the first load, so they meet the newest page without a gap or an overlap.
  const anchor = data.newestFrom + cfg.pageBlocks - 1n;
  const page = pageRange(anchor, cfg.deployBlock, cfg.pageBlocks, data.pages);
  if (!page) return { ...data, reachedStart: true };
  const older = await deps.events(page.from, page.to);
  const events = dedupeEvents([...older, ...data.events]);
  const next = { ...data, events, pages: data.pages + 1, reachedStart: page.from === cfg.deployBlock };
  return { ...next, reads: await readRows(deps, rowsOf(next, cfg), data.reads, data.newestFrom, data.head.timestamp) };
}

/** A poll: the new blocks of the newest page, then the rows that can still change. */
export async function refreshFeed(deps: FeedDeps, cfg: FeedConfig, data: FeedData): Promise<FeedData> {
  const head = await deps.head();
  let events = data.events;
  let logsError: string | null = null;
  try {
    const fresh = await deps.events(data.newestFrom, head.number, FEED_KEY);
    events = dedupeEvents([...data.events, ...fresh]);
  } catch (e) {
    logsError = message(e);
  }
  const next = { ...data, head, events, logsError };
  return { ...next, reads: await readRows(deps, rowsOf(next, cfg), data.reads, data.newestFrom, head.timestamp) };
}

/** What viem's getLogs gives for the operator's payment events (strict, decoded). */
export interface OperatorLog {
  eventName: string;
  args: Record<string, unknown>;
  blockNumber: bigint | null;
  logIndex: number | null;
  blockTimestamp?: bigint | null;
}

const NAMES = new Set<FeedEventName>([
  "PaymentAuthorized",
  "CapturedUnchallenged",
  "PayerAccepted",
  "DisputeOpened",
  "DisputeCreationFailed",
  "FeeRefundClaimed",
  "SettlementDeferred",
  "RulingExecuted",
  "MerchantRefunded",
]);

/** Decoded operator logs as feed events; a pending log (no block yet) waits for the next read. */
export function toFeedEvents(logs: OperatorLog[]): FeedEvent[] {
  return logs.flatMap((log): FeedEvent[] => {
    if (!NAMES.has(log.eventName as FeedEventName) || log.blockNumber === null || log.logIndex === null) return [];
    const a = log.args;
    const hash = a._paymentHash;
    if (typeof hash !== "string") return [];
    return [
      {
        name: log.eventName as FeedEventName,
        paymentHash: hash.toLowerCase() as Hex,
        block: log.blockNumber,
        logIndex: log.logIndex,
        ...(log.blockTimestamp != null && { time: Number(log.blockTimestamp) }),
        ...(typeof a._payer === "string" && log.eventName === "PaymentAuthorized" && { payer: a._payer as Hex }),
        ...(typeof a._amount === "bigint" && log.eventName === "PaymentAuthorized" && { amount: a._amount }),
        ...(typeof a._disputeID === "bigint" && { disputeID: a._disputeID }),
        ...(typeof a._ruling === "bigint" && { ruling: a._ruling }),
      },
    ];
  });
}

/**
 * Feed events over a raw log read (`(from, to) => client.getLogs(...)`): at most 9,999 blocks per eth_getLogs, halved
 * while the RPC refuses, and a keyed read polled again reads only the new blocks (the SDK's log pager).
 */
export function pagedEvents(
  client: KlerosX402BlockSource,
  read: (from: bigint, to: bigint) => Promise<OperatorLog[]>,
): FeedDeps["events"] {
  const pager = logPager(client, { maxRange: MAX_LOG_SPAN });
  return async (from, to, key) => toFeedEvents(await pager(read, { fromBlock: from, toBlock: to, key }));
}
