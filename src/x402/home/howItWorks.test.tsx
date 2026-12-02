// The x402 "How it works" dialog: the explanations the pages moved out are all here, once each, grouped by topic, with
// the live figures once read and none made up before; the facts that now live only here (the fee is kept, the bridge
// part is not refunded, several bridges with k of n) stay. The lightbulb's dialog keeps its own DOM on the shared shell.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider, type DefaultTheme } from "styled-components";
import { describe, expect, it, vi } from "vitest";
import { HelpDialog } from "../../components/HelpDialog";
import type { DemoParams } from "./hooks";
import { GuideBody, guide, HowItWorks } from "./HowItWorks";

// The component library ships a bundle node cannot load: plain stand-ins render the same text.
vi.mock("@kleros/ui-components-library", () => {
  const Card = ({ children, ...rest }: { children?: React.ReactNode }) => <div {...rest}>{children}</div>;
  const Button = ({ text, ...rest }: { text: string; [k: string]: unknown }) => {
    const { isLoading: _l, small: _s, variant: _v, Icon: _i, ...dom } = rest;
    return <button {...(dom as object)}>{text}</button>;
  };
  return { Card, Button, darkTheme: {}, lightTheme: {} };
});

const params: DemoParams = { windowSeconds: 3600, disputeCost: 2_545n * 10n ** 15n, jurors: 3n };
const render = (node: React.ReactElement) => renderToStaticMarkup(<ThemeProvider theme={{} as DefaultTheme}>{node}</ThemeProvider>);
const all = (p?: DemoParams) => {
  const g = guide(p);
  return [...g.steps.map((s) => `${s.title} ${s.text}`), ...g.sections.flatMap((s) => s.items.map((i) => [i.title, i.text, ...(i.list ?? [])].join(" ")))].join(" ");
};

describe("x402 How it works", () => {
  it("groups the answers by topic: buying, disputes, bridges and crossings, fees", () => {
    expect(guide(params).sections.map((s) => s.title)).toEqual(["Buying", "Disputes", "Bridges and crossings", "Fees"]);
  });

  it("names each answer once, and keeps each one short", () => {
    const items = guide(params).sections.flatMap((s) => s.items);
    expect(new Set(items.map((i) => i.title)).size).toBe(items.length);
    for (const i of items) expect(i.text.split(/\s+/).length, i.title).toBeLessThanOrEqual(70);
  });

  it("shows the live price, window, fee, jurors and gas once read", () => {
    const t = all(params);
    for (const fact of ["0.01 USDC", "1 hour to dispute", "2.545 USDC", "3 jurors of Kleros Court", "up to 0.03 USDC"]) expect(t).toContain(fact);
  });

  it("never makes a figure up before the read", () => {
    const t = all();
    expect(t).not.toMatch(/2\.545|1 hour|3 jurors/);
    expect(t).toContain("You have a set time to dispute.");
    expect(t).toContain("0.01 USDC"); // the price is the config's, not a read
  });

  it("keeps the facts the pages no longer say", () => {
    const t = all(params);
    expect(t).toContain("It is not returned, even if you win: a limit of this testnet demo.");
    expect(t).toContain("The bridge part is not returned.");
    expect(t).toMatch(/A route can use one bridge or several/);
    expect(t).toMatch(/k of n must agree/);
    expect(t).toContain("Circle signs a message from Arc within a minute, but one from Arbitrum only after about 20 minutes");
    expect(t).not.toMatch(/each way/);
    expect(t).not.toMatch(/much longer than the trip out/);
    expect(t).toMatch(/how many must deliver, for example 2 of 3/);
    // the buy page draws the bridges and offers no choice of them: the guide says so too
    expect(t).toContain("A dispute keeps the bridges it opened with; a buyer cannot pick them.");
    expect(t).toContain("On the buy page and a payment's page, the top lane carries the dispute");
    for (const site of ["Axelarscan", "LayerZero Scan", "the CCIP explorer", "CCTP v2 has no public explorer"]) expect(t).toContain(site);
    expect(t).toContain("There the buyer is called the payer.");
  });

  it("uses no em dash", () => {
    expect(all(params)).not.toMatch(/—/);
  });

  it("renders the four steps in view and each answer folded under its title", () => {
    const html = render(<GuideBody params={params} />);
    expect(html).toContain('data-testid="x402-help-steps"');
    const folded = guide(params).sections.reduce((n, s) => n + s.items.length, 0);
    expect(html.match(/<details>/g)).toHaveLength(folded);
    expect(html).not.toMatch(/<details open/);
  });

  it("reads nothing while closed, and shows the words without figures outside the query provider", () => {
    const closed = render(<HowItWorks open={false} onClose={() => {}} />);
    expect(closed).toContain('data-testid="x402-help-dialog"');
    expect(closed).toContain("How the x402 escrow works");
    expect(closed).not.toContain("x402-help-steps");
    const open = render(<HowItWorks open onClose={() => {}} />);
    expect(open).toContain("x402-help-steps");
    expect(open).not.toMatch(/2\.545/);
  });

  it("leaves the lightbulb's dialog as it was on the shared shell", () => {
    const html = render(<HelpDialog open={false} onClose={() => {}} names={{ foreign: "Arc Testnet", home: "Arbitrum Sepolia", testnet: true }} />);
    for (const id of ['data-testid="help-dialog"', 'aria-labelledby="help-h"', 'id="help-h"', 'data-testid="help-stages"', 'data-testid="help-terms"'])
      expect(html).toContain(id);
    expect(html).toContain("How a switch request works");
  });
});
