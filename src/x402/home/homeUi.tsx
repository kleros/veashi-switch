// Small pieces the x402 home's sections share, on the app's tokens and the library Card.
import React from "react";
import { Card } from "@kleros/ui-components-library";
import styled, { css, keyframes } from "styled-components";
import { Icon, Pill } from "../../components/ui";
import type { RowTone } from "./feedModel";

/** The line a panel shows while a first read takes long: Arc's public RPC is shared and rate-limits. */
export const SLOW_TEXT = "Arc's test network is slow right now; still reading.";

/** A column of the two-column row: its heading, then a card that fills the rest, so both columns end on one line. */
export const Column = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
`;

export const ColHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
  min-height: 32px;
  h2 {
    display: flex;
    align-items: center;
    gap: 10px;
  }
`;

export const HomeCard = styled(Card)<{ $accent?: boolean }>`
  width: auto;
  height: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 24px;
  min-width: 0;
  ${({ $accent }) =>
    $accent &&
    css`
      border-color: var(--blue);
    `}
  @media (max-width: 640px) {
    padding: 16px;
  }
`;

const toneColor: Record<RowTone, string> = {
  open: "var(--warn)",
  court: "var(--purple-2)",
  ok: "var(--ok)",
  err: "var(--err)",
  idle: "var(--text-3)",
};

export const ToneDot = styled.span<{ $tone: RowTone }>`
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex: none;
  background: ${({ $tone }) => toneColor[$tone]};
`;

/** The state pill of a payment, its colour from the row's tone (court: the app's purple). */
export const TonePill: React.FC<{ tone: RowTone; children: React.ReactNode }> = ({ tone, children }) => (
  <CourtPill
    $tone={tone === "open" ? "warn" : tone === "err" ? "err" : tone === "ok" ? "ok" : "idle"}
    $court={tone === "court"}
    data-tone={tone}
  >
    {children}
  </CourtPill>
);

const CourtPill = styled(Pill)<{ $court: boolean }>`
  font-size: 0.8125rem;
  ${({ $court }) =>
    $court &&
    css`
      color: var(--purple-2);
      border-color: color-mix(in srgb, var(--purple-2) 45%, transparent);
    `}
`;

/** A step's marker: its number while to do (filled when it is the next one), a check once done. */
export const StepMark: React.FC<{ n: number; state: "done" | "current" | "todo" }> = ({ n, state }) => (
  <Mark $state={state} aria-hidden="true">
    {state === "done" ? <Icon.check /> : n}
  </Mark>
);

const Mark = styled.span<{ $state: "done" | "current" | "todo" }>`
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  font-size: var(--fs-sm);
  font-weight: 700;
  ${({ $state }) =>
    $state === "done"
      ? css`
          background: var(--ok-bg);
          color: var(--ok);
          svg {
            width: 16px;
            height: 16px;
            stroke-width: 2.4;
          }
        `
      : $state === "current"
        ? css`
            background: var(--purple);
            color: var(--on-accent);
          `
        : css`
            border: 1px solid var(--text-3);
            color: var(--text-2);
          `}
`;

const pulse = keyframes`
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
`;

/** A grey line standing in for text while it loads. */
export const SkeletonLine = styled.span<{ $w?: string; $h?: number }>`
  display: block;
  width: ${({ $w }) => $w ?? "100%"};
  height: ${({ $h }) => $h ?? 12}px;
  border-radius: var(--r);
  background: var(--surface-2);
  animation: ${pulse} 1.6s ease-in-out infinite;
`;

export const Mono = styled.span`
  font-family: var(--font-code);
  font-variant-ligatures: none;
`;

/** A link out of the app, in a new tab, marked as such. */
export const OutLink: React.FC<{ href: string; children: React.ReactNode; className?: string }> = ({ href, children, className }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
    {children}
    <Icon.external style={{ width: 14, height: 14, marginLeft: 6, verticalAlign: "-2px" }} />
    <span className="visually-hidden"> (opens in a new tab)</span>
  </a>
);

/** A secondary button-looking link out of the app (the faucet). */
export const OutButton = styled(OutLink)`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 20px;
  border-radius: 3px;
  border: 1px solid ${({ theme }) => theme.klerosUIComponentsPrimaryBlue};
  color: var(--blue-on-tint); /* it sits on the tinted step cards */
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  &:hover {
    background: ${({ theme }) => theme.klerosUIComponentsMediumBlue};
  }
`;

/** The picture on sale, blurred until it is bought: a lit light bulb on the theme's glass colour. */
export const PicturePreview: React.FC<{ size?: number }> = ({ size = 120 }) => (
  <PreviewFigure>
    <PreviewTile style={{ width: size, height: size }}>
      <svg role="img" aria-label="Blurred preview of the picture on sale: a lit light bulb" viewBox="0 0 128 128" width={size - 8} height={size - 8}>
        <g stroke="var(--bulb-on)" strokeWidth="5" strokeLinecap="round">
          <path d="M64 8v12M22 26l9 9M106 26l-9 9M8 62h12M108 62h12" />
        </g>
        <circle cx="64" cy="58" r="40" fill="var(--bulb-halo)" />
        <path d="M64 30a28 28 0 0 0-16.5 50.6c3 2.3 4.5 5.6 4.5 9.4v2h24v-2c0-3.8 1.5-7.1 4.5-9.4A28 28 0 0 0 64 30Z" fill="var(--bulb-on)" />
        <path d="M58 72l3-12 3 8 3-8 3 12" fill="none" stroke="var(--bulb-filament-on)" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="52" y="96" width="24" height="6" rx="2" fill="var(--text-3)" />
        <rect x="54" y="104" width="20" height="6" rx="2" fill="var(--text-3)" />
      </svg>
    </PreviewTile>
    <figcaption>Blurred until you buy</figcaption>
  </PreviewFigure>
);

const PreviewFigure = styled.figure`
  flex: none;
  margin: 0;
  display: grid;
  gap: 6px;
  justify-items: center;
  figcaption {
    font-size: 0.8125rem;
    color: var(--text-3);
    text-align: center;
  }
`;

const PreviewTile = styled.div`
  flex: none;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: var(--r-lg);
  background: var(--bulb-glass);
  svg {
    filter: blur(4px);
  }
`;
