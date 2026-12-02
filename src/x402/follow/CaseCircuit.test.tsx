// The case circuit as markup: each bridge's strand links its message, the escrow sits where the bulb was, and the
// lightbulb's own circuit (no skin) still draws its bulb and its lane titles.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Circuit } from "../../components/Circuit";
import { previewModel } from "../../components/circuitModel";
import { caseCircuit, previewCircuit } from "./caseCircuit";
import { CaseCircuit } from "./CaseCircuit";
import { CIRCUIT_FIXTURES, GATEWAY_FIXTURES } from "./dev/circuitFixtures";
import { PathPanel } from "./PathPanel";
import { FIXTURES } from "./fixtures";

// The component library ships a bundle node cannot load: plain stand-ins render the same markup.
vi.mock("@kleros/ui-components-library", () => {
  const Card = ({ children, ...rest }: { children?: React.ReactNode }) => <div {...rest}>{children}</div>;
  const Button = ({ text, ...rest }: { text: string; [k: string]: unknown }) => {
    const { isLoading: _l, small: _s, variant: _v, Icon: _i, ...dom } = rest;
    return <button {...(dom as object)}>{text}</button>;
  };
  return { Card, Button, darkTheme: {}, lightTheme: {} };
});

// Circuit scrolls itself to its start in a layout effect, which a server render skips: true, and beside the point here.
beforeAll(() => {
  const error = console.error;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    if (!String(args[0]).includes("useLayoutEffect does nothing on the server")) error(...args);
  });
});

const render = (name: keyof typeof CIRCUIT_FIXTURES) => renderToStaticMarkup(<CaseCircuit view={caseCircuit(CIRCUIT_FIXTURES[name].read)!} />);

