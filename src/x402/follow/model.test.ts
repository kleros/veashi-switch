import { describe, expect, it } from "vitest";
import { FIXTURES, MERCHANT, PAYER, type FixtureName } from "./fixtures";
import {
  axelarUrl,
  casePath,
  feeFact,
  chainNow,
  formatLeft,
  isFinal,
  nowView,
  phasesOf,
  pollMs,
  rulingWords,
  viewerOf,
  type NodeState,
  type PhaseState,
} from "./model";

const ALL = Object.keys(FIXTURES) as FixtureName[];

/** The eight steps' states in path order, and the two crossings': one letter each, d c w f s. */
function pathStates(name: FixtureName): string {
  const path = casePath(FIXTURES[name])!;
  const letter = (s: NodeState) => s[0];
  const [paid, opened, delivered, kase, jurors, sentBack, arrives, money] = path.nodes.map((n) => letter(n.state));
  const [out, back] = path.hops.map((h) => letter(h.state));
  return `${paid}${opened} ${out} ${delivered}${kase}${jurors}${sentBack} ${back} ${arrives}${money}`;
}

const phaseStates = (name: FixtureName) =>
  phasesOf(FIXTURES[name].status, FIXTURES[name].court)
    .phases.map((p) => `${p.state[0]}:${p.note}`)
    .join(" | ");

describe("phasesOf: Buy, Check, Court, Payout", () => {
  it.each<[FixtureName, string, number | null]>([
    ["window-open", "d:paid | c:window open | u:only if disputed | u:", 2],
    ["window-closed", "d:paid | d:no dispute | s:not needed | c:the merchant can collect it", 4],
    ["released", "d:paid | d:released | s:not needed | d:paid to the merchant", 4],
    ["captured", "d:paid | d:no dispute | s:not needed | d:paid to the merchant", 4],
    ["merchant-refunded", "d:paid | d:merchant refunded | s:not needed | d:refunded", 4],
    ["sent", "d:paid | d:disputed | c:on its way | u:", 3],
    ["delivered", "d:paid | d:disputed | c:on its way | u:", 3],
    ["case-open", "d:paid | d:disputed | c:case open | u:", 3],
    ["case-evidence", "d:paid | d:disputed | c:jurors drawn | u:", 3],
    ["case-voting", "d:paid | d:disputed | c:jurors voting | u:", 3],
    ["case-appeal", "d:paid | d:disputed | c:appeal window | u:", 3],
    ["case-execution", "d:paid | d:disputed | c:ruling final | u:", 3],
    ["ruled", "d:paid | d:disputed | d:ruled | c:ruling on its way", 4],
    ["ruling-received", "d:paid | d:disputed | d:ruled | c:ruling on its way", 4],
    ["settlement-deferred", "d:paid | d:disputed | d:ruled | c:payout pending, retry needed", 4],
    ["ruled-for-buyer", "d:paid | d:disputed | d:ruled | d:refunded", 4],
    ["ruled-for-merchant", "d:paid | d:disputed | d:ruled | d:paid to the merchant", 4],
    ["ruled-refused", "d:paid | d:disputed | d:refused to rule | d:paid to the merchant", 4],
    ["creation-failed", "d:paid | d:disputed | f:case not opened | u:", null],
    ["failure-received", "d:paid | d:disputed | f:case not opened | u:", null],
    ["reopened", "d:paid | c:window open again | f:case not opened | u:", 2],
    ["reopened-closed", "d:paid | d:no new dispute | f:case not opened | c:the merchant can collect it", 4],
  ])("%s", (name, phases, step) => {
    expect(phaseStates(name)).toBe(phases);
    expect(phasesOf(FIXTURES[name].status).step).toBe(step);
  });

  it("is done only once settled", () => {
    for (const name of ALL) {
      expect(phasesOf(FIXTURES[name].status).done, name).toBe(FIXTURES[name].status.stage === "settled");
    }
  });

  it("never ticks Court for a payment that was never disputed, and rules it out only once no dispute can come", () => {
    expect(phasesOf(FIXTURES["window-open"].status).phases[2].state).toBe("upcoming");
    for (const name of ["window-closed", "released", "captured", "merchant-refunded"] as const) {
      const court = phasesOf(FIXTURES[name].status).phases[2];
      expect(court.state satisfies PhaseState, name).toBe("skipped");
    }
  });
});

