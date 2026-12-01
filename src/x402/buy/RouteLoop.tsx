// The loop a disputed payment travels: on Arc it is paid and disputed, crosses to Arbitrum Sepolia over its route's
// bridges, the court rules, and the ruling comes back to Arc where the money moves. Laid out as the design board's two chain panels
// on wide screens (a U: out along the top, down through the jurors, back along the bottom) and as a vertical list on
// phones. Either one is in the page at a time (CSS), so a screen reader reads one list in loop order.
// One line per leg, labelled "over bridges": it names no bridge, as a route can have several (Axelar, LayerZero,
// CCTP v2, CCIP) and a dispute names its own; the payment page's case circuit draws each one.
import React from "react";
import styled, { css } from "styled-components";
import { Icon } from "../../components/ui";
import { LOOP, type LoopProgress } from "./model";

export type NodeState = "done" | "now" | "todo" | "failed" | "plain";

export function nodeState(i: number, progress: LoopProgress | null): NodeState {
  if (!progress) return "plain";
  if (progress.failed === i) return "failed";
  if (progress.current === i) return "now";
  return i < progress.done ? "done" : "todo";
}

const AREA = ["pay", "sent", "court", "jurors", "back", "arrives", "money"] as const;

const STATE_TEXT: Record<NodeState, string> = { done: "done", now: "now", todo: "to come", failed: "stopped here", plain: "" };

export const RouteLoop: React.FC<{
  /** Under each node: the live figure for it ("0.01 USDC held"). */
  subs: string[];
  /** Where a dispute is; null for the preview, where nothing has happened. */
  progress: LoopProgress | null;
}> = ({ subs, progress }) => {
  const states = LOOP.map((_, i) => nodeState(i, progress));
  const label = (i: number) => (states[i] === "plain" ? "" : `, ${STATE_TEXT[states[i]]}`);
  // a node without a figure says its title alone, never "Title: "
  const name = (i: number) => (subs[i] ? `${LOOP[i].title}: ${subs[i]}` : LOOP[i].title) + label(i);
  return (
    <>
      <Wide data-testid="route-loop">
        <div className="chain arc" aria-hidden="true">
          <span>Arc Testnet</span>
        </div>
        <div className="chain arb" aria-hidden="true">
          <span>Arbitrum Sepolia</span>
        </div>
        <ol>
          {LOOP.map((n, i) => (
            <Node key={n.id} $state={states[i]} style={{ gridArea: AREA[i] }} aria-label={name(i)}>
              <Mark state={states[i]} />
              <span>
                <b>{n.title}</b>
                {subs[i] && <small>{subs[i]}</small>}
              </span>
            </Node>
          ))}
        </ol>
        <i className="line g1" aria-hidden="true" data-done={states[1] === "done" || states[1] === "now" || undefined} />
        <i className="line ax1 dashed" aria-hidden="true" />
        <span className="axelar top" aria-hidden="true">
          over bridges
        </span>
        <i className="corner down" aria-hidden="true" />
        <i className="corner left" aria-hidden="true" />
        <i className="line ax2 dashed back" aria-hidden="true" />
        <span className="axelar bottom" aria-hidden="true">
          over bridges
        </span>
        <i className="line g4 back" aria-hidden="true" />
      </Wide>
      <Narrow data-testid="route-list">
        {LOOP.map((n, i) => (
          <React.Fragment key={n.id}>
            {(i === 2 || i === 5) && (
              <li className="axelar" aria-hidden="true">
                over bridges
              </li>
            )}
            <Node $state={states[i]} aria-label={name(i)}>
              <Mark state={states[i]} />
              <span>
                <b>{n.title}</b>
                {subs[i] && <small>{subs[i]}</small>}
              </span>
              <em>{n.chain === "arc" ? "Arc" : "Arbitrum"}</em>
            </Node>
          </React.Fragment>
        ))}
      </Narrow>
    </>
  );
};

const Mark: React.FC<{ state: NodeState }> = ({ state }) =>
  state === "done" ? (
    <span className="mark" aria-hidden="true">
      <Icon.check />
    </span>
  ) : state === "failed" ? (
    <span className="mark" aria-hidden="true">
      <Icon.close />
    </span>
  ) : state === "now" ? (
    <span className="mark" aria-hidden="true">
      <Icon.clock />
    </span>
  ) : null;

const Node = styled.li<{ $state: NodeState }>`
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 68px;
  padding: 10px 14px;
  background: var(--surface);
  border: 1px solid var(--stroke-strong);
  border-radius: var(--r);
  line-height: 1.35;
  b {
    display: block;
    font-weight: 600;
  }
  small {
    display: block;
    font-size: var(--fs-sm);
    color: var(--text-3);
    margin-top: 2px;
  }
  .mark {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
  }
  .mark svg {
    width: 15px;
    height: 15px;
  }
  ${({ $state }) =>
    $state === "done"
      ? css`
          border-color: color-mix(in srgb, var(--ok) 60%, transparent);
          .mark {
            color: var(--ok);
            background: var(--ok-bg);
          }
        `
      : $state === "now"
        ? css`
            border: 2px solid var(--purple-2);
            padding: 9px 13px;
            background: var(--tint);
            .mark {
              color: var(--on-accent);
              background: var(--purple);
            }
            small {
              color: var(--text-2);
            }
          `
        : $state === "failed"
          ? css`
              border-color: var(--err);
              .mark {
                color: var(--err);
                background: var(--err-bg);
              }
            `
          : $state === "todo"
            ? css`
                color: var(--text-2);
              `
            : css``}
`;

