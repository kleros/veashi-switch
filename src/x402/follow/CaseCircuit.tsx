import React from "react";
import styled from "styled-components";
import { Circuit } from "../../components/Circuit";
import { BULB_AT, MID } from "../../components/circuitGeometry";
import type { NodeKey, NodeState } from "../../components/circuitModel";
import { Icon } from "../../components/ui";
import type { BridgeKind } from "./bridges";
import { CHAINS, type CaseCircuitView, type CaseLeg, type CaseStrand, type EscrowView } from "./caseCircuit";

// The case as the Veashi switch's circuit, with the escrow where the switch draws its bulb: a padlock, shut while the
// escrow holds the money and open once it paid out, beside the amount and its state. Where the panel is too narrow for
// the circuit without scrolling it sideways (a phone), the same view is drawn as stacked rows instead: the escrow, then
// each node and each leg's bridges in the order the case travels. One of the two is shown at a time (a media
// query), so a screen reader reads one, with every link once. The buy page also draws it before any dispute
// (previewCircuit): the gateway's default bridges, nothing in progress, no states in the rows, and a plain dot for each
// step's mark.

const TONE: Record<EscrowView["state"], string> = {
  held: "var(--purple-2)",
  disputed: "var(--purple-2)",
  paid: "var(--ok)",
  refunded: "var(--ok)",
  split: "var(--ok)",
};

/** A bridge's colour, by which bridge it is; one the page does not know is grey, a colour no known bridge uses. */
export const KIND_COLOR: Record<BridgeKind, string> = {
  axelar: "var(--o-0)",
  layerzero: "var(--o-1)",
  cctp: "var(--o-2)",
  ccip: "var(--o-3)",
  other: "var(--text-3)",
};

const isOpen = (escrow: EscrowView) => escrow.state === "paid" || escrow.state === "refunded" || escrow.state === "split";

