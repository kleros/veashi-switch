// The live feed of the x402 home, as data: which blocks a page of the feed covers, the rows its operator events and the
// seed payments make, and what each row says. Pure (no React, no RPC), so the unit tests hold it to the chain's rules.
import type { Address, Hex } from "viem";
import type { KlerosX402DisputeProgress } from "kleros-x402-sdk";

/** One page of the feed covers this many hours of Arc. */
export const PAGE_HOURS = 6;
/** Arc testnet's block time, measured over the operator's first 6,618 blocks (30 Nov 2026): 0.508 s. */
export const ARC_BLOCK_SECONDS = 0.508;
/** The blocks of one page: about 6 hours, 42,520 blocks. */
export const PAGE_BLOCKS = BigInt(Math.round((PAGE_HOURS * 3600) / ARC_BLOCK_SECONDS));
/** rpc.testnet.arc.io answers eth_getLogs over at most 10,000 blocks: every read asks for 9,999 or fewer. */
export const MAX_LOG_SPAN = 9_999n;
/** The feed shows this many rows at first, and this many more each time. */
export const FEED_STEP = 6;

export type FeedEventName =
  | "PaymentAuthorized"
  | "CapturedUnchallenged"
  | "PayerAccepted"
  | "DisputeOpened"
  | "DisputeCreationFailed"
  | "FeeRefundClaimed"
  | "SettlementDeferred"
  | "RulingExecuted"
  | "MerchantRefunded";

/** One operator event about a payment, as the feed keeps it. */
export interface FeedEvent {
  name: FeedEventName;
  paymentHash: Hex; // lower case
  block: bigint;
  logIndex: number;
  time?: number; // the block's time in unix seconds, when the RPC gives it
  payer?: Address; // PaymentAuthorized
  amount?: bigint; // PaymentAuthorized, in USDC units (6 decimals)
  disputeID?: bigint; // DisputeOpened, DisputeCreationFailed, FeeRefundClaimed
  ruling?: bigint; // RulingExecuted, SettlementDeferred
}

/** A payment in the feed: from the events read, or a seed payment the feed always shows. */
export interface FeedRow {
  hash: Hex; // lower case
  seed: boolean;
  payer?: Address; // from its PaymentAuthorized, when read
  lastBlock?: bigint; // its latest event read
  lastTime?: number;
  events: FeedEvent[]; // oldest first
}

/** What `x402Reader.payment` says of a payment, the parts the feed uses. */
export interface PaymentRead {
  status: "None" | "Authorized" | "Disputed" | "Resolved" | "Captured" | "Voided";
  disputeWindowEnd: number; // unix seconds
  authorizedAmount: bigint; // USDC units (6 decimals)
  payer: Address;
  receiver?: Address;
  /** The token paid in: the feed formats amounts as USDC only for Arc's USDC. */
  token?: Address;
}

/** One row's latest read: the payment, the dispute's progress when it is in court, or the error. */
export interface RowRead {
  payment?: PaymentRead;
  dispute?: KlerosX402DisputeProgress;
  /** The court progress of a disputed payment could not be read this time; `dispute` is the last good read, if any. */
  disputeError?: string;
  /** The payment is read as in court and its court progress is being read now; `dispute` is the last good read, if any. */
  disputePending?: boolean;
  error?: string;
  now: number; // the Arc block time the read compares the window with
  eventCount: number; // the row's events when read: a new event means a new read
}

export type RowTone = "open" | "court" | "ok" | "err" | "idle";

export type RowKey =
  | "loading"
  | "unreadable"
  | "not-found"
  | "window-open"
  | "window-closed"
  | "case-not-opened"
  | "in-court"
  | "settled";

/** What a row says: a short pill, a sentence for the feed (anyone's payment) and one for its payer ("you"). */
export interface RowState {
  key: RowKey;
  tone: RowTone;
  pill: string;
  feed: string;
  mine: string;
  final: boolean; // settled: never read again
  windowEnd?: number; // while the window is open
  caseNumber?: bigint;
  /** The payer has something to do, or to know, now: the card stands out in "Your payments". */
  attention: boolean;
}

export interface BlockRange {
  from: bigint;
  to: bigint;
}

