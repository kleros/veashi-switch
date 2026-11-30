// Small pieces the buy flow's panels share: the four-step progress, a facts list, explorer links, the phase list a
// move shows while the wallet and the chain work. Built on the app's tokens and components (src/components/ui).
import React from "react";
import styled, { css, keyframes } from "styled-components";
import type { Hex } from "viem";
import { shortHash } from "../../components/format";
import { Icon } from "../../components/ui";
import { X402 } from "../config";
import { STEP_NAMES, type BuyStep } from "./model";

export const arcTx = (hash: string) => `${X402.arcExplorerUrl}/tx/${hash}`;
export const arcAddress = (address: string) => `${X402.arcExplorerUrl}/address/${address}`;
export const ipfsLink = (uri: string) => `${X402.ipfsGateway}${uri.startsWith("/") ? uri : `/${uri}`}`;

/** An outside link that says where it goes. */
export const Ext: React.FC<{ href: string; children: React.ReactNode; "data-testid"?: string }> = ({
  href,
  children,
  ...rest
}) => (
  <ExtA href={href} target="_blank" rel="noreferrer" {...rest}>
    <span>{children}</span>
    <Icon.external />
  </ExtA>
);

const ExtA = styled.a`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  overflow-wrap: anywhere;
  svg {
    width: 13px;
    height: 13px;
    flex: none;
  }
`;

/** A transaction on Arc's explorer, by its short hash. */
export const TxLink: React.FC<{ hash: Hex | string; label?: string }> = ({ hash, label }) => (
  <Ext href={arcTx(hash)}>
    {label ? `${label} ` : ""}
    <span className="mono">{shortHash(hash)}</span>
  </Ext>
);

/** Done-step labels: what each step came to, once passed. */
export interface StepNotes {
  1?: string;
  2?: string;
  3?: string;
  4?: string;
}

