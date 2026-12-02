// The buy page's panels as markup: the facts a visitor decides on survive the short copy (price, dispute fee, its gas
// allowance, window, court, the mismatch warning, the jurors' files), in the states a visitor copy without a wallet
// cannot reach on a live page (the moves, a wrong file, a case the court could not open).
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Address, Hex } from "viem";
import type { KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { BuyPanel, disputeGas, nativeUsdc } from "./BuyPanel";
import { CheckPanel } from "./CheckPanel";
import { DISPUTE_GAS_ALLOWANCE } from "./costs";
import type { DisputeTerms } from "./costs";
import { CIRCUIT_FIXTURES, GATEWAY_FIXTURES } from "../follow/dev/circuitFixtures";
import type { FollowRead } from "../follow/model";
import { CourtPanel, PayoutPanel } from "./OutcomePanels";
import { courtCase, payoutOf, type LocalMove } from "./model";
import { RoutePreview } from "./RoutePreview";
import type { ArcWallet } from "./useArcWallet";

// The component library's bundle requires a stylesheet, which node cannot load: a plain button and card stand in.
vi.mock("@kleros/ui-components-library", () => ({
  Button: ({ text, isLoading: _l, small: _s, variant: _v, Icon: _i, ...rest }: Record<string, unknown>) =>
    React.createElement("button", rest, text as string),
  Card: (props: Record<string, unknown>) => React.createElement("div", props),
  // the case circuit's theme tokens extend the library's themes
  darkTheme: {},
  lightTheme: {},
}));

const HASH = `0x${"11".repeat(32)}` as Hex;
const PAYER = "0x4b077478F25649783598390c6e8F1989AF4ef36c" as Address;
const LIT = "0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e";
const TERMS: DisputeTerms = { disputeWindow: 3600n, arbitrationCost: 2_545_000_000_000_000_000n, court: 8n, jurors: 3n };

const wallet = (over: Partial<ArcWallet> = {}): ArcWallet => ({
  address: PAYER,
  onArc: true,
  connecting: false,
  options: [{ id: "injected", label: "Connect wallet" }],
  busy: false,
  error: null,
  connect: async () => {},
  switchToArc: async () => {},
  disconnect: () => {},
  client: async () => {
    throw new Error("not in a test");
  },
  ...over,
});

// The case circuit scrolls itself to its start in a layout effect, which a server render skips: true, and beside the point.
beforeAll(() => {
  const error = console.error;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    if (!String(args[0]).includes("useLayoutEffect does nothing on the server")) error(...args);
  });
});

const markup = (el: React.ReactElement) => renderToStaticMarkup(<StaticRouter location="/x402/buy">{el}</StaticRouter>);
/** The visible text of the markup, tags dropped, spaces folded. */
const text = (el: React.ReactElement) =>
  markup(el)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const words = (s: string) => s.split(" ").filter(Boolean).length;

describe("the gas allowance", () => {
  it("is printed from the one constant the funds check uses", () => {
    expect(DISPUTE_GAS_ALLOWANCE).toBe(3n * 10n ** 16n);
    expect(disputeGas()).toBe("0.03 USDC");
  });
});

describe("the Buy panel", () => {
  const buy = (w = wallet({ address: null, onArc: false })) =>
    text(
      <BuyPanel
        offer={{ state: "ready", value: { sha256: LIT, priceUnits: 10_000n, payTo: PAYER, operator: PAYER, network: "eip155:5042002" } }}
        terms={{ state: "ready", value: TERMS }}
        wallet={w}
        balance={null}
        funds="unknown"
        phase="idle"
        error={null}
        onBuy={() => {}}
        onRetryOffer={() => {}}
        onRetryTerms={() => {}}
      />,
    );
  it("keeps every term as a fact: price, escrow, window, court, jurors, fee, gas", () => {
    const t = buy();
    for (const fact of [
      "0.01 USDC",
      "Escrow",
      "Dispute window 1 h",
      "Court Kleros court 8",
      "Jurors 3",
      "Dispute fee 2.545 USDC, not returned",
      "Dispute gas up to 0.03 USDC",
      "Sign and pay 0.01 USDC",
    ])
      expect(t).toContain(fact);
  });
  it("says what is missing and how paying works in one line", () => {
    expect(buy()).toContain("Connect a wallet; then one free signature, no gas.");
    expect(buy()).not.toContain("Connect a wallet first.");
    expect(buy(wallet({ onArc: false }))).toContain("Switch your wallet to Arc Testnet; then one free signature, no gas.");
  });
  it("says it in a headline and one short line, not paragraphs", () => {
    const t = buy();
    expect(t).not.toMatch(/goes into the agreement|puts it on Arc and pays the gas/);
    expect(words(t)).toBeLessThan(90);
  });
});