describe("casePath: the dispute's eight steps and two crossings", () => {
  it("is null for a payment never disputed, and for one not found", () => {
    for (const name of ["not-found", "window-open", "window-closed", "released", "captured", "merchant-refunded"] as const) {
      expect(casePath(FIXTURES[name]), name).toBeNull();
    }
  });

  it.each<[FixtureName, string]>([
    // paid opened | out | delivered case jurors sent-back | back | arrives money
    ["sent", "dd c wwww w ww"],
    ["sent-carried", "dd d cwww w ww"],
    ["delivered", "dd d dcww w ww"],
    ["case-open", "dd d ddcw w ww"],
    ["case-appeal", "dd d ddcw w ww"],
    ["ruled", "dd d dddd c ww"],
    ["ruled-carried", "dd d dddd d cw"],
    ["ruling-received", "dd d dddd d dc"],
    ["settlement-deferred", "dd d dddd d dc"],
    ["ruled-for-buyer", "dd d dddd d dd"],
    ["ruled-for-merchant", "dd d dddd d dd"],
    ["creation-failed", "dd d dfsd c ww"],
    ["creation-failed-carried", "dd d dfsd d cw"],
    ["failure-received", "dd d dfsd d dc"],
    ["reopened", "dd d dfsd d dd"],
    ["reopened-closed", "dd d dfsd d dd"],
  ])("%s", (name, states) => {
    expect(pathStates(name)).toBe(states);
  });

  it("names the court case and links it once open", () => {
    const path = casePath(FIXTURES["case-open"])!;
    const kase = path.nodes.find((n) => n.key === "case")!;
    expect(kase.title).toBe("Court case #221");
    expect(kase.links.map((l) => l.href)).toContain("https://v2-testnet.kleros.builders/#/cases/221/overview");
  });

  it("links each crossing on Axelarscan by the transaction that sent it", () => {
    const read = FIXTURES["ruled-for-buyer"];
    const path = casePath(read)!;
    const d = read.txs.disputes[0];
    expect(path.hops[0].links).toEqual([{ label: "Axelarscan", href: axelarUrl(d.opened!.hash) }]);
    expect(path.hops[1].links).toEqual([{ label: "Axelarscan", href: axelarUrl(d.rulingSent!.hash) }]);
    const failed = FIXTURES["creation-failed"];
    expect(casePath(failed)!.hops[1].links[0].href).toBe(axelarUrl(failed.txs.disputes[0].creationFailed!.hash));
  });

  it("says the step waits on the delivery once Axelar carried the message", () => {
    expect(casePath(FIXTURES["sent-carried"])!.nodes[2].detail).toBe("Waiting for the delivery step");
    expect(casePath(FIXTURES["ruled-carried"])!.nodes[6].detail).toBe("Waiting for the delivery step");
    expect(casePath(FIXTURES.sent)!.nodes[2].detail).toBe("After Axelar");
  });

  it("shows who got the money once the ruling is applied", () => {
    expect(casePath(FIXTURES["ruled-for-buyer"])!.nodes[7].title).toBe("Refunded to the buyer");
    expect(casePath(FIXTURES["ruled-for-merchant"])!.nodes[7].title).toBe("Paid to the merchant");
    expect(casePath(FIXTURES["ruled-refused"])!.nodes[7].title).toBe("Paid to the merchant");
    expect(casePath(FIXTURES.reopened)!.nodes[7].title).toBe("Window open again");
    // once that window closed again, it is history, not an invitation
    expect(casePath(FIXTURES["reopened-closed"])!.nodes[7]).toMatchObject({ title: "Window reopened", detail: "It closed again with no new dispute" });
  });

  it("titles the dispute without its Arc number, beside the court case's", () => {
    expect(casePath(FIXTURES["case-open"])!.nodes[1].title).toBe("Dispute opened");
  });

  it("says where the jurors are, by the court's period", () => {
    const jurors = (name: FixtureName) => casePath(FIXTURES[name])!.nodes[4];
    expect(jurors("case-open")).toMatchObject({ title: "Jurors decide", detail: "Case open" });
    expect(jurors("case-evidence").detail).toBe("Evidence period");
    expect(jurors("case-voting").detail).toBe("Voting now");
    expect(jurors("case-appeal").title).toBe("Jurors voted");
    expect(jurors("case-appeal").detail).toMatch(/^Refund the buyer, appeal until \d\d:\d\d$/);
    expect(jurors("case-execution")).toMatchObject({ title: "Jurors ruled", detail: "Refund the buyer" });
  });

  it("is final only once applied", () => {
    const finals = ALL.filter((n) => casePath(FIXTURES[n])?.final);
    expect(finals.sort()).toEqual(["reopened", "reopened-closed", "ruled-for-buyer", "ruled-for-merchant", "ruled-refused"]);
  });

  it("keeps every step without a transaction unlinked, not broken", () => {
    const path = casePath({ ...FIXTURES["case-open"], txs: { refunds: [], disputes: [] } })!;
    expect(path.nodes.find((n) => n.key === "opened")!.links).toEqual([]);
    expect(path.nodes.find((n) => n.key === "case")!.links.map((l) => l.label)).toEqual(["Kleros Court"]);
    expect(path.hops[0].links).toEqual([]);
  });
});

