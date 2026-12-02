// The x402 home's words, rendered without a browser: each panel keeps to a headline and one short line, every fact a
// visitor decides on stays (price, time to dispute, dispute fee and that it is kept, jurors, USDC to hold with gas),
// and every state of a payment still shows in "Your payments" and the live feed. Covers the connected states the
// visitor server cannot show (it never connects a wallet).
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider, type DefaultTheme } from "styled-components";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Address, Hex } from "viem";
import type { KlerosX402DisputeProgress } from "kleros-x402-sdk";
import { X402 } from "../config";
import { rowState, type FeedEvent, type FeedRow, type PaymentRead, type RowRead } from "./feedModel";
import type { FeedData } from "./feedSource";
import { HomeHero } from "./HomeHero";
import type { ArcWallet, DemoParams, Feed, FeedItem } from "./hooks";
import { LiveFeed } from "./LiveFeed";
import { YourPayments } from "./YourPayments";

// The component library ships a bundle node cannot load: plain stand-ins render the same text.
vi.mock("@kleros/ui-components-library", () => {
  const Card = ({ children, ...rest }: { children?: React.ReactNode }) => <div {...rest}>{children}</div>;
  const Button = ({ text, ...rest }: { text: string; [k: string]: unknown }) => {
    const { isLoading: _l, small: _s, variant: _v, Icon: _i, ...dom } = rest;
    return <button {...(dom as object)}>{text}</button>;
  };
  return { Card, Button, darkTheme: {}, lightTheme: {} };
});

// The router's navigate hook warns that a layout effect does nothing on the server: true, and beside the point here.
const realError = console.error;
beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    if (!String(a[0]).includes("useLayoutEffect does nothing on the server")) realError(...a);
  });
});

const NOW = 1_800_000_000;
const H = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const ME = "0x4b077478F25649783598390c6e8F1989AF4ef36c" as Address;
const params: DemoParams = { windowSeconds: 3600, disputeCost: 2_545n * 10n ** 15n, jurors: 3n };

const ev = (name: FeedEvent["name"], hash: Hex, block: number, extra: Partial<FeedEvent> = {}): FeedEvent => ({
  name,
  paymentHash: hash,
  block: BigInt(block),
  logIndex: 0,
  ...extra,
});
const pay = (status: PaymentRead["status"], disputeWindowEnd = NOW + 1800): PaymentRead => ({
  status,
  disputeWindowEnd,
  authorizedAmount: 10_000n,
  payer: ME,
  receiver: X402.merchant,
  token: X402.usdc,
});
const progress = (step: KlerosX402DisputeProgress["step"], caseNumber?: bigint): KlerosX402DisputeProgress => ({
  disputeID: 2n,
  disputeHash: H(99),
  step,
  ...(caseNumber !== undefined && { caseNumber }),
});

/** One payment of the visitor's in each state a row can be in. */
function items(): FeedItem[] {
  const cases: [FeedEvent[], RowRead | undefined][] = [
    [[], undefined],
    [[], { error: "refused", now: NOW, eventCount: 0 }],
    [[], { payment: pay("Authorized"), now: NOW, eventCount: 0 }],
    [[], { payment: pay("Authorized", NOW - 10), now: NOW, eventCount: 0 }],
    [
      [ev("DisputeOpened", H(3), 1, { disputeID: 4n }), ev("DisputeCreationFailed", H(3), 2, { disputeID: 4n })],
      { payment: pay("Authorized"), now: NOW, eventCount: 2 },
    ],
    [[], { payment: pay("Disputed"), now: NOW, eventCount: 0, dispute: progress("case-open", 221n) }],
    [[], { payment: pay("Disputed"), now: NOW, eventCount: 0, dispute: progress("ruled", 223n) }],
    [[ev("PayerAccepted", H(7), 9)], { payment: pay("Captured"), now: NOW, eventCount: 1 }],
    [[ev("RulingExecuted", H(8), 9, { ruling: 1n })], { payment: pay("Voided"), now: NOW, eventCount: 1 }],
  ];
  return cases.map(([events, read], i) => {
    const row: FeedRow = { hash: H(i), seed: false, payer: ME, lastTime: NOW - 600, events };
    return { row, read, state: rowState(row, read, NOW), payer: ME, amount: read?.payment ? 10_000n : undefined, time: NOW - 600 };
  });
}

const data = (over: Partial<FeedData> = {}): FeedData => ({
  head: { number: 1n, timestamp: NOW },
  newestFrom: 0n,
  pages: 1,
  reachedStart: true,
  events: [],
  reads: {},
  logsError: null,
  ...over,
});

const feed = (over: Partial<Feed> = {}): Feed => ({
  data: data(),
  items: [],
  error: null,
  stale: false,
  olderBusy: false,
  olderError: null,
  retry: () => {},
  older: () => {},
  ...over,
});

