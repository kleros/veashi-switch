// The case on the payment page, drawn as the Veashi switch's circuit (src/components/Circuit.tsx): the dispute leaves
// Arc along the top, one strand per bridge, to the court on Arbitrum Sepolia; the ruling comes back along the bottom;
// the escrow sits where the switch draws its bulb. Pure, so every state is unit-tested (caseCircuit.test.ts).
//
// The SDK reader's step decides how far the case is; the bridges read with the links (read.ts) only say which bridge
// delivered. A leg the step says is done met its threshold, even while the logs read so far show fewer deliveries.
import type { KlerosX402DisputeStep } from "kleros-x402-sdk";
import type { CircuitModel, LegModel, NodeKey, NodeState, StrandState } from "../../components/circuitModel";
import type { LegName } from "../../components/circuitGeometry";
import { bridgeKind, bridgeName, bridgesOf, messageLink, type BridgeFacts, type BridgeKind } from "./bridges";
import {
  amountOf,
  arbTxUrl,
  arcTxUrl,
  clockOf,
  courtCaseUrl,
  isFailureStep,
  latestDisputeTxs,
  rulingWords,
  settledLegs,
  type CourtRead,
  type FollowRead,
  type TxRef,
} from "./model";

export const CHAINS = { foreign: "Arc Testnet", home: "Arbitrum Sepolia" } as const;

/** A bridge on one leg: not sent yet, sent and not delivered, or delivered on the other chain. */
export type StrandWord = "not sent" | "waiting" | "delivered";

export interface CaseStrand {
  id: number;
  name: string;
  kind: BridgeKind;
  word: StrandWord;
  /** Its message on the bridge's explorer, once the leg was sent. */
  link?: { href: string; site: string };
}

export interface CaseLeg {
  sent: boolean;
  /** Enough bridges delivered: the reader's step moved past the leg, or the logs show the threshold. */
  met: boolean;
  /** Bridges that delivered, as the logs read so far show. */
  delivered: number;
  threshold: number;
  /** Empty while the bridges are not read yet. */
  strands: CaseStrand[];
}

export type EscrowState = "held" | "disputed" | "paid" | "refunded" | "split";

export interface EscrowView {
  state: EscrowState;
  /** The amount the state is about: what the escrow holds, or what went out once settled. */
  amount: string;
  /** One or a few words: "Disputed", "Refunded to the buyer". */
  label: string;
}

export interface NodeSkin {
  link?: { label: string; href: string };
  note?: string;
}

export interface CaseCircuitView {
  /** The panel's headline. */
  headline: string;
  final: boolean;
  failure: boolean;
  escrow: EscrowView;
  dispute: CaseLeg;
  ruling: CaseLeg;
  /** What <Circuit> draws: nodes, strands, junctions. */
  model: CircuitModel;
  lanes: [string, string];
  nodes: Partial<Record<NodeKey, NodeSkin>>;
  /** Each strand's link and words, by leg and oracle ID. */
  strands: Record<LegName, Record<number, { href?: string; title: string }>>;
  /** The circuit's name and its description in words (the escrow, each node, each bridge's state). */
  label: string;
  desc: string;
}

const SUCCESS: KlerosX402DisputeStep[] = ["sent", "delivered", "case-open", "ruled", "ruling-received", "settlement-deferred", "executed"];

const STRAND: Record<StrandWord, StrandState> = { "not sent": "ready", waiting: "pending", delivered: "attested" };

/** A placeholder strand while the bridges are not read: drawn off, so it claims no bridge and no count. */
const UNREAD = -1;

function leg(
  facts: BridgeFacts | undefined,
  which: "out" | "back",
  sent: boolean,
  stepDone: boolean,
  carried: boolean,
  src: TxRef | undefined,
  from: "arc" | "arbitrum",
): CaseLeg {
  const oracles = facts?.oracles ?? [];
  const strands = oracles.map((o): CaseStrand => {
    const kind = bridgeKind(o.provider);
    const word: StrandWord = !sent ? "not sent" : facts?.[which][o.id] ? "delivered" : "waiting";
    return {
      id: o.id,
      name: bridgeName(o.provider, o.id),
      kind,
      word,
      ...(sent && src && { link: messageLink(kind, src.hash, from) }),
    };
  });
  const threshold = facts?.threshold ?? 1;
  const delivered = strands.filter((s) => s.word === "delivered").length;
  const met = stepDone || (sent && (carried || (strands.length > 0 && delivered >= threshold)));
  return { sent, met, delivered, threshold, strands };
}

function legModel(L: CaseLeg, caption: string): LegModel {
  const oracles: Record<number, StrandState> = {};
  for (const s of L.strands) oracles[s.id] = STRAND[s.word];
  const status: LegModel["status"] = !L.sent ? "ready" : L.met ? "done" : "live";
  // The junction shows a tick once met: a leg the step moved past counts at least its threshold.
  const attested = L.met ? Math.max(L.delivered, L.threshold) : L.delivered;
  return { status, oracles, attested, caption };
}