describe("nowView: the answer first", () => {
  it.each<[FixtureName, string]>([
    ["not-found", "No payment with this ID"],
    ["window-open", "0.01 USDC held in escrow"],
    ["window-closed", "The window closed with no dispute"],
    ["released", "The buyer released the payment"],
    ["captured", "Paid to the merchant"],
    ["merchant-refunded", "Refunded by the merchant"],
    ["sent", "The case is on its way to the court"],
    ["sent-carried", "The case is on its way to the court"],
    ["delivered", "The case is on Arbitrum"],
    ["case-open", "In court: the case is open"],
    ["case-evidence", "In court: jurors are drawn"],
    ["case-voting", "In court: the jurors are voting"],
    ["case-appeal", "The jurors voted: refund the buyer"],
    ["case-execution", "The ruling is final: refund the buyer"],
    ["ruled", "The court ruled: refund the buyer"],
    ["ruled-carried", "The court ruled: refund the buyer"],
    ["ruling-received", "The ruling is on Arc: pay the merchant"],
    ["settlement-deferred", "The ruling is recorded: refund the buyer"],
    ["ruled-for-buyer", "The court sided with the buyer"],
    ["ruled-for-merchant", "The court sided with the merchant"],
    ["ruled-refused", "The court refused to arbitrate"],
    ["creation-failed", "The court could not open the case"],
    ["failure-received", "The court could not open the case"],
    ["reopened", "The court could not open the case"],
    ["reopened-closed", "The window closed again with no new dispute"],
  ])("%s", (name, headline) => {
    expect(nowView(FIXTURES[name], "visitor").headline).toBe(headline);
  });

  it("speaks to the buyer as you", () => {
    expect(nowView(FIXTURES["ruled-for-buyer"], "buyer").headline).toBe("The court sided with you");
    expect(nowView(FIXTURES["ruled-for-buyer"], "buyer").lede).toBe("0.01 USDC is back in your wallet.");
    expect(nowView(FIXTURES.released, "buyer").headline).toBe("You released the payment");
    expect(nowView(FIXTURES["window-open"], "buyer").lede).toMatch(/^You can dispute until /);
  });

  it("says plainly when a step waits on the delivery, on the right chain", () => {
    expect(nowView(FIXTURES["sent-carried"], "visitor").lede).toBe("It reached Arbitrum; waiting for the delivery step.");
    expect(nowView(FIXTURES["ruled-carried"], "visitor").lede).toBe("It reached Arc; waiting for the delivery step.");
    expect(nowView(FIXTURES["creation-failed-carried"], "visitor").lede).toBe("Waiting for the delivery step on Arc, then the window reopens.");
    expect(nowView(FIXTURES.sent, "visitor").lede).not.toContain("delivery step");
    expect(nowView(FIXTURES.ruled, "visitor").lede).not.toContain("delivery step");
  });

  it("never says the jurors are voting unless the court says so, and gives the appeal deadline", () => {
    expect(nowView(FIXTURES["case-open"], "visitor").lede).not.toMatch(/voting|deciding/);
    expect(nowView(FIXTURES["case-appeal"], "visitor").lede).toMatch(/^Either side can appeal until \d\d:\d\d\.$/);
    expect(nowView(FIXTURES["case-voting"], "visitor").lede).toMatch(/^Voting ends by \d\d:\d\d at the latest\.$/);
    expect(nowView(FIXTURES["case-evidence"], "visitor").lede).toMatch(/^The jurors read the files until \d\d:\d\d at the latest\.$/);
  });

  it("says the merchant can collect once the window closes, not that it is paid then", () => {
    for (const viewer of ["buyer", "visitor"] as const) {
      expect(nowView(FIXTURES["window-open"], viewer).lede).toMatch(/ until \d\d:\d\d; then the merchant can collect it\.$/);
    }
    expect(nowView(FIXTURES.reopened, "visitor").lede).toMatch(/^The buyer can dispute again until \d\d:\d\d; then the merchant can collect it\.$/);
  });

  it("says how long a closed window has waited for the merchant, with a waiting mark", () => {
    const v = nowView(FIXTURES["window-closed"], "visitor");
    expect(v.icon).toBe("clock");
    expect(v.lede).toBe("Closed 43 min ago; nobody has collected the 0.01 USDC yet.");
    expect(v.links[0].href).toMatch(/\/address\/0x9b724cb029F098a62f64F0163c35D708F0fb2aC4$/);
  });

  it("says how long each crossing has taken", () => {
    expect(nowView(FIXTURES.sent, "visitor").lede).toMatch(/It left Arc 4 min ago/);
    expect(nowView(FIXTURES.ruled, "visitor").lede).toMatch(/it left Arbitrum 28 min ago/);
  });

  it("shows both legs of a split settlement", () => {
    const split = { ...FIXTURES.captured, status: { ...FIXTURES.captured.status, payment: { ...FIXTURES.captured.status.payment!, capturedAmount: 6_000n } } };
    expect(nowView(split, "visitor").lede).toBe("0.006 USDC went to the merchant and 0.004 USDC back to the buyer's wallet.");
    expect(phasesOf(split.status).phases[3].note).toBe("split");
  });

  it("formats only USDC payments as USDC", () => {
    const other = "0x1111111111111111111111111111111111111111" as const;
    const base = FIXTURES["window-open"];
    const read = { ...base, status: { ...base.status, payment: { ...base.status.payment!, paymentInfo: { ...base.status.payment!.paymentInfo, token: other } } } };
    expect(nowView(read, "visitor").headline).toBe("10000 units of token 0x1111…1111 held in escrow");
  });

  it("names the dispute fee that is not returned, from the chain, in the facts list", () => {
    expect(feeFact(FIXTURES["ruled-for-buyer"])?.text).toBe("2.545 USDC, not returned");
  });

  it("runs a countdown while a dispute window is open", () => {
    expect(nowView(FIXTURES["window-open"], "visitor").windowEnd).toBe(1_796_069_875);
    expect(nowView(FIXTURES.reopened, "visitor").windowEnd).toBe(1_796_069_875);
    expect(nowView(FIXTURES["case-open"], "visitor").windowEnd).toBeUndefined();
  });

  it("tells a claimable juror fee refund from a claimed one, in the facts list", () => {
    expect(feeFact(FIXTURES.reopened)).toEqual({ text: "2.545 USDC · juror part refundable" });
    const claimed = feeFact(FIXTURES["reopened-closed"]);
    expect(claimed?.text).toBe("2.545 USDC · juror part refunded");
    expect(claimed?.refundTx).toBeDefined();
  });

  it("words the fee in the facts list", () => {
    expect(feeFact(FIXTURES["window-open"])).toBeUndefined();
    expect(feeFact(FIXTURES["case-open"])?.text).toBe("2.545 USDC, not returned");
    expect(feeFact(FIXTURES["creation-failed-carried"])?.text).toBe("2.545 USDC · juror part refundable once the failure reaches Arc");
    for (const name of ALL) expect(feeFact(FIXTURES[name])?.text ?? "", name).not.toMatch(/—/);
  });

  it("keeps the juror refund in the facts list when the fee's transaction was not read", () => {
    const bare = (name: FixtureName) => ({ ...FIXTURES[name], txs: { refunds: [], disputes: [] } });
    expect(feeFact(bare("reopened"))?.text).toBe("Juror part refundable");
    expect(feeFact(bare("reopened-closed"))?.text).toBe("Juror part refunded");
    expect(feeFact(bare("creation-failed"))?.text).toBe("Juror part refundable once the failure reaches Arc");
    expect(feeFact(bare("case-open"))).toBeUndefined();
  });

  it("keeps an earlier failed dispute's juror refund when the reader gives no current dispute", () => {
    for (const name of ["captured", "merchant-refunded", "window-closed"] as const) {
      const base = FIXTURES[name];
      const read = { ...base, status: { ...base.status, failedDisputes: [{ disputeID: 2n, refund: "claimable" as const }] } };
      expect(feeFact(read)?.text, name).toBe("Juror part refundable");
      const withTxs = { ...read, txs: { ...read.txs, disputes: FIXTURES["reopened-closed"].txs.disputes } };
      const claimed = { ...withTxs, status: { ...withTxs.status, failedDisputes: [{ disputeID: 2n, refund: "claimed" as const }] } };
      expect(feeFact(claimed), name).toMatchObject({ text: "2.545 USDC · juror part refunded" });
      expect(feeFact(claimed)?.refundTx, name).toBeDefined();
    }
  });

  it("gives every state a headline and one short line, with no note and no bridge named", () => {
    for (const name of ALL) {
      for (const viewer of ["buyer", "merchant", "visitor"] as const) {
        const v = nowView(FIXTURES[name], viewer);
        const where = `${name} as ${viewer}`;
        expect(v.lede, where).toMatch(/^[A-Z0-9][^]*\.$/);
        expect(v.lede.slice(0, -1), `${where}: one sentence`).not.toMatch(/[.;:!?]\s+[A-Z]/);
        expect(v.lede.split(/\s+/).length, `${where}: ${v.lede}`).toBeLessThanOrEqual(14);
        expect(v.note, where).toBeUndefined();
        const text = [v.headline, v.lede, ...v.links.flatMap((l) => [l.label, l.href])].join(" ");
        expect(text, where).not.toMatch(/axelar|layerzero|ccip|cctp/i);
      }
    }
  });

  it("uses no em dash anywhere a visitor reads", () => {
    for (const name of ALL) {
      for (const viewer of ["buyer", "merchant", "visitor"] as const) {
        const v = nowView(FIXTURES[name], viewer);
        expect(`${v.headline} ${v.lede} ${v.note ?? ""}`, name).not.toMatch(/—/);
      }
      const path = casePath(FIXTURES[name]);
      for (const n of path?.nodes ?? []) expect(`${n.title} ${n.detail}`).not.toMatch(/—/);
    }
  });
});