describe("CaseCircuit", () => {
  it("links each delivered or waiting bridge to its message, and marks a waiting one", () => {
    const html = render("three-two-met");
    for (const id of [0, 1, 2]) {
      expect(html).toContain(`data-testid="strand-link-dispute-${id}"`);
      expect(html).toContain(`data-testid="strand-link-ruling-${id}"`);
    }
    expect(html).toContain("https://testnet.axelarscan.io/gmp/0x");
    expect(html).toContain("https://testnet.layerzeroscan.com/tx/0x");
    expect(html).toContain('data-testid="wait-ruling-0"');
    expect(html).not.toContain('data-testid="wait-ruling-1"');
    expect(html).toContain("Axelar on the ruling leg: waiting. Open its message on Axelarscan");
  });

  it("draws the escrow in place of the bulb, with its amount and state", () => {
    const html = render("refunded");
    expect(html).toContain('data-testid="escrow" data-state="refunded"');
    expect(html).toContain(">0.01 USDC<");
    expect(html).toContain(">Refunded to the buyer<");
    expect(html).not.toContain("circuit-bulb");
    expect(html).toContain("Dispute · Arc Testnet → Arbitrum Sepolia");
    expect(html).toContain('data-testid="node-link-homeIn"');
  });

  it("lets a screen reader reach every link: the circuit is a group, each link named, each over a 24-unit hit area", () => {
    const html = render("three-two-met");
    expect(html).toMatch(/<svg[^>]*role="group"[^>]*data-testid="circuit"/);
    expect(html).toContain('aria-label="Dispute transaction on the Arc explorer"');
    expect(html).toContain('aria-label="Court case #221 on Kleros Court"');
    expect(html).toMatch(/data-testid="node-link-foreignOut"[^>]*><title>[^<]*<\/title><rect class="hit"[^>]*height="24"/);
    expect(html).toMatch(/data-testid="strand-link-dispute-0"><g[^>]*><title>[^<]*<\/title><rect class="hit"[^>]*height="24"/);
  });

  it("colours a bridge by which bridge it is, and one the page does not know in grey", () => {
    const html = render("not-opened");
    expect(html).toMatch(/data-testid="strand-dispute-0"[^>]*><path d="[^"]*" class="strand[^"]*" stroke="var\(--o-0\)"/);
    expect(html).toMatch(/data-testid="strand-dispute-4"[^>]*><path d="[^"]*" class="strand[^"]*" stroke="var\(--text-3\)"/);
  });

  it("draws the same case as stacked rows for a narrow panel: the escrow, each node, each leg's bridges with their links", () => {
    const html = render("three-two-met");
    expect(html).toContain('data-testid="case-stack"');
    const stack = html.slice(html.indexOf('data-testid="case-stack"'));
    for (const k of ["foreignOut", "homeIn", "court", "homeOut", "foreignIn"]) expect(stack).toContain(`data-testid="case-step-${k}"`);
    for (const id of [0, 1, 2]) {
      expect(stack).toContain(`data-testid="case-bridge-dispute-${id}"`);
      expect(stack).toContain(`data-testid="case-bridge-ruling-${id}"`);
    }
    // the way and the rule in body text, each bridge's state in words, its message linked once in the rows
    expect(stack).toContain("Dispute to Arbitrum · 2 of 3 must agree");
    expect(stack).toContain("Ruling back to Arc · 2 of 3 must agree");
    expect(stack).toMatch(/data-testid="case-bridge-ruling-0"[\s\S]*?waiting<\/span><\/li>/);
    expect(stack.match(/https:\/\/testnet\.axelarscan\.io\/gmp\//g)).toHaveLength(2);
    expect(stack).toContain('aria-label="Court case #221 on Kleros Court"');
  });

  it("draws the preview with no state anywhere: no node words, no bridge words, a schematic junction", () => {
    const html = renderToStaticMarkup(<CaseCircuit view={previewCircuit(GATEWAY_FIXTURES["arc-today"].gateway, "0.01 USDC")} />);
    expect(html).toContain('data-testid="strand-dispute-1" data-state="ready"');
    expect(html).toMatch(/data-testid="junction-dispute"[^>]*>[\s\S]*?>1<\/text>[\s\S]*?>needed<\/text>/);
    expect(html).toMatch(/stroke="var\(--o-2\)"/); // CCTP v2's colour, as on the payment page
    // neither leg is under way: both strands equally faint, not the top one brighter as on the lightbulb's preview
    const opacity = (leg: string) => html.match(new RegExp(`data-testid="strand-${leg}-1"[^>]*><path [^>]*opacity="([0-9.]+)"`))?.[1];
    expect(opacity("dispute")).toBeDefined();
    expect(opacity("dispute")).toBe(opacity("ruling"));
    const stack = html.slice(html.indexOf('data-testid="case-stack"'));
    expect(stack).toContain('data-testid="case-bridge-dispute-1"');
    expect(stack).toContain("Dispute to Arbitrum · 1 of 1 must agree");
    expect(stack).toContain("Ruling back to Arc · 1 of 1 must agree");
    expect(stack).not.toMatch(/not sent|not yet|in progress/);
    // each step's mark is a plain dot, with no ring state and no icon in it
    expect(stack.match(/class="step idle preview"/g)).toHaveLength(5);
    expect(stack).not.toMatch(/class="mark"[^>]*><svg/);
    expect(html).not.toContain("<a ");
  });

  it("names the failure's way back in the rows when the court could not open the case", () => {
    const html = render("not-opened");
    const stack = html.slice(html.indexOf('data-testid="case-stack"'));
    expect(stack).toContain("Failure back to Arc · ");
    expect(stack).not.toContain(" preview");
  });

  it("does not link a bridge on a leg not sent yet", () => {
    const html = render("one-waiting");
    expect(html).toContain('data-testid="strand-link-dispute-0"');
    expect(html).not.toContain('data-testid="strand-link-ruling-0"');
  });

  it("leaves the lightbulb's circuit as it was without a skin", () => {
    const names = { foreign: "Base Sepolia", home: "Arbitrum Sepolia" };
    const model = previewModel([{ id: 0, name: "CCIP", via: "", enabled: true, bridgingCostWei: 0n }], [0], 1, { kind: "disconnected" }, names);
    const html = renderToStaticMarkup(<Circuit model={model} names={names} label="Route" />);
    expect(html).toContain('data-testid="circuit-bulb"');
    expect(html).toContain("Request leg · Base Sepolia → Arbitrum Sepolia");
    expect(html).not.toContain("strand-link-");
    expect(html).not.toContain("node-link-");
    expect(html).not.toContain("wait-");
    expect(html).toMatch(/<svg[^>]*role="img"/);
    expect(html).not.toContain('class="hit"');
  });
});

describe("PathPanel", () => {
  it("shows a headline and the circuit for a disputed payment, nothing for one never disputed", () => {
    const html = renderToStaticMarkup(<PathPanel read={FIXTURES.ruled} />);
    expect(html).toContain(">Where the case is</h2>");
    expect(html).toContain('data-testid="circuit"');
    expect(renderToStaticMarkup(<PathPanel read={FIXTURES["window-open"]} />)).toBe("");
  });
});
