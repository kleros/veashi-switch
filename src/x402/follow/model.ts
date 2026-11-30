// The payment page's model: what the chains say about one x402 payment (the SDK reader's `status`, which alone decides
// the stage, plus the transactions read for links) turned into what the page shows. Pure, so every stage the reader
// returns is unit-tested (model.test.ts). The page only reads: it never offers a transaction, and says who moves each
// step (the buyer, the merchant, Axelar, the delivery step a relayer runs, the keeper, the jurors).
import type { Address, Hex } from "viem";
import type { KlerosX402DisputeStep, KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { formatAmount } from "../../components/format";
import { X402 } from "../config";

// ---------------------------------------------------------------------------------------------------------------
// Facts

/** A transaction that logged one of the events the page links. */
export interface TxRef {
  hash: Hex;
  block: bigint;
}

/** The transactions of one dispute, each present once read. */
export interface DisputeTxs {
  disputeID: bigint;
  /** DisputeOpened on Arc: the buyer's dispute transaction, which also sends the case over Axelar. */
  opened?: TxRef;
  /** The fee paid with it (juror fees plus bridging), in Arc's native USDC (18 decimals). */
  fee?: bigint;
  /** When the dispute left Arc (its block's time, chain seconds): how long the first crossing has taken. */
  openedAt?: number;
  /** Axelar stored the case's message on Arbitrum (the adapter's HashStored), enough oracles for the threshold. */
  carried?: TxRef;
  /** The delivery step on Arbitrum (HomeGateway DisputeReceived). */
  delivered?: TxRef;
  /** The court case opened (HomeGateway CrossChainDisputeIncoming). */
  caseOpened?: TxRef;
  /** Arbitrum could not open the case and sent the failure back (HomeGateway DisputeCreationFailed). */
  creationFailed?: TxRef;
  /** The ruling sent back from Arbitrum (HomeGateway RulingDispatched). */
  rulingSent?: TxRef;
  /** When the ruling or the failure left Arbitrum (its block's time, chain seconds). */
  sentBackAt?: number;
  /** Axelar stored the ruling's (or the failure's) message on Arc. */
  carriedBack?: TxRef;
  /** The delivery step on Arc (ForeignGateway RulingReceived or CreationFailureReceived). */
  arrived?: TxRef;
  /** Applied on Arc: the money moved (RulingExecuted), or the window opened again (the operator's DisputeCreationFailed). */
  applied?: TxRef;
  /** The ruling was recorded but the payout did not go through (SettlementDeferred). */
  deferred?: TxRef;
  /** The juror fees of a failed dispute paid back to the buyer (FeeRefundClaimed). */
  refundClaimed?: TxRef;
}

export interface PaymentTxs {
  /** PaymentAuthorized: the money went into escrow. */
  authorized?: TxRef;
  /** PayerAccepted: the buyer released it early. */
  released?: TxRef;
  /** CapturedUnchallenged: paid to the merchant after the window. */
  captured?: TxRef;
  /** MerchantRefunded, each raise of the refund the merchant conceded. */
  refunds: TxRef[];
  /** By dispute, oldest first. */
  disputes: DisputeTxs[];
}

/**
 * Where an open case is on Kleros Court (KlerosCore on Arbitrum Sepolia), read beside the status while the reader says
 * "case-open": the SDK tells only that the case exists and has no ruling yet.
 */
export interface CourtRead {
  /** KlerosCore's period: 0 evidence, 1 commit, 2 vote, 3 appeal, 4 execution. */
  period: number;
  /**
   * When the period ends (chain seconds). For evidence, commit and vote this is the latest end: the court can move on
   * as soon as every juror has acted. For the appeal period it is the court's own deadline.
   */
  periodEnd?: number;
  /** The ruling as the votes stand, read once voting is over. */
  ruling?: bigint;
  tied?: boolean;
}

export interface FollowRead {
  status: KlerosX402PaymentStatus;
  txs: PaymentTxs;
  /** The open case's period on Kleros Court; absent when not open, or when it could not be read. */
  court?: CourtRead;
  /** Local clock (ms) when `status.now` was read: the countdown runs from there. */
  readAt: number;
  /** Set when the transaction links could not be refreshed: the stage is still current, some links may lag. */
  linksError?: string;
}

export const noTxs = (): PaymentTxs => ({ refunds: [], disputes: [] });

// ---------------------------------------------------------------------------------------------------------------
// Links

export interface TxLink {
  label: string;
  href: string;
}

export const arcTxUrl = (hash: Hex) => `${X402.arcExplorerUrl}/tx/${hash}`;
export const arcAddressUrl = (address: Address) => `${X402.arcExplorerUrl}/address/${address}`;
export const arbTxUrl = (hash: Hex) => `${X402.homeExplorerUrl}/tx/${hash}`;
/** Axelarscan finds a cross-chain call by the transaction that sent it, on the chain it left from. */
export const axelarUrl = (hash: Hex) => `https://testnet.axelarscan.io/gmp/${hash}`;
export const courtCaseUrl = (caseNumber: bigint) => `${X402.courtUrl}/#/cases/${caseNumber}/overview`;

const arcLink = (tx: TxRef | undefined, label = "Arc explorer"): TxLink[] => (tx ? [{ label, href: arcTxUrl(tx.hash) }] : []);
const arbLink = (tx: TxRef | undefined, label = "Arbiscan"): TxLink[] => (tx ? [{ label, href: arbTxUrl(tx.hash) }] : []);
const axelarLink = (tx: TxRef | undefined): TxLink[] => (tx ? [{ label: "Axelarscan", href: axelarUrl(tx.hash) }] : []);

// ---------------------------------------------------------------------------------------------------------------
// Words

/** Who is looking: the page speaks to the buyer as "you". */
export type Viewer = "buyer" | "merchant" | "visitor";

export function viewerOf(status: KlerosX402PaymentStatus, account: string | null | undefined): Viewer {
  const info = status.payment?.paymentInfo;
  if (!info || !account) return "visitor";
  if (info.payer.toLowerCase() === account.toLowerCase()) return "buyer";
  if (info.receiver.toLowerCase() === account.toLowerCase()) return "merchant";
  return "visitor";
}

const usdcUnits = (units: bigint) => formatAmount(units, X402.usdcDecimals, "USDC");

/** True when a payment is in the token this page formats: Arc's USDC (6 decimals as an ERC-20). */
export const isUsdcPayment = (status: KlerosX402PaymentStatus) =>
  status.payment?.paymentInfo.token.toLowerCase() === X402.usdc.toLowerCase();

/**
 * An amount of the payment's token. Anyone can open a payment on the operator, in any token: only USDC is formatted as
 * USDC, anything else is shown as raw units of its token address.
 */
export const amountOf = (status: KlerosX402PaymentStatus) => (units: bigint) =>
  isUsdcPayment(status) || !status.payment
    ? usdcUnits(units)
    : `${units} units of token ${status.payment.paymentInfo.token.slice(0, 6)}…${status.payment.paymentInfo.token.slice(-4)}`;

/** Where a settled payment's money went: the merchant's captured part, and the rest back to the buyer. */
export function settledLegs(p: { authorizedAmount: bigint; capturedAmount: bigint }): { merchant: bigint; buyer: bigint } {
  return { merchant: p.capturedAmount, buyer: p.authorizedAmount - p.capturedAmount };
}

/** "28 min", "2 h 05 min", "40 s": time since something happened. */
export function formatAgo(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s >= 86_400) return `${Math.floor(s / 86_400)} d ${Math.floor((s % 86_400) / 3600)} h`;
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min`;
  return `${s} s`;
}

/** Arc's native USDC, in which the dispute fee is paid: 18 decimals. */
export const nativeUsdc = (wei: bigint) => formatAmount(wei, 18, "USDC");

/** What a ruling means on this escrow. 0 is the court refusing to arbitrate, which pays the merchant here (decision 32). */
export function rulingWords(ruling: bigint | undefined): { short: string; winner: "buyer" | "merchant" } {
  if (ruling === 1n) return { short: "refund the buyer", winner: "buyer" };
  if (ruling === 2n) return { short: "pay the merchant", winner: "merchant" };
  return { short: "refused to arbitrate", winner: "merchant" };
}

/** "9 min 05 s", "1 h 02 min", "40 s": time left in a window. */
export function formatLeft(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return `${s} s`;
}

/** A time of day on the visitor's clock, from chain seconds. */
export const clockOf = (seconds: number | bigint) =>
  new Date(Number(seconds) * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The chain's time now, in seconds: the reader's `now`, moved on by the local clock since the read. */
export const chainNow = (read: FollowRead, nowMs: number) => Number(read.status.now) + Math.max(0, nowMs - read.readAt) / 1000;

const SUCCESS: KlerosX402DisputeStep[] = ["sent", "delivered", "case-open", "ruled", "ruling-received", "settlement-deferred", "executed"];
const FAILURE: KlerosX402DisputeStep[] = ["creation-failed", "failure-received", "reopened"];

export const isFailureStep = (step: KlerosX402DisputeStep) => FAILURE.includes(step);

/** How far along the success path a step is, 0 for "sent"; the failure path counts from "delivered". */
function rank(step: KlerosX402DisputeStep): number {
  const i = SUCCESS.indexOf(step);
  return i >= 0 ? i : SUCCESS.indexOf("delivered") + 1 + FAILURE.indexOf(step);
}

/** The latest dispute's transactions, if read. */
export function latestDisputeTxs(read: FollowRead): DisputeTxs | undefined {
  const id = read.status.dispute?.disputeID;
  return id === undefined ? undefined : read.txs.disputes.find((d) => d.disputeID === id);
}

/**
 * The latest dispute's fee for the facts list, in the now card's words: a dispute the Court could not open gives the
 * buyer the juror part back (claimable once the failure reaches Arc); the bridge part, and any fee of a case that was
 * opened, is not returned.
 */
export function feeFact(read: FollowRead): { text: string; refundTx?: TxRef } | undefined {
  const dt = latestDisputeTxs(read);
  const d = read.status.dispute;
  if (dt?.fee === undefined || !d) return undefined;
  const fee = nativeUsdc(dt.fee);
  const refund = read.status.failedDisputes.find((f) => f.disputeID === dt.disputeID)?.refund;
  if (refund === "claimed") {
    return { text: `${fee}. The juror part was refunded to the buyer; the bridge part is not returned.`, refundTx: dt.refundClaimed };
  }
  if (refund === "claimable") return { text: `${fee}. The juror part can be refunded to the buyer; the bridge part is not returned.` };
  if (isFailureStep(d.step)) {
    return { text: `${fee}. The juror part can be refunded once the failure reaches Arc; the bridge part is not returned.` };
  }
  return { text: `${fee}, not returned` };
}

/** True when the payment has had a dispute, now or before. */
export const wasDisputed = (status: KlerosX402PaymentStatus) => status.dispute !== undefined || status.failedDisputes.length > 0;

/** An open case in the court's own terms: the phase note, the jurors' step on the path, and the answer card. */
export function courtWords(court: CourtRead | undefined): {
  phase: string;
  node: { title: string; detail: string };
  headline: string;
  lede: string;
} {
  const until = court?.periodEnd !== undefined ? clockOf(court.periodEnd) : undefined;
  const voted = court?.ruling !== undefined && !court.tied ? rulingWords(court.ruling).short : undefined;
  switch (court?.period) {
    case 0:
      return {
        phase: "jurors drawn",
        node: { title: "Jurors decide", detail: "Evidence period" },
        headline: "In court: jurors are drawn",
        lede: `The jurors read the files${until ? ` until ${until} at the latest` : ""}. Voting comes next.`,
      };
    case 1:
    case 2:
      return {
        phase: "jurors voting",
        node: { title: "Jurors decide", detail: "Voting now" },
        headline: "In court: the jurors are voting",
        lede: `Voting ends${until ? ` by ${until} at the latest` : " soon"}.`,
      };
    case 3:
      return {
        phase: "appeal window",
        node: { title: "Jurors voted", detail: `${voted ? capitalize(voted) : "Tied"}${until ? `, appeal until ${until}` : ""}` },
        headline: voted ? `The jurors voted: ${voted}` : "The jurors' vote is tied",
        lede: `Either side can appeal on Kleros Court${until ? ` until ${until}` : ""}. If nobody does, the ruling goes back to Arc and the money moves.`,
      };
    case 4:
      return {
        phase: "ruling final",
        node: { title: "Jurors ruled", detail: voted ? capitalize(voted) : "Final" },
        headline: voted ? `The ruling is final: ${voted}` : "The ruling is final",
        lede: "It goes back to Arc once it is executed on Kleros Court. Then the money moves.",
      };
  }
  return {
    phase: "case open",
    node: { title: "Jurors decide", detail: "Case open" },
    headline: "In court: the case is open",
    lede: "Its page on Kleros Court shows where the jurors are.",
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The four phases (Buy, Check, Court, Payout), as on the buy flow's steps

export type PhaseState = "done" | "current" | "upcoming" | "skipped" | "failed";

export interface Phase {
  key: "buy" | "check" | "court" | "payout";
  label: string;
  /** What happened in it, or is happening: "paid", "disputed", "deciding". */
  note: string;
  state: PhaseState;
}

/**
 * The four phases, and the current one's number: null when none is current (the court could not open the case and the
 * window has not opened again yet), so no counter claims a step.
 */
export function phasesOf(status: KlerosX402PaymentStatus, court?: CourtRead): { phases: Phase[]; step: number | null; done: boolean } {
  const { stage, dispute, payment } = status;
  const disputed = wasDisputed(status);
  const reopened = dispute?.step === "reopened";
  const step = dispute?.step;
  const buy: Phase = { key: "buy", label: "Buy", note: "paid", state: "done" };
  let check: Phase = { key: "check", label: "Check", note: "window open", state: "current" };
  // While a dispute is still possible the court is ahead, not ruled out: it is skipped only once the window closed.
  let courtPhase: Phase = { key: "court", label: "Court", note: disputed ? "" : "not needed", state: disputed ? "upcoming" : "skipped" };
  let payout: Phase = { key: "payout", label: "Payout", note: "", state: "upcoming" };

  if (stage === "window-open") {
    check = { ...check, note: reopened ? "window open again" : "window open" };
    if (!disputed) courtPhase = { ...courtPhase, note: "only if disputed", state: "upcoming" };
    if (reopened) courtPhase = { ...courtPhase, note: "case not opened", state: "failed" };
  } else if (stage === "window-closed") {
    check = { ...check, note: reopened ? "no new dispute" : "no dispute", state: "done" };
    if (reopened) courtPhase = { ...courtPhase, note: "case not opened", state: "failed" };
    payout = { ...payout, note: "the merchant can collect it", state: "current" };
  } else if (stage === "in-court") {
    check = { ...check, note: "disputed", state: "done" };
    const ruled = step !== undefined && rank(step) >= rank("ruled");
    const refused = dispute?.ruling === 0n;
    courtPhase = {
      ...courtPhase,
      note: ruled ? (refused ? "refused to rule" : "ruled") : step === "case-open" ? courtWords(court).phase : "on its way",
      state: ruled ? "done" : "current",
    };
    if (ruled)
      payout =
        step === "settlement-deferred"
          ? { ...payout, note: "payout pending, retry needed", state: "current" }
          : { ...payout, note: "ruling on its way", state: "current" };
  } else if (stage === "case-not-opened") {
    check = { ...check, note: reopened ? "window open again" : "disputed", state: reopened ? "current" : "done" };
    courtPhase = { ...courtPhase, note: "case not opened", state: "failed" };
  } else if (stage === "settled") {
    const outcome = status.outcome;
    check = {
      ...check,
      note:
        outcome === "released-early"
          ? "released"
          : outcome === "captured"
            ? "no dispute"
            : disputed
              ? "disputed"
              : outcome === "refunded"
                ? "merchant refunded"
                : "settled",
      state: "done",
    };
    if (outcome === "ruled") courtPhase = { ...courtPhase, note: (dispute?.ruling ?? payment?.ruling) === 0n ? "refused to rule" : "ruled", state: "done" };
    else if (disputed) courtPhase = { ...courtPhase, note: "case not opened", state: "failed" };
    const legs = payment ? settledLegs(payment) : { merchant: 0n, buyer: 0n };
    payout = {
      ...payout,
      note: legs.merchant > 0n && legs.buyer > 0n ? "split" : legs.merchant > 0n ? "paid to the merchant" : "refunded",
      state: "done",
    };
  }
  const phases = [buy, check, courtPhase, payout];
  const at = phases.findIndex((p) => p.state === "current");
  return { phases, step: at >= 0 ? at + 1 : stage === "settled" ? 4 : null, done: stage === "settled" };
}

// ---------------------------------------------------------------------------------------------------------------
// The answer: what is true now and what happens next

export type Tone = "live" | "ok" | "warn" | "err" | "idle";

export interface NowView {
  tone: Tone;
  icon: "check" | "clock" | "court" | "alert" | "arrow";
  headline: string;
  /** What it means and what happens next, in a sentence or two. */
  lede: string;
  /** A second line for the fine print: the fee that is not returned, a refund to claim. */
  note?: string;
  /** While a dispute window runs: when it ends (chain seconds). */
  windowEnd?: number;
  links: TxLink[];
}

// One sentence for each delivery step, the same on the buy flow: it says what waits, not who runs it.
const DELIVERY_ARB = "Waiting for the delivery step on Arbitrum, which hands the case to the court. On this testnet it can take a while.";
const DELIVERY_ARC = "Waiting for the delivery step on Arc, which hands the answer to the escrow. On this testnet it can take a while.";

export function nowView(read: FollowRead, viewer: Viewer): NowView {
  const { status } = read;
  const p = status.payment;
  const d = status.dispute;
  const dt = latestDisputeTxs(read);
  const usdc = amountOf(status);
  const you = viewer === "buyer";
  /** How long ago something happened, by the chain's clock at the read. */
  const ago = (at: number | undefined) => (at !== undefined ? formatAgo(Number(status.now) - at) : undefined);
  const buyer = you ? "you" : "the buyer";
  const caseLinks: TxLink[] = d?.caseNumber !== undefined ? [{ label: `Case #${d.caseNumber} in Kleros Court`, href: courtCaseUrl(d.caseNumber) }] : [];
  const feeNote = dt?.fee !== undefined ? `The ${nativeUsdc(dt.fee)} dispute fee is not returned; that is a limit of this testnet demo.` : undefined;

  if (status.stage === "not-found" || !p) {
    return {
      tone: "err",
      icon: "alert",
      headline: "No payment with this ID",
      lede:
        "The escrow on Arc Testnet has no payment with this ID yet. If you just paid, it can take a few seconds to show up. " +
        "Check the ID, or open another payment.",
      links: [],
    };
  }
  const held = usdc(p.authorizedAmount - p.capturedAmount);
  const end = Number(p.disputeWindowEnd);
  const refund = status.failedDisputes.at(-1)?.refund;
  const refundNote =
    refund === "claimable"
      ? "The juror part of the dispute fee can be refunded to the buyer; the bridge part is not returned."
      : refund === "claimed"
        ? "The juror part of the dispute fee was refunded to the buyer; the bridge part is not returned."
        : undefined;

  switch (status.stage) {
    case "window-open":
      return {
        tone: "live",
        icon: "clock",
        headline: `${held} held in escrow`,
        lede: you
          ? `You can check the file and dispute until ${clockOf(end)}. If you do nothing, the merchant can collect the money once the window closes.`
          : `The buyer can dispute until ${clockOf(end)}. If nobody disputes, the merchant can collect the money once the window closes.`,
        windowEnd: end,
        links: [],
      };
    case "window-closed":
      return {
        tone: "idle",
        icon: "clock",
        headline: d?.step === "reopened" ? "The window closed again with no new dispute" : "The window closed with no dispute",
        lede:
          `It closed ${formatAgo(Number(status.now) - end)} ago and nobody has collected the ${held} yet. ` +
          "The merchant usually collects it; anyone can, with one call to the escrow on Arc. Until then it stays in escrow.",
        ...(refundNote && { note: refundNote }),
        links: [{ label: "The escrow on the Arc explorer", href: arcAddressUrl(X402.operator) }],
      };
    case "case-not-opened": {
      if (d?.step === "reopened") {
        return {
          tone: "warn",
          icon: "alert",
          headline: "The court could not open the case",
          lede: `The dispute window is open again: ${buyer} can dispute until ${clockOf(end)}. If nobody does, the merchant can collect the money once it closes.`,
          ...(refundNote && { note: refundNote }),
          windowEnd: end,
          links: arcLink(dt?.applied, "Window reopened on the Arc explorer"),
        };
      }
      const left = ago(dt?.sentBackAt);
      const back =
        d?.step === "failure-received"
          ? "The failure reached Arc. Applying it opens the dispute window again; the keeper does this, usually within minutes."
          : dt?.carriedBack
            ? DELIVERY_ARC
            : `The failure is on its way back to Arc over Axelar${left ? `: it left Arbitrum ${left} ago` : ""}. Then the dispute window opens again.`;
      return {
        tone: "warn",
        icon: "alert",
        headline: "The court could not open the case",
        lede: `Arbitrum did not open the case in time. ${back}`,
        links: [...arbLink(dt?.creationFailed, "Failure on Arbiscan"), ...axelarLink(dt?.creationFailed)],
      };
    }
    case "in-court":
      return inCourt();
    case "settled":
      return settled();
  }
  return { tone: "idle", icon: "check", headline: "Payment found", lede: "", links: [] };

  function inCourt(): NowView {
    const step = d?.step ?? "sent";
    if (step === "sent") {
      const left = ago(dt?.openedAt);
      return {
        tone: "live",
        icon: "arrow",
        // One headline for the whole way, as the home feed's row says it; the lede tells where the case is.
        headline: "The case is on its way to the court",
        lede: dt?.carried
          ? `It reached Arbitrum. ${DELIVERY_ARB}`
          : `Axelar is carrying the case from Arc to Arbitrum Sepolia, where Kleros Court is. ${left ? `It left Arc ${left} ago; this` : "This"} usually takes a few minutes.`,
        links: axelarLink(dt?.opened),
      };
    }
    if (step === "delivered") {
      return {
        tone: "live",
        icon: "arrow",
        headline: "The case is on Arbitrum",
        lede: "The court case opens next. The keeper opens it, usually within minutes.",
        links: arbLink(dt?.delivered, "Delivery on Arbiscan"),
      };
    }
    if (step === "case-open") {
      const words = courtWords(read.court);
      return {
        tone: "live",
        icon: "court",
        headline: words.headline,
        lede: `Court case #${d?.caseNumber}: ${words.lede} The ${held} stays in escrow until the ruling comes back to Arc.`,
        note: "On Kleros Court the buyer is called the payer.",
        links: caseLinks,
      };
    }
    const words = rulingWords(d?.ruling);
    if (step === "ruled") {
      const left = ago(dt?.sentBackAt);
      return {
        tone: "live",
        icon: "court",
        headline: `The court ruled: ${words.short}`,
        lede: dt?.carriedBack
          ? DELIVERY_ARC
          : `Axelar is carrying the ruling back to Arc${left ? `; it left Arbitrum ${left} ago` : ""}. This crossing waits until ` +
            "Arbitrum's blocks are final, so it takes much longer than the first one; Axelarscan shows its progress. " +
            "The money moves once it arrives and is applied.",
        links: [...caseLinks, ...axelarLink(dt?.rulingSent)],
      };
    }
    if (step === "ruling-received") {
      return {
        tone: "live",
        icon: "arrow",
        headline: `The ruling is on Arc: ${words.short}`,
        lede: "Applying it moves the money. The keeper does this, usually within minutes.",
        links: [...caseLinks, ...arcLink(dt?.arrived, "Arrival on the Arc explorer")],
      };
    }
    // settlement-deferred (or executed while the payment is not settled yet)
    return {
      tone: "warn",
      icon: "alert",
      headline: `The ruling is recorded: ${words.short}`,
      lede: "The escrow could not pay out yet. Anyone can retry the payout on Arc; until then the money stays in escrow.",
      links: [...caseLinks, ...arcLink(dt?.deferred, "Ruling on the Arc explorer")],
    };
  }

  function settled(): NowView {
    const pay = p!;
    const toMerchant = pay.status === "Captured";
    const legs = settledLegs(pay);
    const captured = usdc(legs.merchant);
    const back = usdc(legs.buyer);
    const yourWallet = you ? "your wallet" : "the buyer's wallet";
    // A split settlement (the merchant refunded part, or a capture of less than the whole): both legs, always.
    const split = legs.merchant > 0n && legs.buyer > 0n ? `${captured} went to the merchant and ${back} back to ${yourWallet}.` : undefined;
    switch (status.outcome) {
      case "released-early":
        return {
          tone: "ok",
          icon: "check",
          headline: you ? "You released the payment" : "The buyer released the payment",
          lede: `${captured} went to the merchant before the window closed.`,
          links: arcLink(read.txs.released, "Release on the Arc explorer"),
        };
      case "captured":
        return {
          tone: "ok",
          icon: "check",
          headline: "Paid to the merchant",
          lede: split ?? `Nobody disputed before the window closed, so ${captured} went to the merchant.`,
          ...(refundNote && { note: refundNote }),
          links: arcLink(read.txs.captured, "Payment on the Arc explorer"),
        };
      case "refunded":
        return {
          tone: "ok",
          icon: "check",
          headline: "Refunded by the merchant",
          lede: split ?? `The merchant gave the ${back} back to ${yourWallet} on Arc Testnet.`,
          ...(refundNote && { note: refundNote }),
          links: arcLink(read.txs.refunds.at(-1), "Refund on the Arc explorer"),
        };
      case "ruled": {
        const refused = (d?.ruling ?? pay.ruling) === 0n;
        const links = [...caseLinks, ...arcLink(dt?.applied, toMerchant ? "Payment on the Arc explorer" : "Refund on the Arc explorer")];
        // Axelarscan lists a call by its source transaction: one link per crossing.
        links.push(...axelarLink(dt?.opened).map((l) => ({ ...l, label: "Case on Axelarscan" })));
        links.push(...axelarLink(dt?.rulingSent).map((l) => ({ ...l, label: "Ruling on Axelarscan" })));
        return {
          tone: toMerchant ? "idle" : "ok",
          icon: "check",
          headline: refused
            ? "The court refused to arbitrate"
            : toMerchant
              ? "The court sided with the merchant"
              : you
                ? "The court sided with you"
                : "The court sided with the buyer",
          lede: split
            ? `${refused ? "On this escrow a refusal pays the merchant: " : ""}${split}`
            : toMerchant
              ? `${refused ? "On this escrow that pays the merchant: " : ""}${captured} went to the merchant.`
              : `${back} is back in ${yourWallet} on Arc Testnet.`,
          ...(feeNote && { note: feeNote }),
          links,
        };
      }
    }
    return {
      tone: "ok",
      icon: "check",
      headline: toMerchant ? "Paid to the merchant" : "Refunded to the buyer",
      lede: split ?? (toMerchant ? `${captured} went to the merchant.` : `${back} went back to ${buyer}.`),
      links: [],
    };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The dispute's path across the two chains (the in-court board): eight steps, two crossings over Axelar

export type NodeState = "done" | "current" | "waiting" | "failed" | "skipped";

export interface PathNode {
  key: "paid" | "opened" | "delivered" | "case" | "jurors" | "sent-back" | "arrives" | "money";
  chain: "arc" | "arbitrum";
  state: NodeState;
  title: string;
  detail: string;
  links: TxLink[];
}

export interface PathHop {
  key: "out" | "back";
  state: NodeState;
  /** "over Axelar". */
  label: string;
  detail: string;
  links: TxLink[];
}

export interface CasePath {
  nodes: PathNode[];
  hops: [PathHop, PathHop];
  /** Steps done of the eight. */
  done: number;
  /** Nothing more will happen on this path. */
  final: boolean;
  failure: boolean;
}

/** The latest dispute's path, or null for a payment never disputed (no court path to draw). */
export function casePath(read: FollowRead): CasePath | null {
  const { status } = read;
  const d = status.dispute;
  const p = status.payment;
  if (!d || !p) return null;
  const dt = latestDisputeTxs(read) ?? { disputeID: d.disputeID };
  const usdc = amountOf(status);
  const failure = isFailureStep(d.step);
  const r = rank(d.step);
  const at = (step: KlerosX402DisputeStep) => r >= rank(step);
  const settled = status.stage === "settled";
  const executed = d.step === "executed" || (settled && !failure);

  // Each node's state, from the reader's step alone; transactions only add links.
  const state = (done: boolean, current: boolean): NodeState => (done ? "done" : current ? "current" : "waiting");

  const paid: PathNode = {
    key: "paid",
    chain: "arc",
    state: "done",
    title: "Paid into escrow",
    detail: `${usdc(p.authorizedAmount)} held`,
    links: arcLink(read.txs.authorized),
  };
  const opened: PathNode = {
    key: "opened",
    chain: "arc",
    state: "done",
    title: "Dispute opened",
    detail: dt.fee !== undefined ? `${nativeUsdc(dt.fee)} fee paid` : "The buyer disputed",
    links: arcLink(dt.opened),
  };
  const carried = at("delivered") || !!dt.carried;
  const out: PathHop = {
    key: "out",
    state: state(carried, d.step === "sent"),
    label: "over Axelar",
    detail: carried ? "Carried to Arbitrum" : "Carrying the case",
    links: axelarLink(dt.opened),
  };
  const delivered: PathNode = {
    key: "delivered",
    chain: "arbitrum",
    state: state(at("delivered"), d.step === "sent" && carried),
    title: at("delivered") ? "Delivered on Arbitrum" : "Delivery on Arbitrum",
    detail: at("delivered") ? "The court's gateway has it" : carried ? "Waiting for the delivery step" : "After Axelar",
    links: arbLink(dt.delivered),
  };
  const caseNode: PathNode = failure
    ? {
        key: "case",
        chain: "arbitrum",
        state: "failed",
        title: "Case not opened",
        detail: "Not opened in time",
        links: arbLink(dt.creationFailed),
      }
    : {
        key: "case",
        chain: "arbitrum",
        state: state(at("case-open"), d.step === "delivered"),
        title: d.caseNumber !== undefined ? `Court case #${d.caseNumber}` : "Court case",
        detail: at("case-open") ? "Opened on Kleros Court" : d.step === "delivered" ? "The keeper opens it" : "Opens on Kleros Court",
        links: [
          ...(d.caseNumber !== undefined ? [{ label: "Kleros Court", href: courtCaseUrl(d.caseNumber) }] : []),
          ...arbLink(dt.caseOpened),
        ],
      };
  const jurors: PathNode = failure
    ? { key: "jurors", chain: "arbitrum", state: "skipped", title: "No vote", detail: "No case, so no jurors", links: [] }
    : {
        key: "jurors",
        chain: "arbitrum",
        state: state(at("ruled"), d.step === "case-open"),
        title: at("ruled") ? "Jurors ruled" : d.step === "case-open" ? courtWords(read.court).node.title : "Jurors decide",
        detail: at("ruled")
          ? capitalize(rulingWords(d.ruling).short)
          : d.step === "case-open"
            ? courtWords(read.court).node.detail
            : "On Kleros Court",
        links: [],
      };
  const sentBackDone = failure || at("ruled");
  const sentBack: PathNode = {
    key: "sent-back",
    chain: "arbitrum",
    state: state(sentBackDone, false),
    title: failure ? "Failure sent back" : "Ruling sent back",
    detail: sentBackDone ? "Left Arbitrum" : "From the court",
    links: arbLink(failure ? dt.creationFailed : dt.rulingSent),
  };
  const arrivedDone = failure ? r >= rank("failure-received") : at("ruling-received");
  const carriedBack = arrivedDone || !!dt.carriedBack;
  const leaving = d.step === "ruled" || d.step === "creation-failed";
  const back: PathHop = {
    key: "back",
    state: state(carriedBack, leaving),
    label: "over Axelar",
    detail: carriedBack ? "Carried to Arc" : leaving ? `Carrying the ${failure ? "failure" : "ruling"}` : "Back to Arc",
    links: axelarLink(failure ? dt.creationFailed : dt.rulingSent),
  };
  const arrives: PathNode = {
    key: "arrives",
    chain: "arc",
    state: state(arrivedDone, leaving && carriedBack),
    title: failure ? "Failure arrives" : "Ruling arrives",
    detail: arrivedDone ? "At the escrow" : leaving && carriedBack ? "Waiting for the delivery step" : "At the escrow",
    links: arcLink(dt.arrived),
  };
  const toMerchant = p.status === "Captured";
  const moneyDone = failure ? d.step === "reopened" : executed;
  // A reopened window that has since closed (or settled) is history: it no longer invites a dispute.
  const reopenedOver = d.step === "reopened" && status.stage !== "case-not-opened";
  const legs = settledLegs(p);
  const money: PathNode = failure
    ? {
        key: "money",
        chain: "arc",
        state: state(moneyDone, d.step === "failure-received"),
        title: reopenedOver ? "Window reopened" : moneyDone ? "Window open again" : "Window opens again",
        detail: reopenedOver
          ? "It closed again with no new dispute"
          : moneyDone
            ? "The buyer can dispute again"
            : d.step === "failure-received"
              ? "The keeper applies it"
              : "For a new dispute",
        links: arcLink(dt.applied),
      }
    : {
        key: "money",
        chain: "arc",
        state: state(moneyDone, d.step === "ruling-received" || d.step === "settlement-deferred"),
        title: moneyDone ? (toMerchant ? "Paid to the merchant" : "Refunded to the buyer") : "Money moves",
        detail: moneyDone
          ? legs.merchant > 0n && legs.buyer > 0n
            ? `${usdc(legs.merchant)} paid, ${usdc(legs.buyer)} back`
            : toMerchant
              ? `${usdc(legs.merchant)} paid`
              : `${usdc(legs.buyer)} back`
          : d.step === "settlement-deferred"
            ? "Payout pending"
            : d.step === "ruling-received"
              ? "The keeper applies it"
              : "To the buyer or the merchant",
        links: arcLink(dt.applied),
      };
  const nodes = [paid, opened, delivered, caseNode, jurors, sentBack, arrives, money];
  return {
    nodes,
    hops: [out, back],
    done: nodes.filter((n) => n.state === "done").length,
    final: failure ? d.step === "reopened" : executed,
    failure,
  };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------------------------------------------
// Polling

/** True once nothing more will happen to the payment. */
export const isFinal = (status: KlerosX402PaymentStatus) => status.stage === "settled";

/**
 * How often to read again: often while a step is due within minutes, slowly while jurors vote or the merchant may
 * take the money, never once final.
 */
export function pollMs(status: KlerosX402PaymentStatus): number | null {
  if (isFinal(status)) return null;
  // A payment the escrow does not know yet: the page reads again for a few minutes only (useFollow bounds it).
  if (status.stage === "not-found") return 10_000;
  if (status.stage === "window-closed") return 60_000;
  if (status.stage === "in-court" && status.dispute?.step === "case-open") return 60_000;
  return 20_000;
}