/**
 * The blocks page `index` covers, newest first: page 0 ends at `head`, each page is `pageBlocks` long, and no page
 * starts before the operator's deploy block. Null once the pages before it reached the deploy block.
 */
export function pageRange(head: bigint, deployBlock: bigint, pageBlocks: bigint, index: number): BlockRange | null {
  if (pageBlocks < 1n) throw new Error(`pageBlocks must be at least 1, not ${pageBlocks}`);
  const to = head - BigInt(index) * pageBlocks;
  if (to < deployBlock) return null;
  const start = to - pageBlocks + 1n;
  return { from: start > deployBlock ? start : deployBlock, to };
}

/** The ranges a read of [from, to] asks the RPC for, at most `max` blocks each, oldest first. */
export function logChunks(from: bigint, to: bigint, max: bigint = MAX_LOG_SPAN): BlockRange[] {
  const out: BlockRange[] = [];
  for (let start = from; start <= to; start += max) out.push({ from: start, to: start + max - 1n < to ? start + max - 1n : to });
  return out;
}

const eventKey = (e: FeedEvent) => `${e.block}:${e.logIndex}`;

const byChain = (a: FeedEvent, b: FeedEvent) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1);

/** Events once each (pages and polls can read the same log again), oldest first. */
export function dedupeEvents(events: FeedEvent[]): FeedEvent[] {
  const seen = new Map<string, FeedEvent>();
  for (const e of events) if (!seen.has(eventKey(e))) seen.set(eventKey(e), { ...e, paymentHash: e.paymentHash.toLowerCase() as Hex });
  return [...seen.values()].sort(byChain);
}

/**
 * The feed's rows: one per payment, the one with the latest event first; then the seed payments no event read names,
 * in their own order. A seed with events read is an ordinary row (marked `seed`).
 */
export function mergeRows(events: FeedEvent[], seeds: readonly Hex[]): FeedRow[] {
  const rows = new Map<string, FeedRow>();
  for (const e of dedupeEvents(events)) {
    const row = rows.get(e.paymentHash) ?? { hash: e.paymentHash, seed: false, events: [] };
    row.events.push(e);
    row.lastBlock = e.block;
    row.lastTime = e.time ?? row.lastTime;
    if (e.name === "PaymentAuthorized" && e.payer) row.payer = e.payer;
    rows.set(e.paymentHash, row);
  }
  const seedSet = new Set(seeds.map((s) => s.toLowerCase()));
  for (const row of rows.values()) row.seed = seedSet.has(row.hash);
  const recent = [...rows.values()].sort((a, b) => byChain(a.events[a.events.length - 1], b.events[b.events.length - 1])).reverse();
  const quiet: FeedRow[] = [];
  for (const s of seeds) {
    const hash = s.toLowerCase() as Hex;
    if (!rows.has(hash) && !quiet.some((r) => r.hash === hash)) quiet.push({ hash, seed: true, events: [] });
  }
  return [...recent, ...quiet];
}

/** A settled payment does not change again. */
export const isSettled = (p?: PaymentRead) => p?.status === "Captured" || p?.status === "Voided";

/** In court on Arbitrum or on the way there and back: `status()` gives the dispute's progress. */
export const isInDispute = (p?: PaymentRead) => p?.status === "Disputed" || p?.status === "Resolved";

/**
 * A row is read again when it was never read, its read failed, it has new events, or it is in dispute (the case moves
 * on Arbitrum, with no event on Arc). An Authorized payment changes only by an operator event the feed polls anyway, or
 * by its window running out, which `rowState` judges against the latest head; a settled one never changes.
 */
export function needsRead(row: FeedRow, read?: RowRead): boolean {
  return !read || !!read.error || read.eventCount !== row.events.length || isInDispute(read.payment);
}

const last = (events: FeedEvent[], name: FeedEventName) => [...events].reverse().find((e) => e.name === name);

const caseText = (n?: bigint) => (n === undefined ? "the court case" : `case ${n}`);

/**
 * What a row says, from its payment, its events, in court the dispute's progress, and the chain's time: `now` (the
 * latest head's) when given, else the time of the read.
 */
