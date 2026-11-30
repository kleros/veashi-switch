import React from "react";
import styled, { css } from "styled-components";
import { Icon, Panel } from "../../components/ui";
import { Mark } from "./icons";
import { formatLeft, type NowView, type Tone } from "./model";

// The answer, first and large: what is true now and what happens next (boards C3's status line and C4's result card).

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
  h2 {
    font-size: 1.75rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  .left {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--tone);
    font-variant-numeric: tabular-nums;
  }
  .lede {
    font-size: var(--fs-lg);
    color: var(--text);
    max-width: 62ch;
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
        <h2 id="x402-now-h" tabIndex={-1}>
          {view.headline}
        </h2>
        {secondsLeft !== undefined && (
          <p className="left" data-testid="x402-window-left">
            {secondsLeft > 0 ? `${formatLeft(secondsLeft)} left to dispute` : "The dispute window just closed"}
          </p>
        )}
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
