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
  phasesOf(FIXTURES[name].status)
    .phases.map((p) => `${p.state[0]}:${p.note}`)
    .join(" | ");

describe("phasesOf: Buy, Check, Court, Payout", () => {
  it.each<[FixtureName, string, number]>([
    ["window-open", "d:paid | c:window open | s:not needed | u:", 2],
    ["window-closed", "d:paid | d:no dispute | s:not needed | c:the merchant can take it", 4],
    ["released", "d:paid | d:released | s:not needed | d:paid to the merchant", 4],
    ["captured", "d:paid | d:no dispute | s:not needed | d:paid to the merchant", 4],
    ["merchant-refunded", "d:paid | d:merchant refunded | s:not needed | d:refunded", 4],
    ["sent", "d:paid | d:disputed | c:on its way | u:", 3],
    ["delivered", "d:paid | d:disputed | c:on its way | u:", 3],
    ["case-open", "d:paid | d:disputed | c:jurors deciding | u:", 3],
    ["ruled", "d:paid | d:disputed | d:ruled | c:on its way", 4],
    ["ruling-received", "d:paid | d:disputed | d:ruled | c:on its way", 4],
    ["settlement-deferred", "d:paid | d:disputed | d:ruled | c:on its way", 4],
    ["ruled-for-buyer", "d:paid | d:disputed | d:ruled | d:refunded", 4],
    ["ruled-for-merchant", "d:paid | d:disputed | d:ruled | d:paid to the merchant", 4],
    ["creation-failed", "d:paid | d:disputed | f:case not opened | u:", 4],
    ["failure-received", "d:paid | d:disputed | f:case not opened | u:", 4],
    ["reopened", "d:paid | c:window open again | f:case not opened | u:", 2],
    ["reopened-closed", "d:paid | d:no new dispute | f:case not opened | c:the merchant can take it", 4],
  ])("%s", (name, phases, step) => {
    expect(phaseStates(name)).toBe(phases);
    expect(phasesOf(FIXTURES[name].status).step).toBe(step);
  });

  it("is done only once settled", () => {
    for (const name of ALL) {
      expect(phasesOf(FIXTURES[name].status).done, name).toBe(FIXTURES[name].status.stage === "settled");
    }
  });

  it("never ticks Court for a payment that was never disputed", () => {
    for (const name of ["window-open", "window-closed", "released", "captured", "merchant-refunded"] as const) {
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
    ["not-found", "No payment with this hash"],
    ["window-open", "0.01 USDC held in escrow"],
    ["window-closed", "The window closed with no dispute"],
    ["released", "The buyer released the payment"],
    ["captured", "Paid to the merchant"],
    ["merchant-refunded", "Refunded by the merchant"],
    ["sent", "The case is on its way to the court"],
    ["sent-carried", "The case reached Arbitrum"],
    ["delivered", "The case is on Arbitrum"],
    ["case-open", "In court: the jurors are deciding"],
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
    expect(nowView(FIXTURES["ruled-for-buyer"], "buyer").lede).toBe("0.01 USDC is back in your wallet on Arc Testnet.");
    expect(nowView(FIXTURES.released, "buyer").headline).toBe("You released the payment");
    expect(nowView(FIXTURES["window-open"], "buyer").lede).toMatch(/^You can check the file and dispute until /);
  });

  it("says plainly when a step waits on the delivery, on the right chain", () => {
    const arb = "Waiting for the delivery step on Arbitrum. A relayer runs it; on this testnet it can take a while.";
    const arc = "Waiting for the delivery step on Arc. A relayer runs it; on this testnet it can take a while.";
    expect(nowView(FIXTURES["sent-carried"], "visitor").lede).toBe(arb);
    expect(nowView(FIXTURES["ruled-carried"], "visitor").lede).toBe(arc);
    expect(nowView(FIXTURES["creation-failed-carried"], "visitor").lede).toContain(arc);
    expect(nowView(FIXTURES.sent, "visitor").lede).not.toContain("delivery step");
  });

  it("names the dispute fee that is not returned, from the chain", () => {
    expect(nowView(FIXTURES["ruled-for-buyer"], "visitor").note).toBe(
      "The 2.545 USDC dispute fee is not returned; that is a limit of this testnet demo.",
    );
  });

  it("runs a countdown while a dispute window is open", () => {
    expect(nowView(FIXTURES["window-open"], "visitor").windowEnd).toBe(1_796_069_875);
    expect(nowView(FIXTURES.reopened, "visitor").windowEnd).toBe(1_796_069_875);
    expect(nowView(FIXTURES["case-open"], "visitor").windowEnd).toBeUndefined();
  });

  it("tells a claimable juror fee refund from a claimed one", () => {
    expect(nowView(FIXTURES.reopened, "visitor").note).toMatch(/can be refunded/);
    expect(nowView(FIXTURES["reopened-closed"], "visitor").note).toMatch(/was refunded/);
  });

  it("words the fee in the facts list as the now card does", () => {
    expect(feeFact(FIXTURES["window-open"])).toBeUndefined();
    expect(feeFact(FIXTURES["case-open"])?.text).toMatch(/^2\.545 USDC, not returned$/);
    expect(feeFact(FIXTURES["ruled-for-buyer"])?.text).toMatch(/not returned$/);
    expect(feeFact(FIXTURES["creation-failed-carried"])?.text).toMatch(/juror part can be refunded once the failure reaches Arc/);
    expect(feeFact(FIXTURES.reopened)?.text).toMatch(/juror part can be refunded to the buyer/);
    expect(nowView(FIXTURES.reopened, "visitor").note).toMatch(/can be refunded/);
    const claimed = feeFact(FIXTURES["reopened-closed"]);
    expect(claimed?.text).toMatch(/juror part was refunded/);
    expect(claimed?.refundTx).toBeDefined();
    for (const name of ALL) expect(feeFact(FIXTURES[name])?.text ?? "", name).not.toMatch(/—/);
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
    expect(pollMs(FIXTURES["not-found"].status)).toBeNull();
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
