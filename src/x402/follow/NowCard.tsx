import React from "react";
import styled, { css } from "styled-components";
import { Icon, Panel } from "../../components/ui";
import { Mark } from "./icons";
import { formatLeft, type NowView, type Tone } from "./model";

// The answer, first and large: a headline and one short line (what is true now, or what happens next), with the time
// left to dispute beside the headline while a window runs.

const toneCss: Record<Tone, ReturnType<typeof css>> = {
  ok: css`
    --tone: var(--ok);
    --tone-bg: var(--ok-bg);
  `,
  live: css`
    --tone: var(--purple-2);
    --tone-bg: color-mix(in srgb, var(--purple) 16%, transparent);
  `,
  warn: css`
    --tone: var(--warn);
    --tone-bg: var(--warn-bg);
  `,
  err: css`
    --tone: var(--err);
    --tone-bg: var(--err-bg);
  `,
  idle: css`
    --tone: var(--blue);
    --tone-bg: color-mix(in srgb, var(--blue) 12%, transparent);
  `,
};

const Card = styled(Panel)<{ $tone: Tone }>`
  ${({ $tone }) => toneCss[$tone]}
  border-color: color-mix(in srgb, var(--tone) 55%, transparent);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas: "mark main links";
  gap: 16px 32px;
  align-items: center;
  .mark {
    grid-area: mark;
    width: 72px;
    height: 72px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--tone);
    background: var(--tone-bg);
    border: 2px solid color-mix(in srgb, var(--tone) 70%, transparent);
  }
  .mark svg {
    width: 34px;
    height: 34px;
  }
  .main {
    grid-area: main;
    min-width: 0;
    display: grid;
    gap: 8px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
  }
  h2 {
    font-size: 1.75rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
    min-width: 0;
  }
  /* The countdown: its text in the text colour, as the tone on its own tint falls under 4.5:1 in the light theme. */
  .left {
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--text);
    background: var(--tone-bg);
    border: 1px solid color-mix(in srgb, var(--tone) 45%, transparent);
    border-radius: 999px;
    padding: 3px 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .lede {
    font-size: var(--fs-lg);
    color: var(--text-2);
    max-width: 70ch;
  }
  .note {
    color: var(--text-2);
    max-width: 70ch;
  }
  .links {
    grid-area: links;
    display: grid;
    gap: 10px;
    justify-items: start;
    align-content: center;
    font-weight: 600;
  }
  .links:empty {
    display: none;
  }
  .links a {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    min-height: 24px;
  }
  .links svg {
    width: 14px;
    height: 14px;
    flex: none;
  }
  .fresh {
    grid-column: 2 / -1;
    font-size: var(--fs-sm);
    color: var(--text-3);
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }
  .fresh .stale {
    color: var(--warn);
  }
  @media (max-width: 760px) {
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas: "mark main" "links links";
    gap: 14px 16px;
    align-items: start;
    .mark {
      width: 48px;
      height: 48px;
    }
    .mark svg {
      width: 24px;
      height: 24px;
    }
    h2 {
      font-size: 1.375rem;
    }
    .lede {
      font-size: var(--fs-md);
    }
    .fresh {
      grid-column: 1 / -1;
    }
  }
`;

const MARK: Record<NowView["icon"], React.FC<React.SVGAttributes<SVGElement>>> = {
  check: Icon.check,
  clock: Icon.clock,
  court: Mark.court,
  alert: Icon.alert,
  arrow: Mark.cross,
};

export const NowCard: React.FC<{
  view: NowView;
  /** Seconds left in the dispute window, when one runs. */
  secondsLeft?: number;
  /** The freshness line: when it was read, how often it is read again, a refresh that failed. */
  fresh?: React.ReactNode;
}> = ({ view, secondsLeft, fresh }) => {
  const MarkIcon = MARK[view.icon];
  return (
    <Card $tone={view.tone} aria-labelledby="x402-now-h" data-testid="x402-now">
      <span className="mark" aria-hidden="true">
        <MarkIcon />
      </span>
      <div className="main">
        <div className="head">
          <h2 id="x402-now-h" tabIndex={-1}>
            {view.headline}
          </h2>
          {secondsLeft !== undefined && (
            <span className="left" data-testid="x402-window-left" role="timer">
              {secondsLeft > 0 ? `${formatLeft(secondsLeft)} left` : "Window closed"}
            </span>
          )}
        </div>
        <p className="lede">{view.lede}</p>
        {view.note && <p className="note">{view.note}</p>}
      </div>
      <div className="links">
        {view.links.map((l) => (
          <a key={l.href + l.label} href={l.href} target="_blank" rel="noreferrer">
            {l.label}
            <Icon.external />
          </a>
        ))}
      </div>
      {fresh && <p className="fresh">{fresh}</p>}
    </Card>
  );
};
