import React from "react";
import styled, { css } from "styled-components";
import { Icon, Panel, PanelHead } from "../../components/ui";
import { Mark } from "./icons";
import type { CasePath, NodeState, PathHop, PathNode } from "./model";

// The dispute's path across the two chains (board C3, "Where your case is"): Arc on the left, Arbitrum Sepolia on the
// right; the case goes right along the top row, the ruling comes back left along the bottom one, Axelar carrying it
// across in between. A grid, not absolute positions, so the steps of a row share their height. Under 960 px it is one
// column in the order things happen.

const WIDE = "@media (min-width: 961px)";

const Board = styled.div`
  display: grid;
  gap: 10px;
  ${WIDE} {
    grid-template-columns: minmax(0, 1fr) 32px minmax(0, 1fr) 120px minmax(0, 1fr) 32px minmax(0, 1fr);
    grid-template-rows: auto auto 36px auto;
    grid-template-areas:
      "arc-l arc-l arc-l . arb-l arb-l arb-l"
      "paid a1 opened out delivered a2 case"
      ". . . . . . down"
      "money a4 arrives back sent-back a3 jurors";
    column-gap: 0;
    row-gap: 0;
    padding: 0;
  }
  .band {
    display: none;
  }
  .chain {
    display: none;
  }
  ${WIDE} {
    .band {
      display: block;
      grid-row: 1 / 5;
      /* a tint and an edge, so the two chains read apart in both themes, not only by hue */
      background: var(--surface-2);
      border: 1px solid var(--stroke);
      border-radius: var(--r-lg);
      margin: 0 -12px -12px;
    }
    .band.arc {
      grid-column: 1 / 4;
      background: color-mix(in srgb, var(--blue) 7%, var(--surface-2));
    }
    .band.arb {
      grid-column: 5 / 8;
      background: color-mix(in srgb, var(--purple) 7%, var(--surface-2));
    }
    .chain {
      display: block;
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--text-2);
      padding: 12px 0 10px;
      position: relative;
    }
    .chain.arc {
      grid-area: arc-l;
    }
    .chain.arb {
      grid-area: arb-l;
    }
  }
`;

const nodeTone: Record<NodeState, ReturnType<typeof css>> = {
  done: css`
    border-color: color-mix(in srgb, var(--ok) 50%, transparent);
    .icon {
      color: var(--ok);
    }
  `,
  current: css`
    border: 2px solid var(--purple-2);
    background: color-mix(in srgb, var(--purple) 14%, var(--surface));
    padding: 11px 13px 13px;
    .icon {
      color: var(--purple-2);
    }
    .detail {
      color: var(--text);
    }
  `,
  waiting: css`
    .icon {
      color: var(--text-3);
    }
    .title,
    .detail {
      color: var(--text-3);
    }
  `,
  failed: css`
    border-color: color-mix(in srgb, var(--err) 60%, transparent);
    background: var(--err-bg);
    .icon {
      color: var(--err);
    }
  `,
  skipped: css`
    border-style: dashed;
    .icon {
      color: var(--text-3);
    }
    .title,
    .detail {
      color: var(--text-3);
    }
  `,
};

const Node = styled.div<{ $state: NodeState; $area: string }>`
  position: relative;
  min-width: 0;
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  column-gap: 10px;
  align-content: start;
  padding: 12px 14px 14px;
  border: 1px solid var(--stroke);
  border-radius: var(--r);
  background: var(--surface);
  .icon {
    width: 18px;
    height: 18px;
    margin-top: 2px;
  }
  .title {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .detail {
    grid-column: 2;
    font-size: var(--fs-sm);
    color: var(--text-2);
    overflow-wrap: anywhere;
  }
  .where {
    grid-column: 2;
    font-size: var(--fs-sm);
    color: var(--text-3);
  }
  ${WIDE} {
    grid-area: ${({ $area }) => $area};
    .where {
      display: none;
    }
  }
  ${({ $state }) => nodeTone[$state]}
`;

