import React, { useId, useLayoutEffect, useRef } from "react";
import styled from "styled-components";
import type { StageTx } from "../data";
import { Bulb, bulbCss } from "./Bulb";
import type { ChainNames, CircuitModel, LegModel, NodeKey, NodeState } from "./circuitModel";
import {
  ARROW_PATH,
  BULB_AT,
  circuitConnectors,
  JUNCTION_R,
  labelX,
  LEG_AT,
  MID,
  NODE_AT,
  NODE_H,
  NODE_W,
  strandArrowOpacity,
  strandLabel,
  strandOpacity,
  strandPath,
  strandY,
  travelOrder,
  type Connector,
  type LegName,
  type WireState,
} from "./circuitGeometry";
import { shortHash } from "./format";
import { txName } from "./trackModel";
import { Icon, IconButton } from "./ui";
import { useExplorer } from "./setup";
import { useCopy } from "./Toast";
import { oracleColor } from "../theme/tokens";

const Scroll = styled.div`
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
`;

const Controls = styled.div`
  display: none;
  align-items: center;
  gap: 8px;
  padding: 4px 12px 8px;
  p {
    flex: 1;
    font-size: var(--fs-sm);
    color: var(--text-2);
  }
  @media (max-width: 760px) {
    display: flex;
  }
`;

const Svg = styled.svg`
  display: block;
  width: 100%;
  min-width: 760px;
  height: auto;
  text {
    font-family: var(--font-ui);
    fill: var(--text-2);
  }
  .t-lane {
    font-size: 13px;
    fill: var(--text-3);
  }
  .t-node {
    font-size: 14px;
    font-weight: 600;
    fill: var(--text);
  }
  .t-call {
    font-size: 13px;
    fill: var(--text-2);
  }
  .t-strand {
    font-size: 12px;
    font-weight: 600;
  }
  .t-bulb {
    font-size: 22px;
    font-weight: 700;
  }
  .t-tx {
    cursor: copy;
    outline: none;
  }
  .t-tx text {
    font-family: var(--font-code);
    font-size: 13px;
    fill: var(--blue);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .t-tx:hover text {
    fill: var(--text);
  }
  .t-tx:focus-visible rect {
    stroke: var(--purple-2);
    stroke-width: 2;
  }
  .t-pending {
    font-size: 13px;
    fill: var(--text-3);
  }
  .t-tiny {
    font-size: 11px;
    fill: var(--text-2);
  }
  .t-junction {
    font-size: 15px;
    font-weight: 700;
    fill: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .node {
    fill: var(--surface-2);
    stroke: var(--stroke-strong);
    stroke-width: 1.5;
  }
  .node.done {
    stroke: var(--ok);
  }
  .node.active {
    stroke: var(--purple-2);
  }
  .node.fail {
    stroke: var(--err);
  }
  .wire {
    fill: none;
    stroke: var(--wire-idle);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .wire.live {
    stroke: var(--purple-2);
  }
  .wire.done {
    stroke: var(--ok);
  }
  .wire.fail {
    stroke: var(--err);
    stroke-dasharray: 4 5;
  }
  .strand {
    fill: none;
    stroke-width: 2.5;
    stroke-linecap: round;
    transition:
      opacity 0.4s var(--ease-out),
      stroke-width 0.3s;
  }
  .strand.off {
    stroke: var(--wire-idle) !important;
    stroke-dasharray: 3 6;
    stroke-width: 1.5;
  }
  .strand.pending {
    stroke-dasharray: 6 6;
  }
  .strand.fail {
    stroke-dasharray: 2 6;
  }
  /* The direction of travel: an open chevron on every connector, solid even where its wire is dashed. A wire's arrow
     takes the wire's state colour (idle: a stronger shade of the idle wire, so it reads at 3:1); a strand's arrow
     takes the strand's colour, set where it is drawn, at no less than ARROW_MIN_OPACITY. */
  .arrow {
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: opacity 0.4s var(--ease-out);
  }
  .arrow.idle {
    stroke: var(--arrow-idle);
  }
  .arrow.live {
    stroke: var(--purple-2);
  }
  .arrow.done {
    stroke: var(--ok);
  }
  .arrow.fail {
    stroke: var(--err);
  }
  /* High-contrast themes: the SVG keeps its own colours, so draw every arrow in the system's text colour (any CSS
     rule outranks a strand arrow's stroke and opacity attributes). */
  @media (forced-colors: active) {
    .arrow,
    .arrow.idle,
    .arrow.live,
    .arrow.done,
    .arrow.fail {
      stroke: CanvasText;
      opacity: 1;
    }
  }
  .pulse {
    fill: none;
    stroke-width: 3.5;
    stroke-linecap: round;
    stroke-dasharray: 18 400;
    animation: travel 1.6s linear infinite;
  }
  .junction {
    fill: var(--surface);
    stroke-width: 2;
  }
  @keyframes travel {
    from {
      stroke-dashoffset: 418;
    }
    to {
      stroke-dashoffset: 0;
    }
  }
  /* A page with links in its circuit (the x402 payment page's skin): node and strand links, each over a hit area at
     least 24 units tall that outlines on keyboard focus, as a transaction link does. */
  .t-link,
  .strand-link {
    outline: none;
  }
  .t-link:focus-visible .hit,
  .strand-link:focus-visible .hit {
    stroke: var(--purple-2);
    stroke-width: 2;
  }
  .t-link text {
    font-size: 13px;
    fill: var(--blue);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .t-link:hover text {
    fill: var(--text);
  }
  .strand-link text {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .strand-link:hover text {
    fill: var(--text) !important;
  }
  .wait-mark {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  ${bulbCss}
  @media (prefers-reduced-motion: reduce) {
    .pulse {
      animation: none;
      stroke-dasharray: none;
      opacity: 0.35;
    }
    .arrow {
      transition: none;
    }
  }
`;