export function rowState(row: FeedRow, read?: RowRead, now?: number): RowState {
  const base = { final: false, attention: false };
  if (!read) return { ...base, key: "loading", tone: "idle", pill: "Loading", feed: "Loading this payment", mine: "Loading this payment" };
  if (read.error || !read.payment)
    return {
      ...base,
      key: "unreadable",
      tone: "err",
      pill: "Not read",
      feed: "This payment could not be read",
      mine: "This payment could not be read. It is tried again in a moment.",
    };
  const p = read.payment;
  const events = row.events;
  if (p.status === "None")
    return { ...base, key: "not-found", tone: "idle", pill: "Not found", feed: "No payment with this ID on Arc", mine: "No payment with this ID on Arc" };

  if (p.status === "Authorized") {
    if ((now ?? read.now) >= p.disputeWindowEnd)
      return {
        ...base,
        key: "window-closed",
        tone: "idle",
        pill: "Window closed",
        feed: "Window closed. The merchant can collect the payment",
        mine: "The window closed with no dispute. The merchant can now collect the payment.",
      };
    // Reopened: the home chain could not open the case, and the failure came back to Arc.
    const failed = last(events, "DisputeCreationFailed");
    const reopened = failed && !events.some((e) => e.name === "DisputeOpened" && byChain(e, failed) > 0);
    if (reopened) {
      const claimed = events.some((e) => e.name === "FeeRefundClaimed" && e.disputeID === failed.disputeID);
      return {
        ...base,
        key: "case-not-opened",
        tone: "err",
        pill: "Case not opened",
        feed: "The court case could not open. The window is open again",
        mine: `The court case could not open, so your window is open again. ${
          claimed ? "The court part of your fee was refunded." : "The court part of your fee can be refunded."
        }`,
        windowEnd: p.disputeWindowEnd,
        attention: true,
      };
    }
    return {
      ...base,
      key: "window-open",
      tone: "open",
      pill: "Window open",
      feed: "Paid into escrow. The buyer can still dispute",
      mine: "In escrow. Check the file you got: you can still dispute it.",
      windowEnd: p.disputeWindowEnd,
      attention: true,
    };
  }

  if (isInDispute(p)) {
    const d = read.dispute;
    const court = { ...base, key: "in-court" as const, tone: "court" as const, caseNumber: d?.caseNumber };
    // Never a made-up stage: without a read of the court's progress, the row says it is unread.
    if (!d && read.disputeError)
      return {
        ...court,
        tone: "err",
        pill: "Disputed",
        feed: "Disputed. Its court progress could not be read; trying again",
        mine: "You disputed this payment. Its court progress could not be read; this page tries again in a moment.",
      };
    if (!d && read.disputePending)
      return {
        ...court,
        pill: "Disputed",
        feed: "Disputed. Reading its court progress…",
        mine: "You disputed this payment. Reading its court progress…",
      };
    switch (d?.step) {
      case "creation-failed":
      case "failure-received":
        return {
          ...base,
          key: "case-not-opened",
          tone: "err",
          pill: "Case not opened",
          feed: "The court case could not open",
          mine: "The court case could not open. Once Arc hears of it, your window opens again and the court part of your fee can be refunded.",
          attention: true,
        };
      case "delivered":
        return {
          ...court,
          pill: "Disputed",
          feed: "Disputed. The case waits to open on Arbitrum",
          mine: "Your dispute reached Arbitrum and waits to open in court.",
        };
      case "case-open":
        return {
          ...court,
          pill: `In court · ${caseText(d.caseNumber)}`,
          feed: `In court: ${caseText(d.caseNumber)}`,
          mine: `Your dispute is court ${caseText(d.caseNumber)}. Jurors decide it on Arbitrum.`,
        };
      case "ruled":
        return {
          ...court,
          pill: "Ruled",
          feed: `The court ruled on ${caseText(d.caseNumber)}. The ruling is on its way back`,
          mine: `The court ruled on ${caseText(d.caseNumber)}. The ruling is on its way back to Arc.`,
        };
      case "ruling-received":
      case "settlement-deferred":
      case "executed":
        return {
          ...court,
          pill: "Ruling back",
          feed: "The ruling is back on Arc and waits to be applied",
          mine: `The ruling of ${caseText(d.caseNumber)} is back on Arc and waits to be applied.`,
        };
      case "reopened":
      case "sent":
      default:
        return {
          ...court,
          pill: "Disputed",
          feed: "Disputed. The case is on its way to the court",
          mine: "You disputed this payment. The case is on its way to the court on Arbitrum.",
        };
    }
  }

  // Captured or Voided: who was paid is the payment's status; the events say how it got there.
  const settled = { ...base, key: "settled" as const, final: true };
  const ruled = last(events, "RulingExecuted");
  if (p.status === "Captured") {
    if (ruled)
      return {
        ...settled,
        tone: "idle",
        pill: "Paid to merchant",
        feed: ruled.ruling === 0n ? "The court gave no ruling, so the merchant was paid" : "The court ruled for the merchant",
        mine:
          ruled.ruling === 0n
            ? "The court gave no ruling, so the merchant was paid."
            : "The court ruled for the merchant, who was paid.",
      };
    if (events.some((e) => e.name === "PayerAccepted"))
      return {
        ...settled,
        tone: "ok",
        pill: "Released",
        feed: "The buyer released the payment",
        mine: "You released the payment to the merchant.",
      };
    if (events.some((e) => e.name === "CapturedUnchallenged"))
      return {
        ...settled,
        tone: "idle",
        pill: "Paid to merchant",
        feed: "Window closed. Paid to the merchant",
        mine: "The window closed with no dispute. The merchant was paid.",
      };
    return { ...settled, tone: "idle", pill: "Paid to merchant", feed: "Paid to the merchant", mine: "The merchant was paid." };
  }
  if (ruled)
    return {
      ...settled,
      tone: "ok",
      pill: "Refunded",
      feed: ruled.ruling === 0n ? "The court gave no ruling, so the buyer was refunded" : "The court refunded the buyer",
      mine:
        ruled.ruling === 0n
          ? "The court gave no ruling, so the payment came back to your wallet."
          : "The court ruled for you. The payment is back in your wallet.",
    };
  if (events.some((e) => e.name === "MerchantRefunded"))
    return { ...settled, tone: "ok", pill: "Refunded", feed: "The merchant refunded the buyer", mine: "The merchant refunded you." };
  return { ...settled, tone: "ok", pill: "Refunded", feed: "Refunded to the buyer", mine: "The payment came back to your wallet." };
}

