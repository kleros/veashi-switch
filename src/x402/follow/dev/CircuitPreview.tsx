import React from "react";
import styled from "styled-components";
import { Panel, PanelHead } from "../../../components/ui";
import { caseCircuit, previewCircuit } from "../caseCircuit";
import { CaseCircuit } from "../CaseCircuit";
import { CIRCUIT_FIXTURES, GATEWAY_FIXTURES } from "./circuitFixtures";

// Development only: the buy page's preview before any dispute, and the case circuit with one to four bridges, before a
// route with more than one exists. Loaded behind import.meta.env.DEV (the /x402/dev/circuit route in App.tsx), so a
// build never includes it.

const Stack = styled.div`
  display: grid;
  gap: var(--gap-card);
`;

const CircuitPreview: React.FC = () => (
  <Stack data-testid="x402-circuit-preview">
    {Object.entries(GATEWAY_FIXTURES).map(([name, f]) => (
      <Panel key={name} aria-labelledby={`circuit-${name}`} data-testid={`circuit-preview-${name}`}>
        <PanelHead>
          <div>
            <h2 id={`circuit-${name}`}>{f.title}</h2>
            <p>Sample data, development preview</p>
          </div>
        </PanelHead>
        <CaseCircuit view={previewCircuit(f.gateway, "0.01 USDC")} />
      </Panel>
    ))}
    {Object.entries(CIRCUIT_FIXTURES).map(([name, f]) => {
      const view = caseCircuit(f.read);
      return (
        view && (
          <Panel key={name} aria-labelledby={`circuit-${name}`} data-testid={`circuit-preview-${name}`}>
            <PanelHead>
              <div>
                <h2 id={`circuit-${name}`}>{f.title}</h2>
                <p>Sample data, development preview</p>
              </div>
            </PanelHead>
            <CaseCircuit view={view} />
          </Panel>
        )
      );
    })}
  </Stack>
);

export default CircuitPreview;