const STATE_CLS: Record<WireState, string> = { idle: "idle", active: "live", done: "done", fail: "fail" };

const GLYPH: Record<Exclude<NodeState, "idle">, string> = {
  done: "M-3 0.5 l2.4 2.4 l4.2 -5",
  active: "M0 -3.2 V0 l2.2 1.6",
  fail: "M0 -3.4 V0.6 M0 3 v0.1",
};

const STATE_TEXT: Record<NodeState, string> = {
  idle: "not yet",
  active: "in progress",
  done: "done",
  fail: "paused",
};

/**
 * Another page drawing the same circuit (the x402 payment page): its centre in place of the bulb, its words and its
 * links. Without a skin the circuit is the lightbulb's, unchanged.
 */
export interface CircuitSkin {
  /** Drawn in place of the bulb and its two lines, in the circuit's units: the wires meet it at BULB_TOP and BULB_FOOT. */
  centre: React.ReactNode;
  /** The top and bottom lane titles. */
  lanes: [string, string];
  /** The circuit's description in words, in place of the order of travel. */
  desc: string;
  /**
   * A node's third line: a link (`aria` names its transaction and contains the label), or a note ("" for none). A node
   * left out shows the lightbulb's tx or state word.
   */
  nodes?: Partial<Record<NodeKey, { link?: { label: string; href: string; aria?: string }; note?: string }>>;
  /** A strand label's link to that bridge's message, and its words (tooltip and accessible name). */
  strand?: (leg: LegName, oracleId: number) => { href?: string; title: string } | undefined;
  /** Mark a waiting strand with a clock beside its name, besides the moving pulse. */
  waitMark?: boolean;
  /** A strand's colour by its oracle, in place of the lightbulb's colour by oracle ID. */
  color?: (oracleId: number) => string;
  /**
   * Draw a strand not sent yet as faint on the top leg as on the bottom one: for a preview, where neither leg is about
   * to go (the lightbulb's Request preview draws its top leg brighter, as the next to be sent).
   */
  evenReady?: boolean;
}

/** A strand's colour: the skin's, else the lightbulb's by oracle ID. */
const strandColor = (id: number, skin?: CircuitSkin) => skin?.color?.(id) ?? oracleColor(id);

/** A status dot that also carries a check, clock or alert mark, so state is never colour alone. */
const StatusDot: React.FC<{ x: number; y: number; state: NodeState }> = ({ x, y, state }) =>
  state === "idle" ? null : (
    <g transform={`translate(${x} ${y})`}>
      <circle
        r={8}
        stroke="var(--surface)"
        strokeWidth={2}
        fill={state === "done" ? "var(--ok)" : state === "fail" ? "var(--err)" : "var(--purple-2)"}
      />
      <path d={GLYPH[state]} fill="none" stroke="#fff" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );

