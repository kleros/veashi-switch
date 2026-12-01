import React from "react";
import styled from "styled-components";
import { Panel, PanelHead } from "../../../components/ui";
import { caseCircuit } from "../caseCircuit";
import { CaseCircuit } from "../CaseCircuit";
import { CIRCUIT_FIXTURES } from "./circuitFixtures";

// Development only: the case circuit with one to four bridges, before a route with more than one exists. Loaded behind
// import.meta.env.DEV (PathPanel's `?circuits`, or the /x402/dev/circuit route), so a build never includes it.

const Stack = styled.div`
  display: grid;
  gap: var(--gap-card);
`;

const CircuitPreview: React.FC = () => (
  <Stack data-testid="x402-circuit-preview">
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
