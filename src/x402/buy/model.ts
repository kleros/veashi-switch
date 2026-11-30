// The buy flow's state, as pure functions of what the chain says (the SDK reader's `status`) and what this browser
// did: which of the four steps the visitor is on, whether release and dispute are offered, how long the window has
// left on the chain's clock, where a dispute is on the loop, and how a settled payment ended.
import type { Address, Hex } from "viem";
import { isAddressEqual } from "viem";
import type { KlerosX402DisputeStep, KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { formatAmount } from "../../components/format";
import { X402 } from "../config";

export type BuyStep = 1 | 2 | 3 | 4;

export const STEP_NAMES: Record<BuyStep, string> = { 1: "Buy", 2: "Check the file", 3: "Court", 4: "Payout" };

/** What this browser did to the payment, before the chain read shows it. */
export type LocalMove =
  | { kind: "released"; hash: Hex }
  /** `fee`: the arbitration cost the dispute transaction paid (native USDC, 18 decimals), as the SDK confirmed it. */
  | { kind: "disputed"; hash: Hex; disputeID: bigint; fee?: bigint }
  | null;

/** The step to show: from the chain's stage, moved on at once by a move this browser just made. */
export function stepOf(status: KlerosX402PaymentStatus | undefined, local: LocalMove): BuyStep {
  const fromChain: BuyStep =
    !status || status.stage === "not-found" || status.stage === "window-open"
      ? 2
      : status.stage === "in-court" || status.stage === "case-not-opened"
        ? 3
        : 4;
  const fromLocal: BuyStep = local?.kind === "released" ? 4 : local?.kind === "disputed" ? 3 : 2;
  return Math.max(fromChain, fromLocal) as BuyStep;
}

/** Seconds left in the dispute window on the chain's clock, counted on from when `now` was read. Never negative. */
export function secondsLeft(windowEnd: bigint | number, chainNow: bigint, readAtMs: number, nowMs: number): number {
  const elapsed = Math.max(0, Math.floor((nowMs - readAtMs) / 1000));
  return Math.max(0, Number(BigInt(windowEnd) - chainNow) - elapsed);
}

/** "1 h 4 min", "9 min 05 s", "42 s". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return `${m} min ${String(r).padStart(2, "0")} s`;
  return `${r} s`;
}

export interface Offered {
  /** The window is open on chain: release and dispute are the buyer's moves. */
  open: boolean;
  release: boolean;
  dispute: boolean;
  /** Why a move is not available, in a sentence; null when both are. */
  reason: string | null;
}

/**
 * Release and dispute are offered while the payment is Authorized and its window is open, to the payer's wallet only;
 * a dispute also needs the files this browser kept.
 */
export function offeredMoves(
  status: KlerosX402PaymentStatus | undefined,
  left: number,
  account: Address | null | undefined,
  onArc: boolean,
  hasFiles: boolean,
): Offered {
  const p = status?.payment;
  const open = !!p && p.status === "Authorized" && left > 0;
  if (!open) return { open: false, release: false, dispute: false, reason: null };
  const payer = p!.paymentInfo.payer as Address;
  if (!account) return { open, release: false, dispute: false, reason: "Connect the wallet that paid to release or dispute." };
  if (!isAddressEqual(account, payer))
    return {
      open,
      release: false,
      dispute: false,
      reason: `Only the wallet that paid (${payer}) can release or dispute this payment.`,
    };
  if (!onArc)
    return { open, release: false, dispute: false, reason: "Switch your wallet to Arc Testnet to release or dispute." };
  if (!hasFiles)
    return {
      open,
      release: true,
      dispute: false,
      reason:
        "This browser does not hold the file you received for this payment, so it cannot open a dispute. " +
        "Open it in the browser you bought with.",
    };
  return { open, release: true, dispute: true, reason: null };
}

/** The loop a dispute travels, in order. Arc holds 0, 1, 5, 6; Arbitrum Sepolia 2, 3, 4. */
export const LOOP = [
  { id: "pay", title: "Pay into escrow", chain: "arc" },
  { id: "sent", title: "Dispute sent", chain: "arc" },
  { id: "court", title: "Court gets the case", chain: "arb" },
  { id: "jurors", title: "Jurors decide", chain: "arb" },
  { id: "back", title: "Ruling sent back", chain: "arb" },
  { id: "arrives", title: "Ruling arrives", chain: "arc" },
  { id: "money", title: "Money moves", chain: "arc" },
] as const;

export interface LoopProgress {
  /** Nodes before this index are done. */
  done: number;
  /** The node being worked on now, if any. */
  current: number | null;
  /** The node where the path stopped (the court could not open the case). */
  failed: number | null;
}

