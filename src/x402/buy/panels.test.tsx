// The buy page's panels as markup: the facts a visitor decides on survive the short copy (price, dispute fee, its gas
// allowance, window, court, the mismatch warning, the jurors' files), in the states a visitor copy without a wallet
// cannot reach on a live page (the moves, a wrong file, a case the court could not open).
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Address, Hex } from "viem";
import type { KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { BuyPanel, disputeGas } from "./BuyPanel";
import { CheckPanel } from "./CheckPanel";
import { DISPUTE_GAS_ALLOWANCE } from "./costs";
import type { DisputeTerms } from "./costs";
import { CourtPanel, loopSubs, PayoutPanel } from "./OutcomePanels";
import { payoutOf } from "./model";
import type { ArcWallet } from "./useArcWallet";

// The component library's bundle requires a stylesheet, which node cannot load: a plain button and card stand in.
vi.mock("@kleros/ui-components-library", () => ({
  Button: ({ text, isLoading: _l, small: _s, variant: _v, Icon: _i, ...rest }: Record<string, unknown>) =>
    React.createElement("button", rest, text as string),
  Card: (props: Record<string, unknown>) => React.createElement("div", props),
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

/** The visible text of the markup, tags dropped, spaces folded. */
const text = (el: React.ReactElement) =>
  renderToStaticMarkup(<StaticRouter location="/x402/buy">{el}</StaticRouter>)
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
  const court = (step: "ruled" | "creation-failed") =>
    text(
      <CourtPanel
        paymentHash={HASH}
        status={
          {
            stage: step === "ruled" ? "in-court" : "case-not-opened",
            payment: { agreementURI: "/ipfs/bafyfolder/agreement.json" },
            dispute: { disputeID: 2n, disputeHash: HASH, step, caseNumber: step === "ruled" ? 221n : undefined, courtUrl: "https://court.test/cases/221" },
          } as unknown as KlerosX402PaymentStatus
        }
        local={null}
        amount="0.01 USDC"
        fee="2.545 USDC"
        court={8n}
        jurors={3n}
      />,
    );
  it("links the court case and the files the jurors open, and says what the dispute paid", () => {
    const t = court("ruled");
    expect(t).toContain("Case 221 on Kleros Court");
    expect(t).toContain("The agreement and the file you got");
    expect(t).toContain("you paid 2.545 USDC");
    expect(t).toContain("The jurors ruled; the ruling is on its way to Arc.");
  });
  it("keeps the fee refund facts when the court could not open the case", () => {
    const t = court("creation-failed");
    expect(t).toContain("The court could not open the case");
    expect(t).toContain("Juror part of the fee: refundable, no button here yet. Bridge part: not returned.");
  });
});

describe("the Payout panel and the loop", () => {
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
  it("leaves out figures the terms list already gives before a dispute, and fills them in after", () => {
    const before = loopSubs({ amount: "0.01 USDC", fee: "2.545 USDC", court: 8n, jurors: 3n });
    expect(before).toHaveLength(7);
    expect(before.slice(1, 4)).toEqual(["", "", ""]);
    const after = loopSubs({ amount: "0.01 USDC", fee: "2.545 USDC", court: 8n, jurors: 3n, caseNumber: 221n, disputed: true });
    expect(after.slice(0, 4)).toEqual(["0.01 USDC held", "you paid 2.545 USDC", "case 221, court 8", "3 jurors"]);
    // a dispute whose case is not open yet still names the court it goes to
    expect(loopSubs({ amount: "0.01 USDC", fee: null, court: 8n, jurors: 3n, disputed: true })[2]).toBe("Kleros court 8");
  });
});