describe("the Check panel", () => {
  const check = (o: { verdict: "right" | "wrong" | "unknown"; open: boolean; terms?: DisputeTerms | null; funds?: "enough" | "picture-only" }) =>
    text(
      <CheckPanel
        paymentHash={HASH}
        amount="0.01 USDC"
        record={{
          paymentHash: HASH,
          savedAt: 0,
          delivered: { name: "bulb.png", type: "image/png", file: new Uint8Array(2048), sha256: o.verdict === "right" ? LIT : "00".repeat(32) },
        }}
        check={{ offered: LIT, received: o.verdict === "right" ? LIT : "00".repeat(32), source: "agreement", verdict: o.verdict }}
        offeredSha={LIT}
        noFile={false}
        offered={{ open: o.open, release: o.open, dispute: o.open, reason: null }}
        terms={o.terms === undefined ? TERMS : o.terms}
        funds={o.funds ?? "enough"}
        move={{ kind: "idle" }}
        wallet={wallet()}
        onRelease={() => {}}
        onDispute={() => {}}
        onBack={() => {}}
      />,
    );
  it("warns of a mismatch and says what the jurors compare", () => {
    const t = check({ verdict: "wrong", open: true });
    expect(t).toContain("The file's SHA-256 does not match the one in the agreement");
    expect(t).toContain("jurors compare this file with the agreement's hash");
  });
  it("lists what each move costs: the fee, that it is not returned, and the gas allowance", () => {
    const t = check({ verdict: "wrong", open: true });
    expect(t).toContain("0.01 USDC is in escrow; the merchant can collect it once the window closes.");
    expect(t).toContain("Pay the merchant one transaction, gas under a cent");
    expect(t).toContain(
      "Dispute a free signature to pin your files for the jurors, then 2.545 USDC court fee (not returned) plus up to 0.03 USDC gas",
    );
    expect(t).toContain("Dispute · pay 2.545 USDC");
  });
  it("never says the fee twice while it is unread", () => {
    const t = check({ verdict: "wrong", open: true, terms: null });
    expect(t).toContain("then the court fee (not returned)");
    expect(t).not.toMatch(/court fee court fee/);
  });
  it("names the gas allowance when the wallet cannot pay a dispute", () => {
    expect(check({ verdict: "wrong", open: true, funds: "picture-only" })).toContain(
      "A dispute needs 2.545 USDC plus up to 0.03 USDC gas, more than this wallet holds.",
    );
  });
  it("shows a match without the moves once the window closed", () => {
    const t = check({ verdict: "right", open: false });
    expect(t).toContain("The file matches the agreement");
    expect(t).not.toContain("Pay the merchant one transaction");
  });
});

