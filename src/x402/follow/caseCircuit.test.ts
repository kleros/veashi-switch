import { describe, expect, it } from "vitest";
import { circuitConnectors } from "../../components/circuitGeometry";
import { bridgeKind, bridgeName, messageLink, storedBy, type BridgeFacts } from "./bridges";
import { caseCircuit, type CaseCircuitView } from "./caseCircuit";
import { CIRCUIT_FIXTURES } from "./dev/circuitFixtures";
import { FIXTURES } from "./fixtures";
import type { DisputeTxs, FollowRead } from "./model";

const TX = `0x${"ab".repeat(32)}` as const;

const view = (read: FollowRead): CaseCircuitView => {
  const v = caseCircuit(read);
  if (!v) throw new Error("no circuit");
  return v;
};
const fixture = (name: keyof typeof CIRCUIT_FIXTURES) => view(CIRCUIT_FIXTURES[name].read);
const words = (v: CaseCircuitView, leg: "dispute" | "ruling") => Object.fromEntries(v[leg].strands.map((s) => [s.name, s.word]));

function withBridges(read: FollowRead, bridges: BridgeFacts): FollowRead {
  return { ...read, txs: { ...read.txs, disputes: read.txs.disputes.map((d): DisputeTxs => ({ ...d, bridges })) } };
}

describe("bridge names", () => {
  it("names a bridge as the lightbulb pages do, with the SDK's own spellings mapped", () => {
    expect(bridgeName("axelar", 0)).toBe("Axelar");
    expect(bridgeName("layer-zero", 1)).toBe("LayerZero");
    expect(bridgeName("cctp", 2)).toBe("CCTP v2");
    expect(bridgeName("CCTPv2", 2)).toBe("CCTP v2");
    expect(bridgeName("ccip", 3)).toBe("CCIP");
    expect(bridgeName("vea", 5)).toBe("Vea");
    expect(bridgeName("debridge", 6)).toBe("deBridge");
  });

  it("gives a reporter without a name a neutral one", () => {
    expect(bridgeName("", 4)).toBe("Bridge #4");
    expect(bridgeName("  ", 9)).toBe("Bridge #9");
  });

  it("links each bridge's message by its source transaction", () => {
    expect(messageLink(bridgeKind("axelar"), TX, "arc").href).toBe(`https://testnet.axelarscan.io/gmp/${TX}`);
    expect(messageLink(bridgeKind("layer-zero"), TX, "arc").href).toBe(`https://testnet.layerzeroscan.com/tx/${TX}`);
    expect(messageLink(bridgeKind("ccip"), TX, "arbitrum").href).toBe(`https://ccip.chain.link/tx/${TX}`);
    // CCTP v2 has no public explorer, nor has a bridge the page does not know: the chain the message left from
    expect(messageLink(bridgeKind("cctp"), TX, "arc").href).toBe(`https://explorer.testnet.arc.io/tx/${TX}`);
    expect(messageLink(bridgeKind("cctp"), TX, "arbitrum").href).toBe(`https://sepolia.arbiscan.io/tx/${TX}`);
    expect(messageLink(bridgeKind(""), TX, "arbitrum").href).toBe(`https://sepolia.arbiscan.io/tx/${TX}`);
  });
});

describe("which bridge delivered", () => {
  const A = "0x00000000000000000000000000000000000000aa";
  const B = "0x00000000000000000000000000000000000000Bb";
  const C = "0x00000000000000000000000000000000000000cc";
  const STRAY = "0x00000000000000000000000000000000000000dd";
  const at = (n: number) => ({ hash: `0x${n.toString(16).padStart(64, "0")}` as `0x${string}`, block: BigInt(n) });

  it("maps each adapter's first report to its oracle, by the gateway's order, ignoring other addresses", () => {
    const logs = [
      { address: STRAY as `0x${string}`, ref: at(1) },
      { address: "0x00000000000000000000000000000000000000BB" as `0x${string}`, ref: at(2) }, // B, other case
      { address: C as `0x${string}`, ref: at(3) },
      { address: C as `0x${string}`, ref: at(4) },
      { address: A as `0x${string}` }, // no transaction: not counted
    ];
    expect(storedBy(logs, [A, B, C], [7, 2, 5])).toEqual({ 2: at(2), 5: at(3) });
    expect(storedBy([], [A], [0])).toEqual({});
  });
});