describe("polling", () => {
  it("stops once final, slows while jurors vote or the merchant may capture", () => {
    expect(pollMs(FIXTURES["not-found"].status)).toBe(10_000);
    expect(pollMs(FIXTURES.released.status)).toBeNull();
    expect(pollMs(FIXTURES["ruled-for-buyer"].status)).toBeNull();
    expect(pollMs(FIXTURES["case-open"].status)).toBe(60_000);
    expect(pollMs(FIXTURES["window-closed"].status)).toBe(60_000);
    expect(pollMs(FIXTURES["window-open"].status)).toBe(20_000);
    expect(pollMs(FIXTURES["sent-carried"].status)).toBe(20_000);
    expect(pollMs(FIXTURES.reopened.status)).toBe(20_000);
    expect(isFinal(FIXTURES["settlement-deferred"].status)).toBe(false);
  });
});

describe("words and clocks", () => {
  it("reads a ruling the way this escrow applies it", () => {
    expect(rulingWords(1n)).toEqual({ short: "refund the buyer", winner: "buyer" });
    expect(rulingWords(2n)).toEqual({ short: "pay the merchant", winner: "merchant" });
    expect(rulingWords(0n)).toEqual({ short: "refused to arbitrate", winner: "merchant" });
  });

  it("knows the buyer and the merchant by address, in any case", () => {
    const { status } = FIXTURES["case-open"];
    expect(viewerOf(status, PAYER.toLowerCase())).toBe("buyer");
    expect(viewerOf(status, MERCHANT)).toBe("merchant");
    expect(viewerOf(status, "0x0000000000000000000000000000000000000001")).toBe("visitor");
    expect(viewerOf(status, null)).toBe("visitor");
  });

  it("formats time left", () => {
    expect(formatLeft(40.7)).toBe("40 s");
    expect(formatLeft(545)).toBe("9 min 05 s");
    expect(formatLeft(3725)).toBe("1 h 02 min");
    expect(formatLeft(-3)).toBe("0 s");
  });

  it("moves the chain's clock on by the local one since the read", () => {
    const read = { ...FIXTURES["window-open"], readAt: 1_000 };
    expect(chainNow(read, 6_000)).toBe(Number(read.status.now) + 5);
    expect(chainNow(read, 500)).toBe(Number(read.status.now));
  });
});