describe("the Court panel", () => {
  // As the page wires it: the status and the circuit from one read (courtCase), the fee only once it is known.
  const panel = (read: FollowRead | undefined, local: LocalMove = null, status = read?.status) => {
    const c = courtCase(read, local);
    return (
      <CourtPanel
        paymentHash={HASH}
        status={status}
        local={local}
        amount="0.01 USDC"
        fee={c.feeWei !== undefined ? nativeUsdc(c.feeWei) : null}
        circuit={c.circuit}
        linksError={c.linksError}
      />
    );
  };
  const inCourt = CIRCUIT_FIXTURES["cctp-in-court"].read;
  const notOpened = CIRCUIT_FIXTURES["not-opened"].read;
  /** The same read before Arc's record of the fee was read. */
  const feeUnread: FollowRead = { ...inCourt, txs: { ...inCourt.txs, disputes: inCourt.txs.disputes.map(({ fee: _f, ...d }) => d) } };

  it("links the court case and the files the jurors open, and says what the dispute paid as Arc recorded it", () => {
    const t = text(panel(inCourt));
    expect(t).toContain("The court has the case.");
    expect(t).toContain("Case 221 on Kleros Court");
    expect(t).toContain("The agreement and the file you got");
    expect(t).toContain("Dispute fee You paid 2.545 USDC");
  });
  it("draws the case as the payment page does: each bridge on each leg, the jurors at work, the court case linked", () => {
    const html = markup(panel(inCourt));
    expect(html).toContain('data-testid="circuit"');
    expect(html).toMatch(/data-testid="strand-dispute-1" data-state="attested"/);
    expect(html).toMatch(/data-testid="strand-ruling-1" data-state="ready"/);
    expect(html).toContain('data-testid="node-court" data-state="active"');
    expect(html).toContain(">Jurors voting<");
    expect(html).toContain('aria-label="Court case #221 on Kleros Court"');
    expect(html).toContain('data-testid="case-bridge-dispute-1"');
    expect(html).not.toContain("over bridges");
    expect(html).not.toContain("case-links-error");
  });
  it("shows no fee until it is known to be paid: never today's quote", () => {
    const t = text(panel(feeUnread));
    expect(t).not.toContain("Dispute fee");
    expect(t).not.toContain("You paid");
    // this browser's own dispute confirmed its fee: that stands in until Arc's record is read
    const mine: LocalMove = { kind: "disputed", hash: HASH, disputeID: 2n, fee: 2_025_000_000_000_000_000n };
    expect(text(panel(feeUnread, mine))).toContain("You paid 2.025 USDC");
  });
  it("says it reads the dispute while Arc does not show this browser's new one, and draws no older one", () => {
    const fresh: LocalMove = { kind: "disputed", hash: HASH, disputeID: 3n, fee: 2_025_000_000_000_000_000n };
    const t = text(panel(notOpened, fresh));
    expect(t).toContain("Reading the dispute on Arc…");
    expect(t).not.toContain("Window reopened");
    expect(t).toContain("You paid 2.025 USDC");
    expect(text(panel(undefined, fresh, undefined))).toContain("Reading the dispute on Arc…");
  });
  it("says when the links and bridges could not be read", () => {
    const t = text(panel({ ...inCourt, linksError: "The test network is busy." }));
    expect(t).toContain("Links and bridges not read yet: the test network did not answer. The page tries again on its own.");
  });
  it("keeps the fee refund facts when the court could not open the case", () => {
    const t = text(panel(notOpened));
    expect(t).toContain("The court could not open the case");
    expect(t).toContain("Juror part of the fee: refundable, no button here yet. Bridge part: not returned.");
    // beside the callout, the circuit carries the failure back over the bridges
    const html = markup(panel(notOpened));
    expect(html).toContain('data-testid="node-homeIn" data-state="fail"');
    expect(html).toContain(">Case not opened<");
  });
});