const Links = styled.span`
  grid-column: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 14px;
  margin-top: 6px;
  font-size: var(--fs-sm);
  font-weight: 600;
  a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
  }
  svg {
    width: 12px;
    height: 12px;
  }
`;

const HEAD_RIGHT = "polygon(0 0, 100% 50%, 0 100%)";
const HEAD_LEFT = "polygon(100% 0, 0 50%, 100% 100%)";

const lineColor = (s: NodeState) =>
  s === "done" ? "var(--ok)" : s === "current" ? "var(--purple-2)" : s === "failed" ? "var(--err)" : "var(--stroke-strong)";

/** A connector between two steps of a row, or down the right edge; drawn on wide screens only. */
const Arrow = styled.div<{ $state: NodeState; $dir: "right" | "left" | "down"; $area: string }>`
  display: none;
  ${WIDE} {
    display: block;
    grid-area: ${({ $area }) => $area};
    position: relative;
    align-self: center;
    --c: ${({ $state }) => lineColor($state)};
    ${({ $dir }) =>
      $dir === "down"
        ? css`
            justify-self: center;
            align-self: stretch;
            width: 2px;
            background: var(--c);
            &::after {
              content: "";
              position: absolute;
              bottom: -1px;
              left: -4px;
              width: 10px;
              height: 7px;
              background: var(--c);
              clip-path: polygon(0 0, 100% 0, 50% 100%);
            }
          `
        : css`
            height: 2px;
            margin: 0 4px;
            background: var(--c);
            &::after {
              content: "";
              position: absolute;
              top: -4px;
              ${$dir === "right" ? "right: -1px;" : "left: -1px;"}
              width: 7px;
              height: 10px;
              background: var(--c);
              clip-path: ${$dir === "right" ? HEAD_RIGHT : HEAD_LEFT};
            }
          `}
  }
`;

const Hop = styled.div<{ $state: NodeState; $dir: "right" | "left"; $area: string }>`
  --c: ${({ $state }) => lineColor($state)};
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  column-gap: 10px;
  align-items: center;
  padding: 4px 14px;
  font-size: var(--fs-sm);
  color: var(--text-2);
  .line {
    grid-column: 1;
    grid-row: 1 / span 3;
    justify-self: center;
    align-self: stretch;
    width: 0;
    min-height: 40px;
    border-left: 2px dashed var(--c);
  }
  .label,
  .detail,
  ${Links} {
    grid-column: 2;
  }
  .label {
    font-weight: 600;
    color: ${({ $state }) => ($state === "waiting" ? "var(--text-3)" : "var(--text)")};
  }
  ${Links} {
    margin-top: 2px;
  }
  ${WIDE} {
    grid-area: ${({ $area }) => $area};
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 0 6px;
    text-align: center;
    .line {
      order: 1;
      width: 100%;
      height: 0;
      min-height: 0;
      border-left: 0;
      border-top: 2px dashed var(--c);
      margin: 6px 0;
      position: relative;
    }
    .line::after {
      content: "";
      position: absolute;
      top: -6px;
      ${({ $dir }) => ($dir === "right" ? "right: -1px;" : "left: -1px;")}
      width: 7px;
      height: 10px;
      background: var(--c);
      clip-path: ${({ $dir }) => ($dir === "right" ? HEAD_RIGHT : HEAD_LEFT)};
    }
    .label {
      order: 0;
    }
    .detail {
      order: 2;
    }
    ${Links} {
      order: 3;
      justify-content: center;
      margin-top: 0;
    }
  }
`;

const WORD: Record<NodeState, string> = { done: "done", current: "happening now", waiting: "waiting", failed: "failed", skipped: "skipped" };
const CHAIN = { arc: "Arc Testnet", arbitrum: "Arbitrum Sepolia" };