/** The escrow's padlock, as tall as the bulb it replaces: the wires meet its shackle and the foot of its body. */
const EscrowMark: React.FC<{ escrow: EscrowView }> = ({ escrow }) => {
  const { cx } = BULB_AT;
  const open = isOpen(escrow);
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

/** The padlock again, small, for the stacked rows. */
const SmallLock: React.FC<{ escrow: EscrowView }> = ({ escrow }) => {
  const tone = TONE[escrow.state];
  return (
    <svg viewBox="0 0 40 48" width={34} height={41} aria-hidden="true" className="lock">
      <path
        d={isOpen(escrow) ? "M29 20 V11 a9 9 0 0 0 -18 0 V14" : "M11 20 V11 a9 9 0 0 1 18 0 V20"}
        fill="none"
        stroke={tone}
        strokeWidth={4}
        strokeLinecap="round"
      />
      <rect x={4} y={20} width={32} height={25} rx={5} fill="var(--surface-2)" stroke={tone} strokeWidth={2} />
      {isOpen(escrow) ? (
        <path d="M13 32 l5 5 l9 -10" fill="none" stroke={tone} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <>
          <circle cx={20} cy={30} r={3.5} fill={tone} />
          <rect x={18.5} y={31} width={3} height={8} rx={1.5} fill={tone} />
        </>
      )}
    </svg>
  );
};

const Wrap = styled.div`
  .narrow {
    display: none;
  }
  /* At this width the panel holds less than about 880 px: the circuit (drawn at least 760 wide) would shrink its labels
     and then scroll sideways. (A container query would say it directly; styled-components 5 cannot write one.) */
  @media (max-width: 960px) {
    .wide {
      display: none;
    }
    .narrow {
      display: grid;
    }
  }
`;

const Stack = styled.div`
  gap: 12px;
  .escrow {
    display: flex;
    align-items: center;
    gap: 14px;
    padding-bottom: 4px;
  }
  .escrow .amount {
    font-size: var(--fs-xl);
    font-weight: 700;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }
  .escrow .label {
    font-weight: 600;
  }
  ol,
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .steps {
    display: grid;
    gap: 8px;
  }
  .step {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) auto;
    gap: 2px 12px;
    align-items: center;
    min-height: 44px;
  }
  .step .mark {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: #fff;
    border: 2px solid var(--stroke-strong);
  }
  .step .mark svg {
    width: 13px;
    height: 13px;
  }
  .step.done .mark {
    background: var(--ok);
    border-color: var(--ok);
  }
  .step.active .mark {
    background: var(--purple-2);
    border-color: var(--purple-2);
  }
  .step.fail .mark {
    background: var(--err);
    border-color: var(--err);
  }
  /* In a preview nothing has a state: a small solid dot per step, read as a route and not as a ring to tap. */
  .step.preview .mark {
    width: 10px;
    height: 10px;
    justify-self: center;
    border: none;
    background: var(--text-3);
  }
  .step b {
    display: block;
    font-weight: 600;
  }
  .step .sub,
  .step .note {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  .step a,
  .bridge a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    font-weight: 600;
    white-space: nowrap;
  }
  .step a svg,
  .bridge a svg {
    width: 12px;
    height: 12px;
    flex: none;
  }
  .step > :last-child:not(.what) {
    justify-self: end;
    text-align: right;
  }
  /* A leg's bridges, between the node that sends and the node that receives: a dashed box, as the crossing is drawn. */
  .leg {
    margin-left: 34px;
    padding: 8px 12px;
    border: 1px dashed var(--stroke-strong);
    border-radius: var(--r);
    display: grid;
    gap: 4px;
  }
  .leg .rule {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  .bridge {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 10px;
    min-height: 28px;
  }
  .bridge .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex: none;
  }
  .bridge .word {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  .bridge .word svg {
    width: 14px;
    height: 14px;
  }
  .bridge[data-word="delivered"] .word svg {
    color: var(--ok);
  }
`;

const MARK: Record<NodeState, React.ReactNode> = {
  done: <Icon.check />,
  active: <Icon.clock />,
  fail: <Icon.alert />,
  idle: null,
};

/** What a node's state is called for a screen reader, before its title; and its third line when it has no other. */
const STATE_WORD: Record<NodeState, string> = { done: "done", active: "in progress", fail: "stopped", idle: "not yet" };

const ORDER: (NodeKey | "dispute" | "ruling")[] = ["foreignOut", "dispute", "homeIn", "court", "homeOut", "ruling", "foreignIn"];

/** A bridge on a leg; in a preview, its name alone. */
const BridgeRow: React.FC<{ s: CaseStrand; leg: "dispute" | "ruling"; title?: string; preview?: boolean }> = ({ s, leg, title, preview }) => (
  <li className="bridge" data-word={preview ? undefined : s.word} data-testid={`case-bridge-${leg}-${s.id}`}>
    <span className="dot" style={{ background: KIND_COLOR[s.kind] }} aria-hidden="true" />
    {s.link ? (
      <a href={s.link.href} target="_blank" rel="noreferrer" aria-label={title}>
        {s.name}
        <Icon.external />
      </a>
    ) : (
      <span>{s.name}</span>
    )}
    {!preview && (
      <span className="word">
        {s.word === "delivered" ? <Icon.check aria-hidden="true" /> : s.word === "waiting" ? <Icon.clock aria-hidden="true" /> : null}
        {s.word}
      </span>
    )}
  </li>
);

/** The case as rows, for a panel too narrow for the circuit. */
const CaseStack: React.FC<{ view: CaseCircuitView }> = ({ view }) => {
  const { model } = view;
  // Which way each leg goes, as the wide circuit's lane titles say (the rows have no lanes), with short chain names:
  // the steps around it name them in full.
  const way = { dispute: "Dispute to Arbitrum", ruling: `${view.failure ? "Failure" : "Ruling"} back to Arc` };
  const legRow = (leg: "dispute" | "ruling") => {
    const L: CaseLeg = view[leg];
    return (
      <li key={leg} className="leg" data-testid={`case-leg-${leg}`} data-status={model[leg].status}>
        <p className="rule">{`${way[leg]} · ${model[leg].caption}`}</p>
        {L.strands.length > 0 && (
          <ul>
            {L.strands.map((s) => (
              <BridgeRow key={s.id} s={s} leg={leg} title={view.strands[leg][s.id]?.title} preview={view.preview} />
            ))}
          </ul>
        )}
      </li>
    );
  };
  const stepRow = (k: NodeKey) => {
    const state = model.nodes[k];
    const own = view.nodes[k];
    return (
      <li key={k} className={`step ${state}${view.preview ? " preview" : ""}`} data-testid={`case-step-${k}`} data-state={state}>
        <span className="mark" aria-hidden="true">
          {view.preview ? null : MARK[state]}
        </span>
        <span className="what">
          {!view.preview && <span className="visually-hidden">{`${STATE_WORD[state]}: `}</span>}
          <b>{model.titles[k]}</b>
          <span className="sub">{model.sub[k]}</span>
        </span>
        {own?.link ? (
          <a href={own.link.href} target="_blank" rel="noreferrer" aria-label={own.link.aria}>
            {own.link.label}
            <Icon.external />
          </a>
        ) : own?.note !== undefined ? (
          own.note && <span className="note">{own.note}</span>
        ) : (
          <span className="note">{STATE_WORD[state]}</span>
        )}
      </li>
    );
  };
  return (
    <Stack className="narrow" data-testid="case-stack">
      <div className="escrow" data-state={view.escrow.state}>
        <SmallLock escrow={view.escrow} />
        <div>
          <p className="amount" style={{ color: TONE[view.escrow.state] }}>
            {view.escrow.amount}
          </p>
          <p className="label">{view.escrow.label}</p>
        </div>
      </div>
      <ol className="steps" aria-label={view.label}>
        {ORDER.map((k) => (k === "dispute" || k === "ruling" ? legRow(k) : stepRow(k)))}
      </ol>
    </Stack>
  );
};

export const CaseCircuit: React.FC<{ view: CaseCircuitView }> = ({ view }) => {
  const kinds = new Map(view.dispute.strands.map((s) => [s.id, s.kind]));
  return (
    <Wrap>
      <div className="wide">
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
            color: (id) => KIND_COLOR[kinds.get(id) ?? "other"],
            evenReady: view.preview,
          }}
        />
      </div>
      <CaseStack view={view} />
    </Wrap>
  );
};