const TxText: React.FC<{ x: number; y: number; tx: StageTx; nodeKey: NodeKey }> = ({ x, y, tx, nodeKey }) => {
  const copy = useCopy();
  const explorer = useExplorer(tx.chain);
  const go = () => (explorer ? window.open(explorer(tx.hash), "_blank", "noreferrer") : copy(tx.hash, "Transaction hash copied"));
  return (
    <g
      className="t-tx"
      role="button"
      tabIndex={0}
      aria-label={`${txName(tx)} transaction ${tx.hash}, ${explorer ? "open in the block explorer" : "copy"}`}
      data-testid={`node-tx-${nodeKey}`}
      data-hash={tx.hash}
      onClick={go}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      }}
    >
      <title>{`${txName(tx)}: ${tx.hash} (${explorer ? "click to open in the block explorer" : "click to copy; the local network has no explorer"})`}</title>
      <rect x={x - 4} y={y - 15} width={130} height={22} rx={3} fill="transparent" stroke="none" />
      <text x={x} y={y}>{`tx ${shortHash(tx.hash)}`}</text>
    </g>
  );
};

function Node({ k, model, skin }: { k: NodeKey; model: CircuitModel; skin?: CircuitSkin }) {
  const { x, y } = NODE_AT[k];
  const state = model.nodes[k];
  const tx = model.tx[k];
  const own = skin?.nodes?.[k];
  return (
    <g data-testid={`node-${k}`} data-state={state}>
      <rect x={x} y={y - NODE_H / 2} width={NODE_W} height={NODE_H} rx={4} className={`node ${state}`} />
      <text x={x + 12} y={y - 16} className="t-node">
        {model.titles[k]}
      </text>
      <text x={x + 12} y={y + 3} className="t-call">
        {model.sub[k].length > 22 ? `${model.sub[k].slice(0, 21)}…` : model.sub[k]}
      </text>
      {own?.link ? (
        <a
          className="t-link"
          href={own.link.href}
          target="_blank"
          rel="noreferrer"
          aria-label={own.link.aria}
          data-testid={`node-link-${k}`}
        >
          {own.link.aria && <title>{own.link.aria}</title>}
          <rect className="hit" x={x + 6} y={y + 11} width={NODE_W - 12} height={24} rx={3} fill="transparent" />
          <text x={x + 12} y={y + 27}>
            {own.link.label}
          </text>
        </a>
      ) : own?.note !== undefined ? (
        own.note && (
          <text x={x + 12} y={y + 27} className="t-pending">
            {own.note}
          </text>
        )
      ) : tx ? (
        <TxText x={x + 12} y={y + 27} tx={tx} nodeKey={k} />
      ) : model.schematic ? null : (
        <text x={x + 12} y={y + 27} className="t-pending">
          {STATE_TEXT[state]}
        </text>
      )}
      <StatusDot x={x + NODE_W} y={y - NODE_H / 2} state={state} />
    </g>
  );
}

/** A strand's label, as a link to its message when the skin gives one. */
const wrap = (own: { href?: string; title: string } | undefined, label: React.ReactElement, id: string) =>
  own?.href ? (
    <a className="strand-link" href={own.href} target="_blank" rel="noreferrer" aria-label={own.title} data-testid={`strand-link-${id}`}>
      {label}
    </a>
  ) : (
    label
  );