export const Steps: React.FC<{ current: BuyStep; notes?: StepNotes; finished?: boolean }> = ({
  current,
  notes = {},
  finished,
}) => (
  <StepsBox aria-label="Buy a test picture: progress" data-testid="buy-steps">
    <p className="count">
      Step {current} of 4{finished ? " · done" : ""}
    </p>
    <ol>
      {([1, 2, 3, 4] as BuyStep[]).map((n) => {
        const done = n < current || (finished && n === current);
        const note = done ? notes[n] : undefined;
        return (
          <li
            key={n}
            aria-current={n === current ? "step" : undefined}
            className={done ? "done" : n === current ? "now" : undefined}
          >
            <span className="n" aria-hidden="true">
              {done ? <Icon.check /> : n}
            </span>
            <span className="label">
              {STEP_NAMES[n]}
              {note && <span className="note"> · {note}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  </StepsBox>
);

const StepsBox = styled.nav`
  display: grid;
  gap: 10px;
  @media (max-width: 640px) {
    .note {
      display: none;
    }
  }
  .count {
    font-weight: 600;
    color: var(--text);
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    position: relative;
  }
  li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
    color: var(--text-2);
    font-size: var(--fs-sm);
    font-weight: 600;
    position: relative;
  }
  /* the rail between two steps: from this circle's right edge to the next circle's left edge */
  li + li::before {
    content: "";
    position: absolute;
    top: 11px;
    right: calc(50% + 19px);
    width: calc(100% + 8px - 38px);
    height: 1px;
    background: var(--stroke-strong);
  }
  li.done + li::before {
    background: color-mix(in srgb, var(--ok) 55%, transparent);
  }
  li.now,
  li.done {
    color: var(--text);
  }
  .n {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid var(--stroke-strong);
    background: var(--surface);
    font-size: 0.8125rem;
    font-weight: 700;
    position: relative;
    z-index: 1;
  }
  li.now .n {
    background: var(--purple);
    border-color: var(--purple);
    color: var(--on-accent);
  }
  li.done .n {
    background: var(--ok-bg);
    border-color: color-mix(in srgb, var(--ok) 55%, transparent);
    color: var(--ok);
  }
  .n svg {
    width: 14px;
    height: 14px;
  }
  @media (max-width: 640px) {
    li {
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .label {
      overflow-wrap: anywhere;
    }
  }
`;

/** Label above value, in a grid that fills the row. */
export const Facts = styled.dl<{ $min?: number }>`
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(${({ $min }) => $min ?? 200}px, 100%), 1fr));
  gap: 16px 24px;
  dt {
    color: var(--text-3);
    font-size: var(--fs-sm);
  }
  dd {
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }
`;

export type PhaseState = "done" | "now" | "todo" | "failed";

export interface PhaseRow {
  key: string;
  state: PhaseState;
  text: string;
  /** Shown after the text: an explorer link, say. */
  extra?: React.ReactNode;
}

/** The steps of one move, while it runs and after: what the wallet and the chain are doing right now. */
export const Phases: React.FC<{ rows: PhaseRow[]; "data-testid"?: string }> = ({ rows, ...rest }) => (
  <PhaseList aria-live="polite" {...rest}>
    {rows.map((r) => (
      <li key={r.key} className={r.state}>
        <span className="mark" aria-hidden="true">
          {r.state === "done" ? <Icon.check /> : r.state === "failed" ? <Icon.close /> : <span className="dot" />}
        </span>
        <span className="label">{r.text}</span>
        {r.extra && <span className="extra">{r.extra}</span>}
      </li>
    ))}
  </PhaseList>
);

/** The working row's dot breathes: the one moving thing in the list, so the eye finds the current step. */
const phasePulse = keyframes`
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.5); opacity: 0.55; }
`;

const PhaseList = styled.ol`
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
  /* One column of marks, one of text: a long label or its link wraps under itself, never under the mark. */
  li {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr);
    align-items: start;
    gap: 2px 10px;
    min-height: 28px;
    color: var(--text-2);
  }
  li > .label,
  li > .extra {
    grid-column: 2;
    padding-top: 1px;
  }
  li.done,
  li.now {
    color: var(--text);
  }
  li.failed {
    color: var(--err);
  }
  .mark {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    flex: none;
  }
  .mark svg {
    width: 16px;
    height: 16px;
  }
  li.done .mark {
    color: var(--ok);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    border: 1px solid var(--stroke-strong);
  }
  li.now .dot {
    border-color: var(--purple-2);
    background: var(--purple-2);
    animation: ${phasePulse} 1.6s var(--ease-out) infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    li.now .dot {
      animation: none;
    }
  }
  .extra {
    font-size: var(--fs-sm);
  }
`;

/** A section of the flow, on the app's card surface. */
export const Section = styled.section<{ $tone?: "ok" | "err" }>`
  background: var(--surface);
  border: 1px solid var(--stroke);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow);
  padding: 24px;
  display: grid;
  gap: 20px;
  min-width: 0;
  ${({ $tone }) =>
    $tone &&
    css`
      border-color: color-mix(in srgb, var(--${$tone}) 55%, transparent);
    `}
  @media (max-width: 640px) {
    padding: 16px;
    gap: 16px;
  }
  > header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px 24px;
  }
  > header p {
    color: var(--text-2);
    margin-top: 4px;
    max-width: 68ch;
  }
  .err-line {
    color: var(--err);
    font-size: var(--fs-sm);
    overflow-wrap: anywhere;
  }
  .text .err-line,
  .text .why {
    margin-top: 8px;
  }
  .why {
    color: var(--text-3);
    font-size: var(--fs-sm);
  }
  .wallet-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
`;

/** The footer row of a section: text on the left, the moves on the right. */
export const ActionBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px 24px;
  padding-top: 20px;
  border-top: 1px solid var(--stroke);
  > .text {
    flex: 1 1 380px;
    min-width: 0;
    color: var(--text-2);
  }
  > .moves {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  @media (max-width: 640px) {
    > .moves,
    > .moves > * {
      width: 100%;
    }
  }
`;