function caption(L: CaseLeg, read: FollowRead, opened: boolean): string {
  if (L.strands.length === 0) return read.linksError ? "Bridges not read" : opened ? "Bridges unknown" : "Reading bridges…";
  const n = L.strands.length;
  // Met, the junction shows a tick over "of k": the caption then counts the deliveries (at least k, the logs may lag).
  return L.met ? `${Math.max(L.delivered, L.threshold)} of ${n} delivered` : `${L.threshold} of ${n} must agree`;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The jurors' node while the case is open, from the court's period. */
function jurorsNow(court: CourtRead | undefined): { title: string; sub: string; note: string } {
  const until = court?.periodEnd !== undefined ? `until ${clockOf(court.periodEnd)}` : "";
  const voted = court?.ruling !== undefined && !court.tied ? capitalize(rulingWords(court.ruling).short) : "Tied vote";
  switch (court?.period) {
    case 0:
      return { title: "Jurors drawn", sub: "Evidence", note: until };
    case 1:
    case 2:
      return { title: "Jurors voting", sub: "Kleros Court", note: until };
    case 3:
      return { title: "Appeal window", sub: voted, note: until };
    case 4:
      return { title: "Ruling final", sub: voted, note: "" };
  }
  return { title: "Jurors decide", sub: "Kleros Court", note: "case open" };
}

function escrowOf(read: FollowRead): EscrowView {
  const { status } = read;
  const p = status.payment!;
  const usdc = amountOf(status);
  if (status.stage === "settled") {
    const legs = settledLegs(p);
    if (legs.merchant > 0n && legs.buyer > 0n) {
      return { state: "split", amount: usdc(p.authorizedAmount), label: `${usdc(legs.merchant)} paid, ${usdc(legs.buyer)} back` };
    }
    if (legs.merchant > 0n) return { state: "paid", amount: usdc(legs.merchant), label: "Paid to the merchant" };
    return { state: "refunded", amount: usdc(legs.buyer), label: "Refunded to the buyer" };
  }
  const held = usdc(p.authorizedAmount - p.capturedAmount);
  const step = status.dispute?.step;
  if (step === "reopened") return { state: "held", amount: held, label: "In escrow" };
  if (step === "settlement-deferred") return { state: "disputed", amount: held, label: "Ruled · payout pending" };
  return { state: "disputed", amount: held, label: "Disputed" };
}

/** The latest dispute as a circuit, or null for a payment never disputed. */
export function caseCircuit(read: FollowRead): CaseCircuitView | null {
  const { status } = read;
  const d = status.dispute;
  const p = status.payment;
  if (!d || !p) return null;
  const dt = latestDisputeTxs(read) ?? { disputeID: d.disputeID };
  const facts = bridgesOf(dt);
  const known = facts && facts.oracles.length > 0 ? facts : undefined;
  const failure = isFailureStep(d.step);
  const r = SUCCESS.indexOf(d.step);
  const at = (step: KlerosX402DisputeStep) => !failure && r >= SUCCESS.indexOf(step);
  const settled = status.stage === "settled";
  const executed = !failure && (d.step === "executed" || settled);

  // The failure path starts once the case was delivered: its first leg is done, its return leg carries the failure.
  const backSent = failure || at("ruled");
  const backSrc = failure ? dt.creationFailed : dt.rulingSent;
  const dispute = leg(known, "out", true, failure || at("delivered"), !!dt.carried, dt.opened, "arc");
  const ruling = leg(known, "back", backSent, failure ? d.step !== "creation-failed" : at("ruling-received"), !!dt.carriedBack, backSrc, "arbitrum");

  const legs = settledLegs(p);
  const split = legs.merchant > 0n && legs.buyer > 0n;
  const toMerchant = legs.merchant > 0n;
  const jurors = d.step === "case-open" ? jurorsNow(read.court) : undefined;

  const nodes: Record<NodeKey, NodeState> = {
    foreignOut: "done",
    homeIn: failure ? "fail" : at("case-open") ? "done" : d.step === "delivered" || dispute.met ? "active" : "idle",
    court: failure ? "idle" : at("ruled") ? "done" : d.step === "case-open" ? "active" : "idle",
    homeOut: backSent ? "done" : "idle",
    foreignIn: failure
      ? d.step === "reopened"
        ? "done"
        : d.step === "failure-received" || ruling.met
          ? "active"
          : "idle"
      : executed
        ? "done"
        : d.step === "ruling-received" || d.step === "settlement-deferred" || (backSent && ruling.met)
          ? "active"
          : "idle",
  };

  const titles: Record<NodeKey, string> = {
    foreignOut: "Dispute opened",
    homeIn: failure ? "Case not opened" : d.caseNumber !== undefined ? `Court case #${d.caseNumber}` : "Court case",
    court: failure ? "No vote" : at("ruled") ? "Jurors ruled" : jurors ? jurors.title : "Jurors decide",
    homeOut: failure ? "Failure sent" : "Ruling sent",
    foreignIn: failure
      ? d.step === "reopened"
        ? "Window reopened"
        : "Window reopens"
      : executed
        ? split
          ? "Money split"
          : toMerchant
            ? "Merchant paid"
            : "Buyer refunded"
        : "Money moves",
  };

  const sub: Record<NodeKey, string> = {
    foreignOut: CHAINS.foreign,
    homeIn: CHAINS.home,
    court: failure ? "No case" : at("ruled") ? capitalize(rulingWords(d.ruling).short) : jurors ? jurors.sub : "Kleros Court",
    homeOut: CHAINS.home,
    foreignIn: CHAINS.foreign,
  };

  const link = (label: string, href: string) => ({ link: { label, href } });
  const skin: Partial<Record<NodeKey, NodeSkin>> = {};
  skin.foreignOut = dt.opened ? link("Arc explorer", arcTxUrl(dt.opened.hash)) : { note: "" };
  if (d.caseNumber !== undefined) skin.homeIn = link("Kleros Court", courtCaseUrl(d.caseNumber));
  else if (failure) skin.homeIn = dt.creationFailed ? link("Arbiscan", arbTxUrl(dt.creationFailed.hash)) : { note: "not in time" };
  else if (nodes.homeIn === "active") skin.homeIn = { note: d.step === "delivered" ? "opening" : "delivering" };
  if (jurors) skin.court = { note: jurors.note };
  else if (nodes.court === "done") skin.court = { note: "" };
  else if (failure) skin.court = { note: "" };
  if (backSrc) skin.homeOut = link("Arbiscan", arbTxUrl(backSrc.hash));
  else if (backSent) skin.homeOut = { note: "" };
  if (nodes.foreignIn === "done") skin.foreignIn = dt.applied ? link("Arc explorer", arcTxUrl(dt.applied.hash)) : { note: "" };
  else if (nodes.foreignIn === "active") {
    skin.foreignIn = {
      note:
        d.step === "settlement-deferred"
          ? "payout pending"
          : d.step === "ruling-received" || d.step === "failure-received"
            ? "applying"
            : "delivering",
    };
  }

  const opened = !!dt.opened;
  const disputeCaption = caption(dispute, read, opened);
  const rulingCaption = caption(ruling, read, opened);
  // Until the bridges are read: one neutral strand, drawn off; the caption says why.
  const placeholder = [{ id: UNREAD, name: "Bridges" }];
  const oracles = known ? dispute.strands.map((s) => ({ id: s.id, name: s.name })) : placeholder;

  const model: CircuitModel = {
    oracles,
    selected: known ? oracles.map((o) => o.id) : [],
    threshold: dispute.threshold,
    dispute: legModel(dispute, disputeCaption),
    ruling: legModel(ruling, rulingCaption),
    nodes,
    titles,
    sub,
    tx: {},
    bulb: "off",
    bulbLabel: ["", ""],
  };

  const strandSkin = (L: CaseLeg, legName: string) =>
    Object.fromEntries(
      L.strands.map((s) => [
        s.id,
        {
          ...(s.link && { href: s.link.href }),
          title: `${s.name} on the ${legName}: ${s.word}${s.link ? `. Open its message on ${s.link.site}` : ""}`,
        },
      ]),
    );

  const escrow = escrowOf(read);
  const back = failure ? "Failure" : "Ruling";
  const words = (L: CaseLeg) =>
    L.strands.length === 0 ? "bridges not read yet" : L.strands.map((s) => `${s.name} ${s.word}`).join(", ") + (L.met ? ", enough delivered" : "");
  const final = failure ? d.step === "reopened" : executed;
  return {
    headline: final ? "What happened" : "Where the case is",
    final,
    failure,
    escrow,
    dispute,
    ruling,
    model,
    lanes: [`Dispute · ${CHAINS.foreign} → ${CHAINS.home}`, `${back} · ${CHAINS.foreign} ← ${CHAINS.home}`],
    nodes: skin,
    strands: { dispute: strandSkin(dispute, "dispute leg"), ruling: strandSkin(ruling, `${back.toLowerCase()} leg`) },
    label: `The case: the dispute to Kleros Court on ${CHAINS.home}, and the ${back.toLowerCase()} back to ${CHAINS.foreign}`,
    desc:
      `Escrow: ${escrow.amount}, ${escrow.label.toLowerCase()}. In order: ${titles.foreignOut}; over the bridges ` +
      `(${words(dispute)}; ${dispute.threshold} must agree); ${titles.homeIn}; ${titles.court}; ${titles.homeOut}; ` +
      `back over the bridges (${words(ruling)}); ${titles.foreignIn}.`,
  };
}
