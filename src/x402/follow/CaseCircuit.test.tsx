// The case circuit as markup: each bridge's strand links its message, the escrow sits where the bulb was, and the
// lightbulb's own circuit (no skin) still draws its bulb and its lane titles.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Circuit } from "../../components/Circuit";
import { previewModel } from "../../components/circuitModel";
import { caseCircuit } from "./caseCircuit";
import { CaseCircuit } from "./CaseCircuit";
import { CIRCUIT_FIXTURES } from "./dev/circuitFixtures";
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