function Leg({ name, model, L, skin }: { name: LegName; model: CircuitModel; L: LegModel; skin?: CircuitSkin }) {
  const g = LEG_AT[name];
  const { y, jx, dir } = g;
  const n = model.oracles.length;
  const k = model.threshold;
  const total = model.selected.length;
  const met = L.attested >= k && total > 0;
  const jStroke =
    L.status === "fail"
      ? "var(--err)"
      : met
        ? "var(--ok)"
        : L.status === "live"
          ? "var(--purple-2)"
          : "var(--stroke-strong)";
  return (
    <g data-testid={`leg-${name}`} data-status={L.status}>
      {model.oracles.map((o, i) => {
        const oy = strandY(g, i, n);
        const selected = model.selected.includes(o.id);
        const st = selected ? (L.oracles[o.id] ?? "ready") : "off";
        const d = strandPath(g, oy);
        const color = strandColor(o.id, skin);
        const lx = labelX(g);
        const label = strandLabel(o.name);
        const tx = 9 + label.length * 7.4 + 6;
        const own = selected ? skin?.strand?.(name, o.id) : undefined;
        return (
          <g key={o.id} data-testid={`strand-${name}-${o.id}`} data-state={st}>
            <path
              d={d}
              className={`strand ${st}`}
              stroke={color}
              opacity={skin?.evenReady && st === "ready" ? strandOpacity("ready", "ruling", "ready") : strandOpacity(st, name, L.status)}
            />
            {st === "pending" && <path d={d} className="pulse" stroke={color} />}
            {wrap(
              own,
              <g transform={`translate(${lx} ${oy - 6})`}>
                {own ? <title>{own.title}</title> : label !== o.name && <title>{o.name}</title>}
                {own?.href && <rect className="hit" x={-8} y={-16} width={tx + 18} height={24} rx={3} fill="transparent" />}
                <circle cx={0} cy={-4} r={4} fill={selected ? color : "var(--wire-idle)"} />
                <text x={9} y={0} className="t-strand" style={{ fill: selected ? "var(--text-2)" : "var(--text-3)" }}>
                  {label}
                </text>
                {skin?.waitMark && st === "pending" && (
                  <g className="wait-mark" transform={`translate(${tx + 4} -4)`} data-testid={`wait-${name}-${o.id}`}>
                    <circle r={4.5} />
                    <path d="M0 -2.4 V0 l1.6 1.2" />
                  </g>
                )}
                {st === "attested" && (
                  <path
                    d={`M${tx} -4 l3 3 l6 -7`}
                    fill="none"
                    stroke="var(--ok)"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {st === "fail" && (
                  <path
                    d={`M${tx} -8 l7 7 M${tx + 7} -8 l-7 7`}
                    fill="none"
                    stroke="var(--err)"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                  />
                )}
              </g>,
              `${name}-${o.id}`,
            )}
          </g>
        );
      })}
      <g data-testid={`junction-${name}`} data-attested={L.attested} data-threshold={k}>
        <circle cx={jx} cy={y} r={JUNCTION_R} className="junction" stroke={jStroke} />
        {total > 0 ? (
          <>
            <text x={jx} y={y + 1} textAnchor="middle" className="t-junction">
              {model.schematic ? k : met ? "✓" : L.attested}
            </text>
            <text x={jx} y={y + 15} textAnchor="middle" className="t-tiny">
              {model.schematic ? "needed" : `of ${k}`}
            </text>
          </>
        ) : (
          <text x={jx} y={y + 5} textAnchor="middle" className="t-junction">
            –
          </text>
        )}
        {/* a skinned circuit keeps its top caption a little further from the next node, and sets the bottom one below
            the strands, clear of the node box at its left */}
        <text
          x={dir > 0 ? (skin ? jx - 8 : jx) : skin ? jx + 30 : jx + 24}
          y={dir > 0 ? y - 30 : skin ? y + 56 : y + 50}
          textAnchor={dir > 0 || skin ? "middle" : "end"}
          className="t-call"
        >
          {L.caption}
        </text>
      </g>
    </g>
  );
}

/** A connector's arrow: a wire's takes the wire's state colour, a strand's its oracle colour (red if it failed). */
function ArrowMark({ c, model, skin }: { c: Connector; model: CircuitModel; skin?: CircuitSkin }) {
  const { x, y, angle } = c.arrow;
  const common = {
    d: ARROW_PATH,
    transform: `translate(${+x.toFixed(2)} ${+y.toFixed(2)}) rotate(${+angle.toFixed(2)})`,
    "data-testid": `arrow-${c.id}`,
    "data-from": c.from,
    "data-to": c.to,
    "data-direction": c.heading,
  };
  if (c.kind === "wire") return <path {...common} className={`arrow ${STATE_CLS[c.state]}`} data-state={c.state} />;
  const L = c.leg === "dispute" ? model.dispute : model.ruling;
  const failed = c.strand === "fail";
  return (
    <path
      {...common}
      className={failed ? "arrow fail" : "arrow"}
      stroke={failed ? undefined : strandColor(c.oracle, skin)}
      opacity={strandArrowOpacity(c.strand, c.leg, L.status)}
      data-state={c.strand}
    />
  );
}

export const Circuit: React.FC<{ model: CircuitModel; names: ChainNames; label: string; skin?: CircuitSkin }> = ({
  model,
  names,
  label,
  skin,
}) => {
  const scroll = useRef<HTMLDivElement>(null);
  // The scroll opens on the bulb (the left edge); the arrows move along the circuit.
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = 0;
  }, []);
  const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const by = (dx: number) => scroll.current?.scrollBy({ left: dx, behavior: reduceMotion() ? "auto" : "smooth" });
  const connectors = circuitConnectors(model);
  // The arrows are decorative: the circuit's description says the order of travel in words; its name stays short.
  const descId = useId();
  const bulbColor =
    model.bulb === "on" ? "var(--bulb-on)" : model.bulb === "waiting" ? "var(--purple-2)" : model.bulb === "unknown" ? "var(--text-3)" : "var(--text-2)";
  return (
    <>
      <Controls>
        <p>Use the scroll buttons or swipe to follow the whole circuit.</p>
        <IconButton type="button" aria-label="Scroll the circuit left" onClick={() => by(-260)}>
          <Icon.left />
        </IconButton>
        <IconButton type="button" aria-label="Scroll the circuit right" onClick={() => by(260)}>
          <Icon.right />
        </IconButton>
      </Controls>
      <Scroll ref={scroll} data-testid="circuit-scroll" tabIndex={0} role="region" aria-label="Circuit, scrolls sideways">
        {/* A skinned circuit holds links: as a group (not an image, whose children are presentational) a screen reader
            reaches each one by its name. */}
        <Svg
          viewBox="0 0 1000 380"
          role={skin ? "group" : "img"}
          aria-label={label}
          aria-describedby={descId}
          data-testid="circuit"
        >
          <desc id={descId}>{skin ? skin.desc : travelOrder(model)}</desc>
          {/* with three or more strands a skinned circuit lifts its top lane title, clear of the top strand's label */}
          <text x={180} y={skin && model.oracles.length >= 3 ? 22 : 32} className="t-lane">
            {skin ? skin.lanes[0] : `Request leg · ${names.foreign} → ${names.home}`}
          </text>
          {/* the bottom lane runs right to left: its title's arrow points the way its arrows do */}
          <text x={180} y={368} className="t-lane">{skin ? skin.lanes[1] : `Decision leg · ${names.foreign} ← ${names.home}`}</text>
          {connectors.map(
            (c) =>
              c.kind === "wire" && (
                <path
                  key={c.id}
                  d={c.d}
                  className={`wire ${STATE_CLS[c.state]}`}
                  data-testid={`wire-${c.id}`}
                  data-from={c.from}
                  data-to={c.to}
                />
              ),
          )}
          <Node k="foreignOut" model={model} skin={skin} />
          <Node k="homeIn" model={model} skin={skin} />
          <Node k="court" model={model} skin={skin} />
          <Node k="homeOut" model={model} skin={skin} />
          <Node k="foreignIn" model={model} skin={skin} />
          <Leg name="dispute" model={model} L={model.dispute} skin={skin} />
          <Leg name="ruling" model={model} L={model.ruling} skin={skin} />
          <g aria-hidden="true">
            {connectors.map((c) => (
              <ArrowMark key={c.id} c={c} model={model} skin={skin} />
            ))}
          </g>
          {skin ? (
            skin.centre
          ) : (
            <>
              <Bulb cx={BULB_AT.cx} cy={BULB_AT.cy} state={model.bulb} testId="circuit-bulb" />
              <text x={200} y={MID - 2} className="t-bulb" style={{ fill: bulbColor }} data-testid="bulb-label">
                {model.bulbLabel[0]}
              </text>
              <text x={200} y={MID + 20} className="t-call">
                {model.bulbLabel[1]}
              </text>
            </>
          )}
        </Svg>
      </Scroll>
    </>
  );
};
