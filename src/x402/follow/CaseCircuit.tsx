import React from "react";
import { Circuit } from "../../components/Circuit";
import { BULB_AT, MID } from "../../components/circuitGeometry";
import { CHAINS, type CaseCircuitView, type EscrowView } from "./caseCircuit";

// The case as the Veashi switch's circuit, with the escrow where the switch draws its bulb: a padlock, shut while the
// escrow holds the money and open once it paid out, beside the amount and its state.

const TONE: Record<EscrowView["state"], string> = {
  held: "var(--purple-2)",
  disputed: "var(--purple-2)",
  paid: "var(--ok)",
  refunded: "var(--ok)",
  split: "var(--ok)",
};

/** The escrow's padlock, as tall as the bulb it replaces: the wires meet its shackle and the foot of its body. */
const EscrowMark: React.FC<{ escrow: EscrowView }> = ({ escrow }) => {
  const { cx } = BULB_AT;
  const open = escrow.state === "paid" || escrow.state === "refunded" || escrow.state === "split";
  const tone = TONE[escrow.state];
  const top = MID - 30; // the body's top edge
  // A shut shackle enters the body on both sides; an open one lifts its left leg out.
  const shackle = open
    ? `M${cx + 26} ${top} V${MID - 58} a26 26 0 0 0 -52 0 V${MID - 48}`
    : `M${cx - 26} ${top} V${MID - 58} a26 26 0 0 1 52 0 V${top}`;
  return (
    <g data-testid="escrow" data-state={escrow.state}>
      <g aria-hidden="true">
        <path d={shackle} fill="none" stroke={tone} strokeWidth={9} strokeLinecap="round" />
        <rect x={cx - 48} y={top} width={96} height={110} rx={14} fill="var(--surface-2)" stroke={tone} strokeWidth={2.5} />
        {open ? (
          <path
            d={`M${cx - 17} ${MID + 24} l11 11 l23 -24`}
            fill="none"
            stroke={tone}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <>
            <circle cx={cx} cy={MID + 16} r={8} fill={tone} />
            <rect x={cx - 3.5} y={MID + 18} width={7} height={22} rx={3} fill={tone} />
          </>
        )}
      </g>
      <text x={200} y={MID - 2} className="t-bulb" style={{ fill: tone }} data-testid="escrow-amount">
        {escrow.amount}
      </text>
      <text x={200} y={MID + 22} className="t-node" data-testid="escrow-label">
        {escrow.label}
      </text>
    </g>
  );
};

export const CaseCircuit: React.FC<{ view: CaseCircuitView }> = ({ view }) => (
  <Circuit
    model={view.model}
    names={CHAINS}
    label={view.label}
    skin={{
      centre: <EscrowMark escrow={view.escrow} />,
      lanes: view.lanes,
      desc: view.desc,
      nodes: view.nodes,
      strand: (leg, id) => view.strands[leg][id],
      waitMark: true,
    }}
  />
);