const StateIcon: React.FC<{ state: NodeState }> = ({ state }) =>
  state === "done" ? (
    <Icon.check className="icon" />
  ) : state === "current" ? (
    <Mark.now className="icon" />
  ) : state === "failed" ? (
    <Icon.alert className="icon" />
  ) : state === "skipped" ? (
    <Mark.skip className="icon" />
  ) : (
    <Icon.clock className="icon" />
  );

const LinkRow: React.FC<{ links: PathNode["links"] }> = ({ links }) =>
  links.length === 0 ? null : (
    <Links>
      {links.map((l) => (
        <a key={l.href + l.label} href={l.href} target="_blank" rel="noreferrer">
          {l.label}
          <Icon.external />
        </a>
      ))}
    </Links>
  );

const NodeCard: React.FC<{ node: PathNode }> = ({ node }) => (
  <Node
    $state={node.state}
    $area={node.key}
    role="listitem"
    aria-current={node.state === "current" ? "step" : undefined}
    data-testid={`x402-step-${node.key}`}
    data-state={node.state}
  >
    <StateIcon state={node.state} />
    <span className="title">
      {node.title}
      <span className="visually-hidden">
        , on {CHAIN[node.chain]}, {WORD[node.state]}
      </span>
    </span>
    <span className="where" aria-hidden="true">
      {CHAIN[node.chain]}
    </span>
    <span className="detail">{node.detail}</span>
    <LinkRow links={node.links} />
  </Node>
);

const HopRow: React.FC<{ hop: PathHop; dir: "right" | "left" }> = ({ hop, dir }) => (
  <Hop
    $state={hop.state}
    $dir={dir}
    $area={hop.key}
    role="listitem"
    data-testid={`x402-hop-${hop.key}`}
    data-state={hop.state}
  >
    <span className="line" aria-hidden="true" />
    <span className="label">
      {hop.label}
      <span className="visually-hidden">, {WORD[hop.state]}</span>
    </span>
    <span className="detail">{hop.detail}</span>
    <LinkRow links={hop.links} />
  </Hop>
);

export const PathPanel: React.FC<{ path: CasePath }> = ({ path }) => {
  const [paid, opened, delivered, kase, jurors, sentBack, arrives, money] = path.nodes;
  const [out, back] = path.hops;
  // A connector takes the state of the step it leads into.
  const arrow = (area: string, into: PathNode, dir: "right" | "left" | "down") => (
    <Arrow aria-hidden="true" $area={area} $state={into.state} $dir={dir} />
  );
  return (
    <Panel aria-labelledby="x402-path-h" data-testid="x402-case-path">
      <PanelHead>
        <div>
          <h2 id="x402-path-h">{path.final ? "What happened" : "Where the case is"}</h2>
          <p>
            Court path: {path.done} of 8 steps.{" "}
            {path.final
              ? "Nothing more happens on this path."
              : "This page reads both chains again as the case moves; you can close it and come back."}
          </p>
        </div>
      </PanelHead>
      <Board role="list" aria-label="The dispute's steps, in order">
        <div className="band arc" aria-hidden="true" />
        <div className="band arb" aria-hidden="true" />
        <div className="chain arc" aria-hidden="true">
          Arc Testnet
        </div>
        <div className="chain arb" aria-hidden="true">
          Arbitrum Sepolia
        </div>
        <NodeCard node={paid} />
        {arrow("a1", opened, "right")}
        <NodeCard node={opened} />
        <HopRow hop={out} dir="right" />
        <NodeCard node={delivered} />
        {arrow("a2", kase, "right")}
        <NodeCard node={kase} />
        {arrow("down", jurors, "down")}
        <NodeCard node={jurors} />
        {arrow("a3", sentBack, "left")}
        <NodeCard node={sentBack} />
        <HopRow hop={back} dir="left" />
        <NodeCard node={arrives} />
        {arrow("a4", money, "left")}
        <NodeCard node={money} />
      </Board>
    </Panel>
  );
};