/** Where a dispute is on the loop, from the reader's step. No dispute: only the payment is done. */
export function loopProgress(step: KlerosX402DisputeStep | undefined): LoopProgress {
  switch (step) {
    case undefined:
      return { done: 1, current: null, failed: null };
    case "sent":
      // crossing over Axelar, between "Dispute sent" and the court: no node is being worked on yet
      return { done: 2, current: null, failed: null };
    case "delivered":
      return { done: 2, current: 2, failed: null };
    case "case-open":
      return { done: 3, current: 3, failed: null };
    case "ruled":
      return { done: 4, current: 4, failed: null };
    case "ruling-received":
    case "settlement-deferred":
      return { done: 6, current: 6, failed: null };
    case "executed":
      return { done: 7, current: null, failed: null };
    case "creation-failed":
    case "failure-received":
    case "reopened":
      return { done: 2, current: null, failed: 2 };
  }
}

/** One line on where the case is now, for the Court step. */
/** The case in a few words, for the page's status line. */
export function caseShort(step: KlerosX402DisputeStep | undefined): string {
  switch (step) {
    case undefined:
    case "sent":
      return "Disputed · crossing to Arbitrum";
    case "delivered":
      return "Disputed · waiting for the court case";
    case "case-open":
      return "In court · the case is open";
    case "ruled":
      return "Ruled · the ruling is on its way to Arc";
    case "ruling-received":
    case "settlement-deferred":
      return "Ruling on Arc · not applied yet";
    case "executed":
      return "Ruling applied";
    case "creation-failed":
    case "failure-received":
    case "reopened":
      return "The court could not open the case";
  }
}

export function caseLine(step: KlerosX402DisputeStep | undefined): string {
  switch (step) {
    case undefined:
    case "sent":
      return "Your dispute is crossing to Arbitrum over Axelar.";
    case "delivered":
      return "Your dispute is on Arbitrum. Waiting for the court case to open.";
    case "case-open":
      return "The court has the case. Its page on Kleros Court shows where the jurors are.";
    case "ruled":
      return "The jurors ruled. The ruling is on its way back to Arc.";
    case "ruling-received":
    case "settlement-deferred":
      return "The ruling is on Arc. The money moves when it is applied.";
    case "executed":
      return "The ruling was applied.";
    case "creation-failed":
    case "failure-received":
      return "The court could not open the case. The payment opens to a new dispute once that news reaches Arc.";
    case "reopened":
      return "The court could not open the case. The payment is open to a new dispute again.";
  }
}

export interface Payout {
  tone: "ok" | "warn" | "info";
  title: string;
  body: string;
  /** Who got the money: "split" when each side got a part. */
  to: "buyer" | "shop" | "split" | "pending";
}

/** How the payment ended, or will: the Payout step. `amount` is the price as text ("0.01 USDC"). */
export function payoutOf(status: KlerosX402PaymentStatus | undefined, local: LocalMove, amount: string): Payout {
  if (status?.stage === "window-closed")
    return {
      tone: "info",
      title: "The window closed without a dispute",
      body: `The merchant can now collect the ${amount}. Nobody can dispute this payment any more.`,
      to: "shop",
    };
  if (status?.stage === "settled") {
    const p = status.payment;
    // A partial capture (the merchant refunded part): both legs, never the whole amount to one side.
    if (p && p.capturedAmount > 0n && p.capturedAmount < p.authorizedAmount) {
      const fmt = (units: bigint) => formatAmount(units, X402.usdcDecimals, "USDC");
      return {
        tone: "ok",
        title: "The payment was split",
        body: `${fmt(p.capturedAmount)} went to the merchant and ${fmt(p.authorizedAmount - p.capturedAmount)} back to your wallet.`,
        to: "split",
      };
    }
    switch (status.outcome) {
      case "released-early":
        return { tone: "ok", title: "You paid the merchant", body: `${amount} went to the merchant when you released it.`, to: "shop" };
      case "captured":
        return {
          tone: "ok",
          title: "The merchant was paid",
          body: `${amount} went to the merchant after the window closed.`,
          to: "shop",
        };
      case "refunded":
        return { tone: "ok", title: "The merchant refunded you", body: `${amount} went back to your wallet.`, to: "buyer" };
      case "ruled": {
        const ruling = status.dispute?.ruling;
        if (ruling === 1n)
          return {
            tone: "ok",
            title: "The court sided with you",
            body: `${amount} went back to your wallet on Arc.`,
            to: "buyer",
          };
        if (ruling === 2n)
          return { tone: "info", title: "The court sided with the merchant", body: `${amount} went to the merchant.`, to: "shop" };
        return {
          tone: "info",
          title: "The court refused to decide",
          body: `When the court refuses to arbitrate, this escrow pays the merchant: ${amount} went to the merchant.`,
          to: "shop",
        };
      }
      default:
        return p?.status === "Voided"
          ? { tone: "ok", title: "Refunded", body: `${amount} went back to your wallet.`, to: "buyer" }
          : { tone: "ok", title: "The merchant was paid", body: `${amount} went to the merchant.`, to: "shop" };
    }
  }
  if (local?.kind === "released")
    return { tone: "ok", title: "You paid the merchant", body: `${amount} goes to the merchant with your release.`, to: "shop" };
  return { tone: "info", title: "Not settled yet", body: "The payment is still in escrow.", to: "pending" };
}