describe("where a dispute goes, before buying", () => {
  const today = GATEWAY_FIXTURES["arc-today"].gateway;
  const preview = (bridges: React.ComponentProps<typeof RoutePreview>["bridges"]) => (
    <RoutePreview amount="0.01 USDC" bridges={bridges} onRetry={() => {}} />
  );

  it("draws the default bridges as the payment page's circuit, with their rule, and nothing in progress", () => {
    const html = markup(preview({ state: "ready", value: today }));
    expect(html).toContain('data-testid="circuit"');
    expect(html).toMatch(/data-testid="strand-dispute-1" data-state="ready"/);
    expect(html).toMatch(/data-testid="strand-ruling-1" data-state="ready"/);
    // only the default selection is drawn: the other bridges are listed, not strands
    expect(html).not.toContain('data-testid="strand-dispute-0"');
    expect(html).not.toContain('data-testid="strand-dispute-2"');
    expect(html).not.toContain("strand-link-");
    expect(html).not.toContain("node-link-");
    expect(html).toContain('data-testid="escrow" data-state="held"');
    const t = text(preview({ state: "ready", value: today }));
    expect(t).toContain("CCTP v2");
    expect(t).toContain("1 of 1 must agree");
    expect(t).not.toMatch(/not sent|not yet|over bridges/);
  });

  it("lists every bridge on the gateway with what it does for a new dispute, and how a dispute uses them", () => {
    const html = markup(preview({ state: "ready", value: today }));
    expect(html).toContain('data-testid="gateway-bridge-0" data-use="standby"');
    expect(html).toContain('data-testid="gateway-bridge-1" data-use="default"');
    expect(html).toContain('data-testid="gateway-bridge-2" data-use="disabled"');
    const t = text(preview({ state: "ready", value: today }));
    expect(t).toContain("Bridges between Arc and Arbitrum");
    // the bridges new disputes use first, in plain words: no "gateway", no "default"
    expect(t).toMatch(/CCTP v2 Used for new disputes .*Axelar Ready, not used now .*LayerZero Switched off/);
    expect(t).not.toMatch(/gateway|default/i);
    // and plainly: the buyer cannot choose them
    expect(t).toContain(
      "A dispute keeps the bridges it opened with until the ruling is back. You cannot pick them: this escrow always uses the ones for new disputes.",
    );
    // a bridge switched off has a hollow dot, not its colour
    expect(html).toMatch(/data-testid="gateway-bridge-2" data-use="disabled"><span class="dot" aria-hidden="true">/);
  });

  it("says Circle's wait on each crossing when the default needs CCTP v2, in the payment page's words", () => {
    const t = text(preview({ state: "ready", value: today }));
    expect(t).toContain("The dispute, to Arbitrum: Circle signs it within a minute, then someone delivers it by hand.");
    expect(t).toContain("The ruling, back to Arc: Circle signs it after about 20 minutes, then someone delivers it by hand.");
    const axelar = { ...today, defaults: { ids: [0], threshold: 1 } };
    expect(text(preview({ state: "ready", value: axelar }))).not.toContain("Circle");
  });

  it("says when the bridges are being read, and when they could not be, with a way to read them again", () => {
    const loading = text(preview({ state: "loading" }));
    expect(loading).toContain("Reading bridges…");
    expect(loading).toContain("Reading the bridges…");
    const failed = text(preview({ state: "error", message: "The test network is busy." }));
    expect(failed).toContain("Bridges not read");
    expect(failed).toContain("Arc did not answer, so the bridges are not shown: The test network is busy.");
    // its own name: the terms' retry above is "Read them again"
    expect(failed).toContain("Read the bridges again");
    expect(failed).not.toContain("Read them again");
    expect(failed).not.toContain("Circle");
  });
});

describe("the Payout panel", () => {
  it("says the fee is not returned after a dispute", () => {
    const status = {
      stage: "settled",
      outcome: "ruled",
      payment: { status: "Voided", capturedAmount: 0n, authorizedAmount: 10_000n },
      dispute: { disputeID: 2n, disputeHash: HASH, step: "executed", ruling: 1n },
    } as unknown as KlerosX402PaymentStatus;
    const t = text(
      <PayoutPanel paymentHash={HASH} status={status} local={null} payout={payoutOf(status, null, "0.01 USDC")} amount="0.01 USDC" fee="2.545 USDC" />,
    );
    expect(t).toContain("The court sided with you");
    expect(t).toContain("The 2.545 USDC dispute fee is not returned.");
  });
});
