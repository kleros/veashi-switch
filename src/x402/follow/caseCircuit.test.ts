import { describe, expect, it } from "vitest";
import { circuitConnectors } from "../../components/circuitGeometry";
import {
  bridgeKind,
  bridgeName,
  messageLink,
  storedBy,
  cctpWait,
  defaultBridgeFacts,
  gatewayBridgeRows,
  unnamedDefault,
  type BridgeFacts,
  type GatewayBridges,
} from "./bridges";
import { caseCircuit, previewCircuit, SLOW_CROSSING_S, slowCrossing, type CaseCircuitView } from "./caseCircuit";
import { CIRCUIT_FIXTURES, GATEWAY_FIXTURES } from "./dev/circuitFixtures";
import { FIXTURES, NOW, type FixtureName } from "./fixtures";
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

describe("what a CCTP crossing waits for", () => {
  const facts = (threshold: number, ...providers: string[]): BridgeFacts => ({
    threshold,
    oracles: providers.map((provider, id) => ({ id, provider })),
    out: {},
    back: {},
  });

  it("speaks only when the threshold needs a CCTP bridge, with Circle's time for the leg", () => {
    expect(cctpWait(facts(1, "cctp"), "arc")).toBe("Circle signs it within a minute, then someone delivers it by hand");
    expect(cctpWait(facts(1, "cctp"), "arbitrum")).toBe("Circle signs it after about 20 minutes, then someone delivers it by hand");
    expect(cctpWait(facts(2, "axelar", "cctp"), "arbitrum")).toMatch(/about 20 minutes/);
    expect(cctpWait(facts(1, "axelar", "cctp"), "arbitrum")).toBeUndefined();
    expect(cctpWait(facts(1, "axelar"), "arc")).toBeUndefined();
    expect(cctpWait(undefined, "arbitrum")).toBeUndefined();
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

  // Every disputed state the reader returns, written by hand from what each step means: the five nodes (foreignOut,
  // homeIn, court, homeOut, foreignIn as d done, a active, f failed, i idle), each leg's status, and the third line of
  // each node in progress. These fixtures carry no bridges, so a leg is met by its step or by the carried report.
  const D = { d: "done", a: "active", f: "fail", i: "idle" } as const;
  it.each<[FixtureName, string, string, string, Record<string, string>]>([
    ["sent", "diiii", "live", "ready", {}],
    ["sent-carried", "daiii", "done", "ready", { homeIn: "delivering" }],
    ["delivered", "daiii", "done", "ready", { homeIn: "opening" }],
    ["case-open", "ddaii", "done", "ready", { court: "case open" }],
    ["case-evidence", "ddaii", "done", "ready", {}],
    ["case-voting", "ddaii", "done", "ready", {}],
    ["case-appeal", "ddaii", "done", "ready", {}],
    ["case-execution", "ddaii", "done", "ready", { court: "" }],
    ["ruled", "ddddi", "done", "live", {}],
    ["ruled-carried", "dddda", "done", "done", { foreignIn: "delivering" }],
    ["ruling-received", "dddda", "done", "done", { foreignIn: "applying" }],
    ["settlement-deferred", "dddda", "done", "done", { foreignIn: "payout pending" }],
    ["ruled-for-buyer", "ddddd", "done", "done", {}],
    ["ruled-for-merchant", "ddddd", "done", "done", {}],
    ["ruled-refused", "ddddd", "done", "done", {}],
    ["creation-failed", "dfidi", "done", "live", {}],
    ["creation-failed-carried", "dfida", "done", "done", { foreignIn: "delivering" }],
    ["failure-received", "dfida", "done", "done", { foreignIn: "applying" }],
    ["reopened", "dfidd", "done", "done", {}],
    ["reopened-closed", "dfidd", "done", "done", {}],
  ])("draws %s: nodes %s, dispute leg %s, ruling leg %s", (name, nodes, dispute, ruling, notes) => {
    const v = view(FIXTURES[name]);
    const keys = ["foreignOut", "homeIn", "court", "homeOut", "foreignIn"] as const;
    expect(Object.fromEntries(keys.map((k) => [k, v.model.nodes[k]]))).toEqual(
      Object.fromEntries(keys.map((k, i) => [k, D[nodes[i] as keyof typeof D]])),
    );
    expect(v.model.dispute.status).toBe(dispute);
    expect(v.model.ruling.status).toBe(ruling);
    for (const [k, note] of Object.entries(notes)) expect(v.nodes[k as (typeof keys)[number]]?.note, k).toBe(note);
    expect(v.model.titles.foreignOut).toBe("Dispute opened");
    expect(v.escrow.amount).toMatch(/USDC$/);
  });

  it("names each node link's transaction, and links the delivery (not the failure twice) when the court could not open the case", () => {
    const done = view(FIXTURES["ruled-for-buyer"]).nodes;
    expect(done.foreignOut?.link).toMatchObject({ label: "Arc explorer", aria: "Dispute transaction on the Arc explorer" });
    expect(done.homeIn?.link).toMatchObject({ label: "Kleros Court", aria: "Court case #221 on Kleros Court" });
    expect(done.homeOut?.link).toMatchObject({ label: "Arbiscan", aria: "Ruling transaction on Arbiscan" });
    expect(done.foreignIn?.link).toMatchObject({ label: "Arc explorer", aria: "Refund transaction on the Arc explorer" });
    expect(view(FIXTURES["ruled-for-merchant"]).nodes.foreignIn?.link?.aria).toBe("Payment transaction on the Arc explorer");
    const failed = FIXTURES.reopened;
    const f = view(failed).nodes;
    const dt = failed.txs.disputes[0];
    expect(f.homeIn?.link).toMatchObject({ aria: "Delivery transaction on Arbiscan", href: expect.stringContaining(dt.delivered!.hash) });
    expect(f.homeOut?.link).toMatchObject({ aria: "Failure transaction on Arbiscan", href: expect.stringContaining(dt.creationFailed!.hash) });
    expect(f.foreignIn?.link?.aria).toBe("Reopen transaction on the Arc explorer");
    // every visible label is part of its accessible name
    for (const n of [...Object.values(done), ...Object.values(f)]) if (n?.link) expect(n.link.aria).toContain(n.link.label);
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
    expect(v.model.dispute).toMatchObject({ status: "done", attested: 1, caption: "1 of 2 must agree" });
    expect(v.model.nodes.homeIn).toBe("active");
    expect(v.nodes.homeIn).toEqual({ note: "delivering" });
    expect(v.strands.dispute[1].href).toMatch(/^https:\/\/testnet\.layerzeroscan\.com\/tx\/0x/);
  });

  it("3 bridges, 2 must agree: Axelar stuck on the way back, the other two delivered", () => {
    const v = fixture("three-two-met");
    expect(words(v, "ruling")).toEqual({ Axelar: "waiting", LayerZero: "delivered", "CCTP v2": "delivered" });
    expect(v.ruling).toMatchObject({ sent: true, met: true, delivered: 2, threshold: 2 });
    // the rule stays in words once met: the junction's tick and the strands' marks show the deliveries
    expect(v.model.ruling.caption).toBe("2 of 3 must agree");
    expect(v.model.dispute.caption).toBe("2 of 3 must agree");
    // a stuck bridge stays a waiting strand while the ruling's delivery step has not run: it may still be the one
    expect(v.model.ruling.oracles).toEqual({ 0: "pending", 1: "attested", 2: "attested" });
    expect(v.model.nodes).toMatchObject({ homeIn: "done", court: "done", homeOut: "done", foreignIn: "active" });
    // the ruling leg's links start from the ruling's transaction on Arbitrum; CCTP v2 links it on Arbiscan
    expect(v.strands.ruling[2].href).toMatch(/^https:\/\/sepolia\.arbiscan\.io\/tx\/0x/);
    expect(v.escrow).toMatchObject({ state: "disputed", label: "Disputed" });
  });

  it("4 bridges, 3 must agree, paid to the merchant: every strand drawn with its arrow, CCIP not needed", () => {
    const v = fixture("merchant-paid");
    expect(v.model.oracles.map((o) => o.name)).toEqual(["Axelar", "LayerZero", "CCTP v2", "CCIP"]);
    // the ruling was applied without CCIP's delivery: it no longer waits (no pulse, no clock), as the lightbulb says
    expect(words(v, "ruling")).toEqual({ Axelar: "delivered", LayerZero: "delivered", "CCTP v2": "delivered", CCIP: "not needed" });
    expect(v.model.ruling).toMatchObject({ status: "done", attested: 3, caption: "3 of 4 must agree", oracles: { 3: "ready" } });
    // every bridge delivered the case: the junction's tick sits over "of 3"
    expect(v.model.dispute).toMatchObject({ status: "done", attested: 4, caption: "3 of 4 must agree" });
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
    expect(words(v, "ruling")).toEqual({ Axelar: "not needed", "Bridge #4": "delivered" });
    expect(v.lanes[1]).toMatch(/^Failure · /);
    expect(v.escrow).toEqual({ state: "held", amount: "0.01 USDC", label: "In escrow" });
  });

  it("the reader's step wins: a leg it moved past is met, and its strands agree while the logs read lag behind", () => {
    const a = { id: 0, provider: "axelar" };
    const lz = { id: 1, provider: "layer-zero" };
    const cctp = { id: 2, provider: "cctp" };
    // as many bridges as the threshold: every one was needed, so every one delivered
    const all = view(withBridges(FIXTURES["case-open"], { threshold: 2, oracles: [a, lz], out: {}, back: {} }));
    expect(all.dispute).toMatchObject({ met: true, delivered: 2 });
    expect(all.model.dispute).toMatchObject({ status: "done", attested: 2, caption: "2 of 2 must agree" });
    expect(words(all, "dispute")).toEqual({ Axelar: "delivered", LayerZero: "delivered" });
    // more bridges than the threshold: which ones delivered is not read yet; none of them waits or pulses
    const some = view(withBridges(FIXTURES["case-open"], { threshold: 2, oracles: [a, lz, cctp], out: { 1: { hash: TX, block: 1n } }, back: {} }));
    expect(words(some, "dispute")).toEqual({ Axelar: "not read yet", LayerZero: "delivered", "CCTP v2": "not read yet" });
    expect(some.model.dispute).toMatchObject({ status: "done", attested: 2, oracles: { 0: "ready", 1: "attested", 2: "ready" } });
    // today's route, the ruling arrived on Arc before the logs show Axelar's delivery: delivered, not waiting
    const one = view(withBridges(FIXTURES["ruling-received"], { threshold: 1, oracles: [a], out: { 0: { hash: TX, block: 1n } }, back: {} }));
    expect(words(one, "ruling")).toEqual({ Axelar: "delivered" });
    expect(one.model.ruling.oracles).toEqual({ 0: "attested" });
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
    expect(words(v, "dispute")).toEqual({ Axelar: "waiting", LayerZero: "waiting", "CCTP v2": "delivered" });
  });

  it("calls a crossing slow after two hours, and links each waiting bridge's message", () => {
    const at = (read: FollowRead, ago: number, key: "openedAt" | "sentBackAt"): FollowRead => ({
      ...read,
      txs: { ...read.txs, disputes: read.txs.disputes.map((d) => ({ ...d, [key]: Number(NOW) - ago })) },
    });
    const slow = (read: FollowRead) => slowCrossing(read, caseCircuit(read));
    const ruled = withBridges(FIXTURES.ruled, { threshold: 1, oracles: [{ id: 0, provider: "axelar" }], out: { 0: { hash: TX, block: 1n } }, back: {} });
    expect(slow(at(ruled, SLOW_CROSSING_S - 60, "sentBackAt"))).toBeUndefined();
    const late = slow(at(ruled, 10 * 3600 + 52 * 60, "sentBackAt"))!;
    expect(late.lede).toBe("The ruling is slower than usual: it left Arbitrum 10 h 52 min ago.");
    expect(late.links).toEqual([{ label: "Ruling on Axelarscan", href: `https://testnet.axelarscan.io/gmp/${FIXTURES.ruled.txs.disputes[0].rulingSent!.hash}` }]);
    // the case on its way out, over two bridges, both waiting: one link each, by name
    const sent = withBridges(FIXTURES.sent, { threshold: 1, oracles: [{ id: 0, provider: "axelar" }, { id: 1, provider: "layer-zero" }], out: {}, back: {} });
    const out = slow(at(sent, 3 * 3600, "openedAt"))!;
    expect(out.lede).toBe("The case is slower than usual: it left Arc 3 h 00 min ago.");
    expect(out.links.map((l) => l.label)).toEqual(["Axelar on Axelarscan", "LayerZero on LayerZero Scan"]);
    // carried over already, or delivered: nothing is slow
    expect(slow(at(FIXTURES["ruled-carried"], 5 * 3600, "sentBackAt"))).toBeUndefined();
    expect(slow(at(FIXTURES["ruled-for-buyer"], 5 * 3600, "sentBackAt"))).toBeUndefined();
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

describe("the preview before a dispute", () => {
  const today = GATEWAY_FIXTURES["arc-today"].gateway;
  const strandIds = (v: CaseCircuitView) => v.model.oracles.map((o) => o.id);

  it("draws one strand per bridge in the default selection, named, with its rule on both legs", () => {
    const v = previewCircuit(today, "0.01 USDC");
    expect(v.model.oracles).toEqual([{ id: 1, name: "CCTP v2" }]);
    expect(v.model.selected).toEqual([1]);
    expect(v.model.threshold).toBe(1);
    expect(v.model.dispute.caption).toBe("1 of 1 must agree");
    expect(v.model.ruling.caption).toBe("1 of 1 must agree");
    expect(v.dispute.strands.map((s) => s.kind)).toEqual(["cctp"]);
    expect(v.ruling.strands.map((s) => s.name)).toEqual(["CCTP v2"]);
    const two = previewCircuit(GATEWAY_FIXTURES["two-of-three"].gateway, "0.01 USDC");
    expect(two.model.oracles.map((o) => o.name)).toEqual(["Axelar", "LayerZero", "CCTP v2"]);
    expect(two.model.dispute.caption).toBe("2 of 3 must agree");
  });

  it("claims nothing has happened: no node state, no count, no link, the amount held", () => {
    const v = previewCircuit(today, "0.01 USDC");
    expect(v.preview).toBe(true);
    expect(v.model.schematic).toBe(true);
    expect(Object.values(v.model.nodes)).toEqual(["idle", "idle", "idle", "idle", "idle"]);
    expect(v.model.dispute.status).toBe("ready");
    expect(v.model.dispute.attested).toBe(0);
    expect(v.model.dispute.oracles).toEqual({ 1: "ready" });
    expect(Object.values(v.nodes).every((n) => n?.note === "" && !n.link)).toBe(true);
    expect(Object.values(v.strands.dispute).every((s) => s.href === undefined)).toBe(true);
    // what the escrow would do: nothing is paid yet, so not "held in escrow" as a state
    expect(v.escrow).toEqual({ state: "held", amount: "0.01 USDC", label: "Held until the ruling" });
    // its first node names an event, as the others do, not an instruction to click
    expect(v.model.titles.foreignOut).toBe("Dispute sent");
    expect(v.desc).toContain("over the bridges (CCTP v2; 1 must agree)");
    // the arrows still run the whole way: out, through the court, and back over the same strand
    const strands = circuitConnectors(v.model).filter((c) => c.kind === "strand");
    expect(strands.map((c) => c.kind === "strand" && c.leg)).toEqual(expect.arrayContaining(["dispute", "ruling"]));
  });

  it("draws one neutral strand, off, while the gateway is read, when its read failed, or with no default", () => {
    const reading = previewCircuit(undefined, "0.01 USDC");
    expect(reading.model.selected).toEqual([]);
    expect(reading.dispute.strands).toEqual([]);
    expect(reading.model.dispute.caption).toBe("Reading bridges…");
    expect(previewCircuit(undefined, "0.01 USDC", true).model.dispute.caption).toBe("Bridges not read");
    const none = previewCircuit({ ...today, defaults: { ids: [], threshold: 0 } }, "0.01 USDC");
    expect(none.model.dispute.caption).toBe("No default bridges");
    expect(strandIds(none)).toEqual(strandIds(reading));
  });

  it("keeps its words short enough for their boxes", () => {
    for (const v of [
      previewCircuit(today, "0.01 USDC"),
      previewCircuit(GATEWAY_FIXTURES["two-of-three"].gateway, "0.01 USDC"),
      previewCircuit(undefined, "0.01 USDC"),
      previewCircuit({ ...today, defaults: { ids: [], threshold: 0 } }, "0.01 USDC"),
    ]) {
      for (const t of Object.values(v.model.titles)) expect(t.length).toBeLessThanOrEqual(16);
      for (const s of Object.values(v.model.sub)) expect(s.length).toBeLessThanOrEqual(22);
      expect(v.model.dispute.caption.length).toBeLessThanOrEqual(18);
      expect(`${v.desc} ${v.label}`).not.toMatch(/—/);
    }
  });
});

describe("the gateway's bridges", () => {
  const today = GATEWAY_FIXTURES["arc-today"].gateway;

  it("says what each bridge on the gateway does for a dispute opened now", () => {
    expect(gatewayBridgeRows(today)).toEqual([
      { id: 0, name: "Axelar", kind: "axelar", use: "standby" },
      { id: 1, name: "CCTP v2", kind: "cctp", use: "default" },
      { id: 2, name: "LayerZero", kind: "layerzero", use: "disabled" },
    ]);
    // disabled wins over the default: such a bridge takes no dispute
    const g: GatewayBridges = { oracles: [{ id: 0, provider: "axelar", enabled: false }], defaults: { ids: [0], threshold: 1 } };
    expect(gatewayBridgeRows(g)[0].use).toBe("disabled");
  });

  it("fails the read only for a bridge of the default whose name did not come back", () => {
    expect(unnamedDefault(today)).toBeUndefined();
    // LayerZero's name missing: switched off, it carries no new dispute, so it is listed as "Bridge #2"
    const offUnnamed: GatewayBridges = { ...today, oracles: today.oracles.map((o) => (o.id === 2 ? { ...o, provider: "" } : o)) };
    expect(unnamedDefault(offUnnamed)).toBeUndefined();
    expect(gatewayBridgeRows(offUnnamed)[2]).toMatchObject({ name: "Bridge #2", use: "disabled" });
    // CCTP v2's missing: the strand new disputes take cannot be named, so the read fails and the page offers it again
    const defaultUnnamed: GatewayBridges = { ...today, oracles: today.oracles.map((o) => (o.id === 1 ? { ...o, provider: "" } : o)) };
    expect(unnamedDefault(defaultUnnamed)).toBe(1);
    // a default naming an oracle the list does not hold is no better
    expect(unnamedDefault({ ...today, defaults: { ids: [7], threshold: 1 } })).toBe(7);
  });

  it("gives Circle's wait from the default selection only, not from every bridge on the gateway", () => {
    const facts = defaultBridgeFacts(today);
    expect(facts).toEqual({ threshold: 1, oracles: [{ id: 1, provider: "cctp" }], out: {}, back: {} });
    expect(cctpWait(facts, "arc")).toMatch(/within a minute/);
    expect(cctpWait(facts, "arbitrum")).toMatch(/about 20 minutes/);
    const axelar: GatewayBridges = { ...today, defaults: { ids: [0], threshold: 1 } };
    expect(cctpWait(defaultBridgeFacts(axelar), "arc")).toBeUndefined();
  });
});