describe("the case circuit", () => {
  it("draws nothing for a payment never disputed", () => {
    for (const name of ["not-found", "window-open", "window-closed", "released", "captured", "merchant-refunded"] as const) {
      expect(caseCircuit(FIXTURES[name])).toBeNull();
    }
  });

  it("draws every disputed state the reader returns", () => {
    for (const [name, read] of Object.entries(FIXTURES)) {
      if (!read.status.dispute) continue;
      const v = view(read);
      expect(v.model.titles.foreignOut, name).toBe("Dispute opened");
      expect(v.model.nodes.foreignOut, name).toBe("done");
      expect(v.escrow.amount, name).toMatch(/USDC$/);
    }
  });

  it("1 bridge on its way: waiting, nothing met, the ruling leg not sent", () => {
    const v = fixture("one-waiting");
    expect(words(v, "dispute")).toEqual({ Axelar: "waiting" });
    expect(words(v, "ruling")).toEqual({ Axelar: "not sent" });
    expect(v.dispute.met).toBe(false);
    expect(v.model.dispute).toMatchObject({ status: "live", attested: 0, caption: "1 of 1 must agree" });
    expect(v.model.ruling).toMatchObject({ status: "ready", oracles: { 0: "ready" } });
    expect(v.model.dispute.oracles).toEqual({ 0: "pending" });
    expect(v.model.nodes).toMatchObject({ homeIn: "idle", court: "idle", homeOut: "idle", foreignIn: "idle" });
    // the dispute leg's link is the dispute transaction on Axelarscan; nothing sent back yet, so no link there
    expect(v.strands.dispute[0].href).toMatch(/^https:\/\/testnet\.axelarscan\.io\/gmp\/0x/);
    expect(v.strands.ruling[0].href).toBeUndefined();
    expect(v.strands.ruling[0].title).toContain("not sent");
  });

  it("2 bridges, 1 must agree: one delivered meets it and the delivery step comes next", () => {
    const v = fixture("two-one-met");
    expect(words(v, "dispute")).toEqual({ Axelar: "waiting", LayerZero: "delivered" });
    expect(v.dispute).toMatchObject({ met: true, delivered: 1, threshold: 1 });
    expect(v.model.dispute).toMatchObject({ status: "done", attested: 1, caption: "1 of 2 delivered" });
    expect(v.model.nodes.homeIn).toBe("active");
    expect(v.nodes.homeIn).toEqual({ note: "delivering" });
    expect(v.strands.dispute[1].href).toMatch(/^https:\/\/testnet\.layerzeroscan\.com\/tx\/0x/);
  });

  it("3 bridges, 2 must agree: Axelar stuck on the way back, the other two delivered", () => {
    const v = fixture("three-two-met");
    expect(words(v, "ruling")).toEqual({ Axelar: "waiting", LayerZero: "delivered", "CCTP v2": "delivered" });
    expect(v.ruling).toMatchObject({ sent: true, met: true, delivered: 2, threshold: 2 });
    expect(v.model.ruling.caption).toBe("2 of 3 delivered");
    expect(v.model.dispute.caption).toBe("3 of 3 delivered");
    // a stuck bridge stays a waiting strand: the chain says nothing more about it
    expect(v.model.ruling.oracles).toEqual({ 0: "pending", 1: "attested", 2: "attested" });
    expect(v.model.nodes).toMatchObject({ homeIn: "done", court: "done", homeOut: "done", foreignIn: "active" });
    // the ruling leg's links start from the ruling's transaction on Arbitrum; CCTP v2 links it on Arbiscan
    expect(v.strands.ruling[2].href).toMatch(/^https:\/\/sepolia\.arbiscan\.io\/tx\/0x/);
    expect(v.escrow).toMatchObject({ state: "disputed", label: "Disputed" });
  });

  it("4 bridges, 3 must agree, paid to the merchant: every strand drawn with its arrow", () => {
    const v = fixture("merchant-paid");
    expect(v.model.oracles.map((o) => o.name)).toEqual(["Axelar", "LayerZero", "CCTP v2", "CCIP"]);
    expect(words(v, "ruling")).toMatchObject({ CCIP: "waiting" });
    expect(v.model.ruling).toMatchObject({ status: "done", attested: 3, caption: "3 of 4 delivered" });
    // every bridge delivered the case: the caption counts four, the junction's tick sits over "of 3"
    expect(v.model.dispute).toMatchObject({ status: "done", attested: 4, caption: "4 of 4 delivered" });
    const strands = circuitConnectors(v.model).filter((c) => c.kind === "strand");
    expect(strands).toHaveLength(8);
    expect(v.escrow).toEqual({ state: "paid", amount: "0.01 USDC", label: "Paid to the merchant" });
    expect(v.model.titles.foreignIn).toBe("Merchant paid");
    expect(v.final).toBe(true);
    expect(v.headline).toBe("What happened");
  });

  it("refunded to the buyer: the padlock opens on the buyer's amount", () => {
    const v = fixture("refunded");
    expect(v.escrow).toEqual({ state: "refunded", amount: "0.01 USDC", label: "Refunded to the buyer" });
    expect(v.model.titles.foreignIn).toBe("Buyer refunded");
    expect(v.nodes.foreignIn?.link?.href).toMatch(/^https:\/\/explorer\.testnet\.arc\.io\/tx\/0x/);
  });

  it("a case the court could not open: the failure crosses back, the window reopens, a nameless bridge is Bridge #4", () => {
    const v = fixture("not-opened");
    expect(v.failure).toBe(true);
    expect(v.model.titles).toMatchObject({ homeIn: "Case not opened", court: "No vote", homeOut: "Failure sent", foreignIn: "Window reopened" });
    expect(v.model.nodes).toMatchObject({ homeIn: "fail", court: "idle", homeOut: "done", foreignIn: "done" });
    expect(words(v, "ruling")).toEqual({ Axelar: "waiting", "Bridge #4": "delivered" });
    expect(v.lanes[1]).toMatch(/^Failure · /);
    expect(v.escrow).toEqual({ state: "held", amount: "0.01 USDC", label: "In escrow" });
  });

  it("the reader's step wins: a leg it moved past is met even while the logs show fewer deliveries", () => {
    const read = withBridges(FIXTURES["case-open"], { threshold: 2, oracles: [{ id: 0, provider: "axelar" }, { id: 1, provider: "layer-zero" }], out: {}, back: {} });
    const v = view(read);
    expect(v.dispute).toMatchObject({ met: true, delivered: 0 });
    expect(v.model.dispute).toMatchObject({ status: "done", attested: 2, caption: "2 of 2 delivered" });
    expect(words(v, "dispute")).toEqual({ Axelar: "waiting", LayerZero: "waiting" });
  });

  it("does not call a leg met on fewer deliveries than its threshold while the step has not moved", () => {
    const read = withBridges(FIXTURES.sent, {
      threshold: 2,
      oracles: [{ id: 0, provider: "axelar" }, { id: 1, provider: "layer-zero" }, { id: 2, provider: "cctp" }],
      out: { 2: { hash: TX, block: 1n } },
      back: {},
    });
    const v = view(read);
    expect(v.dispute).toMatchObject({ met: false, delivered: 1 });
    expect(v.model.dispute).toMatchObject({ status: "live", attested: 1, caption: "2 of 3 must agree" });
    expect(v.model.nodes.homeIn).toBe("idle");
  });

  it("before the bridges are read: one neutral strand drawn off, and the caption says why", () => {
    const loading = view({ ...FIXTURES.sent, txs: { refunds: [], disputes: [] } });
    expect(loading.model.selected).toEqual([]);
    expect(loading.model.oracles).toEqual([{ id: -1, name: "Bridges" }]);
    expect(loading.model.dispute.caption).toBe("Reading bridges…");
    expect(circuitConnectors(loading.model).filter((c) => c.kind === "strand")).toHaveLength(0);
    expect(view({ ...FIXTURES.sent, txs: { refunds: [], disputes: [] }, linksError: "rate limited" }).model.dispute.caption).toBe("Bridges not read");
    // the links were read but carried no bridges (the dispute's message was not found)
    expect(view(FIXTURES.sent).model.dispute.caption).toBe("Bridges unknown");
  });

  it("the escrow: a split settlement names both parts, a deferred payout says so", () => {
    const split = FIXTURES["ruled-for-merchant"];
    const v = view({ ...split, status: { ...split.status, payment: { ...split.status.payment!, capturedAmount: 6_000n } } });
    expect(v.escrow).toEqual({ state: "split", amount: "0.01 USDC", label: "0.006 USDC paid, 0.004 USDC back" });
    expect(v.model.titles.foreignIn).toBe("Money split");
    expect(view(FIXTURES["settlement-deferred"]).escrow).toMatchObject({ state: "disputed", label: "Ruled · payout pending" });
    expect(view(FIXTURES["settlement-deferred"]).nodes.foreignIn).toEqual({ note: "payout pending" });
  });

  it("the court's period names the jurors' node while the case is open", () => {
    expect(view(FIXTURES["case-evidence"]).model.titles.court).toBe("Jurors drawn");
    expect(view(FIXTURES["case-voting"]).model.titles.court).toBe("Jurors voting");
    expect(view(FIXTURES["case-appeal"]).model).toMatchObject({ titles: { court: "Appeal window" }, sub: { court: "Refund the buyer" } });
    expect(view(FIXTURES["case-execution"]).model.titles.court).toBe("Ruling final");
    expect(view(FIXTURES.ruled).model).toMatchObject({ titles: { court: "Jurors ruled", homeIn: "Court case #221" }, nodes: { court: "done" } });
    expect(view(FIXTURES.ruled).nodes.homeIn?.link?.href).toContain("/#/cases/221/overview");
  });

  it("is final only once applied", () => {
    const finals = (Object.keys(FIXTURES) as (keyof typeof FIXTURES)[]).filter((n) => caseCircuit(FIXTURES[n])?.final);
    expect(finals.sort()).toEqual(["reopened", "reopened-closed", "ruled-for-buyer", "ruled-for-merchant", "ruled-refused"]);
  });

  it("uses no em dash anywhere a visitor reads", () => {
    for (const f of [...Object.values(FIXTURES), ...Object.values(CIRCUIT_FIXTURES).map((c) => c.read)]) {
      const v = caseCircuit(f);
      if (!v) continue;
      const text = [
        v.headline,
        v.escrow.label,
        v.label,
        v.desc,
        ...v.lanes,
        ...Object.values(v.model.titles),
        ...Object.values(v.model.sub),
        v.model.dispute.caption,
        v.model.ruling.caption,
        ...Object.values(v.nodes).flatMap((n) => [n?.note ?? "", n?.link?.label ?? ""]),
        ...Object.values(v.strands).flatMap((leg) => Object.values(leg).map((s) => s.title)),
      ].join(" ");
      expect(text).not.toMatch(/—/);
    }
  });

  it("keeps every label short enough for its box", () => {
    for (const f of [...Object.values(FIXTURES), ...Object.values(CIRCUIT_FIXTURES).map((c) => c.read)]) {
      const v = caseCircuit(f);
      if (!v) continue;
      for (const t of Object.values(v.model.titles)) expect(t.length).toBeLessThanOrEqual(16);
      for (const s of Object.values(v.model.sub)) expect(s.length).toBeLessThanOrEqual(22);
      expect(v.model.dispute.caption.length).toBeLessThanOrEqual(18);
      expect(v.model.ruling.caption.length).toBeLessThanOrEqual(18);
    }
  });
});