const wallet = (over: Partial<ArcWallet> = {}): ArcWallet => ({
  connected: false,
  connecting: false,
  reconnecting: false,
  onArc: false,
  busy: false,
  error: null,
  connect: () => {},
  switchToArc: () => {},
  ...over,
});

const render = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <ThemeProvider theme={{} as DefaultTheme}>
      <MemoryRouter>{node}</MemoryRouter>
    </ThemeProvider>,
  );

/** The words a visitor reads: tags and the screen-reader-only text out. */
const text = (html: string) =>
  html
    .replace(/<span class="visually-hidden">[^<]*<\/span>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const words = (html: string) => text(html).split(" ").filter(Boolean).length;

describe("home hero", () => {
  it("says what the demo is in one line, then the facts to decide on, live", () => {
    const html = render(<HomeHero params={params} />);
    const t = text(html);
    expect(t).toContain("Pay with x402. If the file is wrong, Kleros Court decides.");
    for (const fact of ["0.01 USDC", "1 hour", "2.545 USDC", "Kleros jurors"]) expect(t).toContain(fact);
    expect(t).not.toContain("jurors on Arbitrum");
    expect(t).not.toContain("Not returned"); // the fee note lives on the buy page and in How it works
    expect(html).not.toContain('id="how-it-works"'); // the top bar's "How it works" opens a dialog now
    expect(words(html)).toBeLessThanOrEqual(60); // about 160 before the cut
  });

  it("never shows a made-up number: a grey line while loading, Not read when the read failed", () => {
    const loading = text(render(<HomeHero />));
    expect(loading).not.toMatch(/hour|2\.545|Not read/);
    expect(loading).toContain("0.01 USDC");
    const failed = text(render(<HomeHero paramsError />));
    expect(failed.match(/Not read/g)).toHaveLength(2);
  });
});

describe("your payments", () => {
  const props = (over: Partial<React.ComponentProps<typeof YourPayments>> = {}) => ({
    feed: feed(),
    wallet: wallet(),
    params,
    balance: { error: false },
    now: NOW,
    ...over,
  });

  it("first visit: three steps, the USDC to hold with the dispute and its gas, and a case to watch", () => {
    const court = items()[5];
    const html = render(<YourPayments {...props({ feed: feed({ items: [court] }) })} />);
    const t = text(html);
    expect(t).toContain("Start here");
    expect(t).toContain("About 2.59 USDC: 0.01 to buy, 2.545 to dispute, plus gas.");
    expect(t).toContain("Follow case 221 in court");
    expect(words(html)).toBeLessThanOrEqual(60);
  });

  it("connected, nothing bought: the window to check the file and the balance against the costs", () => {
    const html = render(
      <YourPayments {...props({ wallet: wallet({ connected: true, onArc: true, address: ME }), balance: { value: 5n * 10n ** 18n, error: false } })} />,
    );
    const t = text(html);
    expect(t).toContain("No payments from this wallet yet");
    expect(t).toContain("After you pay, you have 1 hour to check the file.");
    expect(t).toContain("You have 5.00 USDC. 0.01 to buy, 2.545 to dispute, plus gas.");
    expect(words(html)).toBeLessThanOrEqual(60);
  });

  it("connected with payments: every state keeps its pill and its own line", () => {
    const all = items();
    const html = render(<YourPayments {...props({ wallet: wallet({ connected: true, onArc: true, address: ME }), feed: feed({ items: all }) })} />);
    const t = text(html);
    for (const i of all) {
      expect(t).toContain(i.state.pill);
      expect(t).toContain(i.state.mine);
    }
    expect(new Set(all.map((i) => i.state.mine)).size).toBe(all.length);
    expect(t).toContain("In court · case 221");
    expect(t).toContain("The ruling of case 223 is on its way back to Arc.");
  });

  it("errors say what failed in a headline and one line", () => {
    const connected = wallet({ connected: true, onArc: true, address: ME });
    const logs = text(render(<YourPayments {...props({ wallet: connected, feed: feed({ data: data({ logsError: "x" }) }) })} />));
    expect(logs).toContain("Your payments did not load");
    expect(logs).toContain("Arc did not send the recent payments, so yours may be missing.");
    const unread = items()[1];
    const partial = text(render(<YourPayments {...props({ wallet: connected, feed: feed({ items: [{ ...unread, payer: undefined, row: { ...unread.row, payer: undefined } }] }) })} />));
    expect(partial).toContain("Some payments could not be read yet");
  });
});

describe("live feed", () => {
  it("every state shows, under a headline and one short line, with the form to open a payment by its ID", () => {
    const all = items();
    const html = render(<LiveFeed feed={feed({ items: all })} now={NOW} />);
    const t = text(html);
    expect(t).toContain("Live on the escrow");
    expect(t).toContain("Open any payment to follow its case.");
    for (const i of all.slice(0, 6)) expect(t).toContain(i.state.feed);
    expect(html).toContain('data-testid="open-payment"');
    expect(t).toContain("Open a payment by its ID");
  });
});