/* The wide layout. Four node columns, with gaps for the arrows; Arbitrum's second column holds only the jurors. */
const Wide = styled.div`
  --row-gap: 28px;
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 56px minmax(0, 1fr) 120px minmax(0, 1fr) 56px minmax(0, 1fr);
  grid-template-rows: 28px auto auto auto;
  grid-template-areas:
    "l1 l1 l1 . l2 l2 l2"
    "pay g1 sent ax1 court g2 c1"
    ". . . . . . jurors"
    "money g4 arrives ax2 back g3 c2";
  row-gap: var(--row-gap);
  padding: 16px 20px 24px;
  ol {
    display: contents;
    list-style: none;
  }
  .chain {
    grid-row: 1 / -1;
    margin: -16px -20px -24px;
    padding: 14px 20px;
    border-radius: var(--r-lg);
    background: var(--surface-2);
    font-size: var(--fs-sm);
    color: var(--text-2);
    font-weight: 600;
  }
  .chain.arc {
    grid-column: 1 / 4;
  }
  .chain.arb {
    grid-column: 5 / 8;
  }
  .line {
    align-self: center;
    height: 0;
    border-top: 2px solid var(--arrow-idle);
    position: relative;
    margin: 0 6px;
  }
  .line.dashed {
    border-top-style: dashed;
    margin: 0 10px;
  }
  /* arrowheads: forward lines point right, the way back points left */
  .line::after {
    content: "";
    position: absolute;
    top: -6px;
    right: -2px;
    border: 5px solid transparent;
    border-left: 8px solid var(--arrow-idle);
    border-right: 0;
  }
  .line.back::after {
    right: auto;
    left: -2px;
    border-left: 0;
    border-right: 8px solid var(--arrow-idle);
  }
  .g1 {
    grid-area: g1;
  }
  .ax1 {
    grid-area: ax1;
  }
  .ax2 {
    grid-area: ax2;
  }
  .g4 {
    grid-area: g4;
  }
  .axelar {
    font-size: var(--fs-sm);
    color: var(--text-2);
    text-align: center;
    white-space: nowrap;
  }
  .axelar.top {
    grid-area: ax1;
    align-self: start;
    margin-top: -2px;
  }
  .axelar.bottom {
    grid-area: ax2;
    align-self: end;
    margin-bottom: -2px;
  }
  /* Court -> jurors and jurors -> ruling sent: each is ONE bordered box spanning the gap column and the jurors' column,
     so the line and its bend are a single stroke with no joint. It starts 6px right of the court node and its right edge
     sits on the middle of the jurors' column: (100% - 56px) / 2 is half that column, as 100% is the gap (56px) plus it.
     Its horizontal stroke (2px) is centred on the row's middle, like the other lines: the box ends 1px past 50%. */
  .corner {
    grid-column: 6 / 8;
    justify-self: start;
    margin-left: 6px;
    width: calc((100% - 56px) / 2 + 50px);
    height: calc(50% + 1px + var(--row-gap));
    border: 0 solid var(--arrow-idle);
    position: relative;
  }
  .corner.down {
    grid-row: 2;
    align-self: end;
    margin-bottom: calc(-1 * var(--row-gap));
    border-top-width: 2px;
    border-right-width: 2px;
    border-top-right-radius: 10px;
  }
  .corner.down::after {
    content: "";
    position: absolute;
    bottom: -2px;
    right: -7px;
    border: 5px solid transparent;
    border-top: 8px solid var(--arrow-idle);
    border-bottom: 0;
  }
  /* jurors -> ruling sent: out of the jurors' node, down, then left, ending in an arrowhead at the ruling-sent node */
  .corner.left {
    grid-row: 4;
    align-self: start;
    margin-top: calc(-1 * var(--row-gap));
    border-bottom-width: 2px;
    border-right-width: 2px;
    border-bottom-right-radius: 10px;
  }
  .corner.left::before {
    content: "";
    position: absolute;
    bottom: -6px;
    left: -2px;
    border: 5px solid transparent;
    border-right: 8px solid var(--arrow-idle);
    border-left: 0;
  }
  ${Node} {
    min-width: 0;
  }
  @media (max-width: 900px) {
    display: none;
  }
`;

/* The phone layout: the same seven steps down a rail, with the chain on the right. */
const Narrow = styled.ol`
  display: none;
  list-style: none;
  margin: 0;
  padding: 0;
  gap: 8px;
  @media (max-width: 900px) {
    display: grid;
  }
  ${Node} {
    min-height: 60px;
  }
  ${Node} em {
    margin-left: auto;
    font-style: normal;
    font-size: var(--fs-sm);
    color: var(--text-3);
    white-space: nowrap;
  }
  .axelar {
    font-size: var(--fs-sm);
    color: var(--text-2);
    padding: 0 0 0 16px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .axelar::before {
    content: "";
    width: 0;
    height: 18px;
    border-left: 2px dashed var(--arrow-idle);
  }
`;
