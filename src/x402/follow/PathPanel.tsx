import React, { Suspense } from "react";
import { Panel, PanelHead } from "../../components/ui";
import { caseCircuit } from "./caseCircuit";
import { CaseCircuit } from "./CaseCircuit";
import type { FollowRead } from "./model";

// Where the latest dispute is, as the Veashi switch's circuit (CaseCircuit): a headline and the circuit, nothing else.

// Development only: `?circuits` on a disputed payment's page adds the circuit with one to four bridges. The ternary
// leaves the import out of a build, where import.meta.env.DEV is false.
const CircuitPreview = import.meta.env.DEV ? React.lazy(() => import("./dev/CircuitPreview")) : null;
const previewAsked = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("circuits");

export const PathPanel: React.FC<{ read: FollowRead }> = ({ read }) => {
  const view = caseCircuit(read);
  if (!view) return null;
  return (
    <>
      <Panel aria-labelledby="x402-path-h" data-testid="x402-case-path">
        <PanelHead>
          <div>
            <h2 id="x402-path-h">{view.headline}</h2>
          </div>
        </PanelHead>
        <CaseCircuit view={view} />
      </Panel>
      {CircuitPreview && previewAsked() && (
        <Suspense fallback={null}>
          <CircuitPreview />
        </Suspense>
      )}
    </>
  );
};
