// "Where a dispute goes" on the buy page, before any dispute: the payment page's case circuit in its preview state
// (previewCircuit), one strand per bridge in the ForeignGateway's default selection, then every bridge on the gateway
// with what it does for a dispute opened now. Buyers cannot choose: the escrow's dispute takes the default selection
// (it calls the plain createDispute), and choosing would need another escrow. The page says so in plain words, without
// naming the gateway or its default.
import React from "react";
import styled from "styled-components";
import { LibButton } from "../../components/ui";
import { Loader } from "../../components/Loader";
import { cctpWait, defaultBridgeFacts, GATEWAY_BRIDGE_WORDS, gatewayBridgeRows, type GatewayBridges, type GatewayBridgeUse } from "../follow/bridges";
import { previewCircuit } from "../follow/caseCircuit";
import { CaseCircuit, KIND_COLOR } from "../follow/CaseCircuit";
import type { Load } from "./BuyPanel";
import { Section } from "./parts";

/** The bridges new disputes use first, then the others. */
const USE_ORDER: GatewayBridgeUse[] = ["default", "standby", "disabled"];

export const RoutePreview: React.FC<{
  /** The price, held in escrow while a dispute travels. */
  amount: string;
  bridges: Load<GatewayBridges>;
  onRetry(): void;
}> = ({ amount, bridges, onRetry }) => {
  const gateway = bridges.state === "ready" ? bridges.value : undefined;
  const view = previewCircuit(gateway, amount, bridges.state === "error");
  // Circle's wait on each crossing, when the default selection cannot agree without CCTP v2 (cctpWait says both or none).
  const facts = gateway && gateway.defaults.ids.length > 0 ? defaultBridgeFacts(gateway) : undefined;
  const out = cctpWait(facts, "arc");
  const back = cctpWait(facts, "arbitrum");
  return (
    <Section aria-labelledby="route-h" data-testid="route-preview">
      <header>
        <div>
          <h2 id="route-h">Where a dispute goes</h2>
          <p>No dispute: the merchant collects once the window closes.</p>
        </div>
      </header>
      <CaseCircuit view={view} />
      <Bridges data-testid="gateway-bridges" $two={!!(out && back)}>
        <div>
          <h3 id="gateway-bridges-h">Bridges between Arc and Arbitrum</h3>
          <div className="rows">
            {gateway ? (
              <ul aria-labelledby="gateway-bridges-h">
                {gatewayBridgeRows(gateway)
                  .sort((a, b) => USE_ORDER.indexOf(a.use) - USE_ORDER.indexOf(b.use))
                  .map((r) => (
                    <li key={r.id} data-testid={`gateway-bridge-${r.id}`} data-use={r.use}>
                      <span
                        className="dot"
                        style={r.use === "disabled" ? undefined : { background: KIND_COLOR[r.kind] }}
                        aria-hidden="true"
                      />
                      <span>
                        <b>{r.name}</b> <span className="use">{GATEWAY_BRIDGE_WORDS[r.use]}</span>
                      </span>
                    </li>
                  ))}
              </ul>
            ) : bridges.state === "error" ? (
              <p className="err-line" role="alert" data-testid="gateway-bridges-error">
                Arc did not answer, so the bridges are not shown: {bridges.message}{" "}
                <LibButton small variant="secondary" type="button" text="Read the bridges again" onClick={onRetry} />
              </p>
            ) : (
              <Loader label="Reading the bridges…" />
            )}
          </div>
          <p className="keeps">
            A dispute keeps the bridges it opened with until the ruling is back. You cannot pick them: this escrow always
            uses the ones for new disputes.
          </p>
        </div>
        {out && back && (
          <div data-testid="cctp-wait">
            <h3 id="cctp-wait-h">What CCTP v2 waits for</h3>
            <ul aria-labelledby="cctp-wait-h" className="waits">
              <li>
                <b>The dispute, to Arbitrum:</b> {out}.
              </li>
              <li>
                <b>The ruling, back to Arc:</b> {back}.
              </li>
            </ul>
          </div>
        )}
      </Bridges>
    </Section>
  );
};

/**
 * The gateway's bridges and how a dispute uses them, beside what CCTP v2 waits for when the default needs it: a tinted
 * box with a full border (the tint alone barely shows in the light theme), two columns on wide screens, stacked on a
 * phone.
 */
const Bridges = styled.div<{ $two: boolean }>`
  display: grid;
  grid-template-columns: ${({ $two }) => ($two ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)")};
  gap: 16px 32px;
  padding: 16px 20px;
  border: 1px solid var(--stroke);
  border-radius: var(--r-lg);
  background: var(--surface-2);
  h3 {
    margin-bottom: 8px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  /* a bridge's words wrap under its name, not under its dot */
  li {
    display: grid;
    grid-template-columns: 10px minmax(0, 1fr);
    column-gap: 10px;
    align-items: start;
    line-height: 1.45;
  }
  /* the list keeps the height of three bridges while it is read, so the box does not jump when they come */
  .rows {
    min-height: calc(3 * 1.45em + 12px);
  }
  .dot {
    width: 10px;
    height: 10px;
    margin-top: 0.4em;
    border-radius: 50%;
  }
  /* a bridge switched off: a hollow grey dot, not its colour */
  li[data-use="disabled"] .dot {
    border: 1.5px solid var(--text-3);
  }
  .use {
    margin-left: 4px;
    color: var(--text-2);
  }
  li[data-use="disabled"] b,
  li[data-use="disabled"] .use {
    color: var(--text-3);
  }
  .keeps {
    margin-top: 12px;
    color: var(--text-2);
  }
  .waits li {
    display: block;
    color: var(--text-2);
  }
  .waits b {
    color: var(--text);
    font-weight: 600;
  }
  .err-line {
    color: var(--err);
    font-size: var(--fs-sm);
    overflow-wrap: anywhere;
  }
  @media (max-width: 760px) {
    grid-template-columns: minmax(0, 1fr);
    padding: 14px 16px;
  }
`;
