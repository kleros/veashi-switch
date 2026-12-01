import React from "react";
import { Panel, PanelHead } from "../../components/ui";
import { caseCircuit } from "./caseCircuit";
import { CaseCircuit } from "./CaseCircuit";
import type { FollowRead } from "./model";

// Where the latest dispute is, as the Veashi switch's circuit (CaseCircuit): a headline and the circuit, nothing else.
// The circuit with one to four bridges is previewed in development at /x402/dev/circuit.

export const PathPanel: React.FC<{ read: FollowRead }> = ({ read }) => {
  const view = caseCircuit(read);
  if (!view) return null;
  return (
    <Panel aria-labelledby="x402-path-h" data-testid="x402-case-path">
      <PanelHead>
        <div>
          <h2 id="x402-path-h">{view.headline}</h2>
        </div>
      </PanelHead>
      <CaseCircuit view={view} />
    </Panel>
  );
};
