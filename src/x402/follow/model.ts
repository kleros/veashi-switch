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

export interface FollowRead {
  status: KlerosX402PaymentStatus;
  txs: PaymentTxs;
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

const usdc = (units: bigint) => formatAmount(units, X402.usdcDecimals, "USDC");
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

export function phasesOf(status: KlerosX402PaymentStatus): { phases: Phase[]; step: number; done: boolean } {
  const { stage, dispute, payment } = status;
  const disputed = wasDisputed(status);
  const reopened = dispute?.step === "reopened";
  const step = dispute?.step;
  const buy: Phase = { key: "buy", label: "Buy", note: "paid", state: "done" };
  let check: Phase = { key: "check", label: "Check", note: "window open", state: "current" };
  let court: Phase = { key: "court", label: "Court", note: disputed ? "" : "not needed", state: disputed ? "upcoming" : "skipped" };
  let payout: Phase = { key: "payout", label: "Payout", note: "", state: "upcoming" };

  if (stage === "window-open") {
    check = { ...check, note: reopened ? "window open again" : "window open" };
    if (reopened) court = { ...court, note: "case not opened", state: "failed" };
  } else if (stage === "window-closed") {
    check = { ...check, note: reopened ? "no new dispute" : "no dispute", state: "done" };
    if (reopened) court = { ...court, note: "case not opened", state: "failed" };
    payout = { ...payout, note: "the merchant can take it", state: "current" };
  } else if (stage === "in-court") {
    check = { ...check, note: "disputed", state: "done" };
    const ruled = step !== undefined && rank(step) >= rank("ruled");
    court = { ...court, note: ruled ? "ruled" : step === "case-open" ? "jurors deciding" : "on its way", state: ruled ? "done" : "current" };
    if (ruled) payout = { ...payout, note: "on its way", state: "current" };
  } else if (stage === "case-not-opened") {
    check = { ...check, note: reopened ? "window open again" : "disputed", state: reopened ? "current" : "done" };
    court = { ...court, note: "case not opened", state: "failed" };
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
    if (outcome === "ruled") court = { ...court, note: "ruled", state: "done" };
    else if (disputed) court = { ...court, note: "case not opened", state: "failed" };
    const toMerchant = payment?.status === "Captured";
    payout = { ...payout, note: toMerchant ? "paid to the merchant" : "refunded", state: "done" };
  }
  const phases = [buy, check, court, payout];
  const at = phases.findIndex((p) => p.state === "current");
  return { phases, step: at >= 0 ? at + 1 : 4, done: stage === "settled" };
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

const DELIVERY_ARB = "Waiting for the delivery step on Arbitrum. A relayer runs it; on this testnet it can take a while.";
const DELIVERY_ARC = "Waiting for the delivery step on Arc. A relayer runs it; on this testnet it can take a while.";

export function nowView(read: FollowRead, viewer: Viewer): NowView {
  const { status } = read;
  const p = status.payment;
  const d = status.dispute;
  const dt = latestDisputeTxs(read);
  const you = viewer === "buyer";
  const buyer = you ? "you" : "the buyer";
  const caseLinks: TxLink[] = d?.caseNumber !== undefined ? [{ label: `Case #${d.caseNumber} in Kleros Court`, href: courtCaseUrl(d.caseNumber) }] : [];
  const feeNote = dt?.fee !== undefined ? `The ${nativeUsdc(dt.fee)} dispute fee is not returned; that is a limit of this testnet demo.` : undefined;

  if (status.stage === "not-found" || !p) {
    return {
      tone: "err",
      icon: "alert",
      headline: "No payment with this hash",
      lede: "The escrow on Arc Testnet has no payment with this hash. Check the hash, or open another payment.",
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
          ? `You can check the file and dispute until ${clockOf(end)}. If you do nothing, the merchant is paid when the window closes.`
          : `The buyer can dispute until ${clockOf(end)}. If nobody disputes, the merchant is paid when the window closes.`,
        windowEnd: end,
        links: [],
      };
    case "window-closed":
      return {
        tone: "idle",
        icon: "check",
        headline: d?.step === "reopened" ? "The window closed again with no new dispute" : "The window closed with no dispute",
        lede: `The merchant can take the ${held} now. Anyone can trigger that on Arc; until then the money stays in escrow.`,
        ...(refundNote && { note: refundNote }),
        links: [],
      };
    case "case-not-opened": {
      if (d?.step === "reopened") {
        return {
          tone: "warn",
          icon: "alert",
          headline: "The court could not open the case",
          lede: `The dispute window is open again: ${buyer} can dispute until ${clockOf(end)}. If nobody does, the merchant is paid when it closes.`,
          ...(refundNote && { note: refundNote }),
          windowEnd: end,
          links: arcLink(dt?.applied, "Window reopened on the Arc explorer"),
        };
      }
      const back =
        d?.step === "failure-received"
          ? "The failure reached Arc. Applying it opens the dispute window again; the keeper does this, usually within minutes."
          : dt?.carriedBack
            ? DELIVERY_ARC
            : "The failure is on its way back to Arc over Axelar. Then the dispute window opens again.";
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
      return {
        tone: "live",
        icon: "arrow",
        headline: dt?.carried ? "The case reached Arbitrum" : "The case is on its way to the court",
        lede: dt?.carried
          ? DELIVERY_ARB
          : "Axelar is carrying the case from Arc to Arbitrum Sepolia, where Kleros Court is. This usually takes a few minutes.",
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
      return {
        tone: "live",
        icon: "court",
        headline: "In court: the jurors are deciding",
        lede: `Court case #${d?.caseNumber} is open on Kleros Court. The ${held} stays in escrow until the ruling comes back to Arc.`,
        links: caseLinks,
      };
    }
    const words = rulingWords(d?.ruling);
    if (step === "ruled") {
      return {
        tone: "live",
        icon: "court",
        headline: `The court ruled: ${words.short}`,
        lede: dt?.carriedBack
          ? DELIVERY_ARC
          : "Axelar is carrying the ruling back to Arc. The money moves once it arrives and is applied.",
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
    const captured = usdc(pay.capturedAmount);
    const back = usdc(pay.authorizedAmount - pay.capturedAmount);
    const yourWallet = you ? "your wallet" : "the buyer's wallet";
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
          lede: `Nobody disputed before the window closed, so ${captured} went to the merchant.`,
          ...(refundNote && { note: refundNote }),
          links: arcLink(read.txs.captured, "Payment on the Arc explorer"),
        };
      case "refunded":
        return {
          tone: "ok",
          icon: "check",
          headline: "Refunded by the merchant",
          lede: `The merchant gave the ${back} back to ${yourWallet} on Arc Testnet.`,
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
          lede: toMerchant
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
      lede: toMerchant ? `${captured} went to the merchant.` : `${back} went back to ${buyer}.`,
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
    title: `Dispute ${d.disputeID} opened`,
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
        title: at("ruled") ? "Jurors ruled" : "Jurors decide",
        detail: at("ruled") ? capitalize(rulingWords(d.ruling).short) : d.step === "case-open" ? "Voting now" : "On Kleros Court",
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
  const money: PathNode = failure
    ? {
        key: "money",
        chain: "arc",
        state: state(moneyDone, d.step === "failure-received"),
        title: moneyDone ? "Window open again" : "Window opens again",
        detail: moneyDone ? "The buyer can dispute again" : d.step === "failure-received" ? "The keeper applies it" : "For a new dispute",
        links: arcLink(dt.applied),
      }
    : {
        key: "money",
        chain: "arc",
        state: state(moneyDone, d.step === "ruling-received" || d.step === "settlement-deferred"),
        title: moneyDone ? (toMerchant ? "Paid to the merchant" : "Refunded to the buyer") : "Money moves",
        detail: moneyDone
          ? toMerchant
            ? `${usdc(p.capturedAmount)} paid`
            : `${usdc(p.authorizedAmount - p.capturedAmount)} back`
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
export const isFinal = (status: KlerosX402PaymentStatus) => status.stage === "settled" || status.stage === "not-found";

/**
 * How often to read again: often while a step is due within minutes, slowly while jurors vote or the merchant may
 * take the money, never once final.
 */
export function pollMs(status: KlerosX402PaymentStatus): number | null {
  if (isFinal(status)) return null;
  if (status.stage === "window-closed") return 60_000;
  if (status.stage === "in-court" && status.dispute?.step === "case-open") return 60_000;
  return 20_000;
}