/** A payment ID as the escrow knows it: 0x and 64 hex digits. */
export const isPaymentHash = (s: string): s is Hex => /^0x[0-9a-fA-F]{64}$/.test(s);

/** The court and the number of jurors in the operator's arbitrator extra data (court ID, then juror count). */
export function courtSettings(extraData: Hex): { court: bigint; jurors: bigint } | null {
  const hex = extraData.slice(2);
  if (hex.length < 128) return null;
  return { court: BigInt(`0x${hex.slice(0, 64)}`), jurors: BigInt(`0x${hex.slice(64, 128)}`) };
}

/** USDC to hold to buy one picture and dispute it, rounded up to the cent, in native units (18 decimals). */
export function loopCost(priceUnits: bigint, disputeCost: bigint): bigint {
  const total = priceUnits * 10n ** 12n + disputeCost;
  const cent = 10n ** 16n;
  return ((total + cent - 1n) / cent) * cent;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A length of time in words: "1 hour", "1 hour 30 minutes", "45 minutes", "2 days". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return plural(s, "second");
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days) return hours ? `${plural(days, "day")} ${plural(hours, "hour")}` : plural(days, "day");
  if (hours) return minutes ? `${plural(hours, "hour")} ${plural(minutes, "minute")}` : plural(hours, "hour");
  return plural(minutes, "minute");
}

/** Time left, short: "42 min", "1 h 5 min", "under a minute". */
export function shortLeft(seconds: number): string {
  if (seconds < 60) return "under a minute";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** How long ago, short: "just now", "12 min ago", "3 h ago", "2 days ago". */
export function timeAgo(now: number, then: number): string {
  const s = Math.max(0, now - then);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "1 day ago" : `${d} days ago`;
}

/** How far back the loaded pages reach, for the feed's footer. */
export function coverText(pages: number, reachedStart: boolean): string {
  if (reachedStart) return "Every payment since the escrow opened";
  return `Payments from the last ${pages * PAGE_HOURS} hours`;
}
