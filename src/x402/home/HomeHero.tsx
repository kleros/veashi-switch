import React from "react";
import styled from "styled-components";
import { ButtonLink } from "../../components/ui";
import { formatDuration } from "./feedModel";
import { HomeCard, SkeletonLine } from "./homeUi";
import type { DemoParams } from "./hooks";
import { disputePrice, price } from "./prices";

/**
 * The answer first: what the demo is in one line, the one action, and the facts a visitor decides on (price, time to
 * dispute, dispute fee, who decides), live from Arc. How it all works is the top bar's "How it works".
 */
export const HomeHero: React.FC<{ params?: DemoParams; paramsError?: boolean }> = ({ params, paramsError }) => {
  const fee = disputePrice(params);
  // A value read from the chain: a grey line while it loads, "Not read" if the read failed, never a made-up number.
  const live = (value: string | null | undefined) =>
    value ?? (paramsError ? <span className="unread">Not read</span> : <SkeletonLine className="loading" $w="60%" $h={20} />);
  const facts: { label: string; value: React.ReactNode; note?: string }[] = [
    { label: "Price", value: `${price()} USDC` },
    { label: "Time to dispute", value: live(params && formatDuration(params.windowSeconds)) },
    { label: "Dispute fee", value: live(fee && `${fee} USDC`), note: "Not returned, even if you win" },
    { label: "Decided by", value: params?.jurors ? `${params.jurors} jurors on Arbitrum` : "Jurors on Arbitrum" },
  ];
  return (
    <Hero as="section" id="how-it-works" tabIndex={-1} aria-labelledby="x402-hero" data-testid="x402-hero">
      <div className="top">
        <div className="lead">
          <h1 id="x402-hero">Pay with x402. If the file is wrong, Kleros Court decides.</h1>
          <p>Buy a test picture on Arc. Your USDC waits in escrow while you check it.</p>
        </div>
        <ButtonLink to="/x402/buy" $primary className="cta" data-testid="hero-buy">
          Buy a test picture
        </ButtonLink>
      </div>
      <Facts data-testid="hero-facts">
        {facts.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className="value">{f.value}</dd>
            {f.note && <dd className="note">{f.note}</dd>}
          </div>
        ))}
      </Facts>
    </Hero>
  );
};

const Hero = styled(HomeCard)`
  gap: 24px;
  padding: 32px;
  scroll-margin-top: calc(var(--bar-h, 0px) + 16px);
  &:focus {
    outline: none;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 20px 32px;
  }
  .lead {
    flex: 1 1 520px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  h1 {
    font-size: 2rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.01em;
  }
  .lead p {
    color: var(--text-2);
    font-size: 1.0625rem;
  }
  .cta {
    min-height: 48px;
    padding: 10px 28px;
    font-size: 1.0625rem;
  }
  @media (max-width: 640px) {
    padding: 20px 16px;
    gap: 20px;
    h1 {
      font-size: 1.625rem;
    }
    .lead p {
      font-size: var(--fs-md);
    }
    .cta {
      width: 100%;
    }
  }
`;

/** The four facts side by side, one height; two by two on narrow screens. */
const Facts = styled.dl`
  margin: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  > div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 14px 16px;
    border-radius: var(--r-lg);
    background: var(--surface-2);
  }
  dt {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  dd {
    margin: 0;
  }
  .value {
    color: var(--text);
    font-size: 1.125rem;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  /* the cell is the skeleton's own grey: a line one step darker shows while the value loads */
  .loading {
    background: var(--stroke);
  }
  .unread {
    color: var(--text-2);
    font-weight: 600;
  }
  .note {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  @media (max-width: 900px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  @media (max-width: 640px) {
    gap: 8px;
    > div {
      padding: 12px 14px;
    }
    .value {
      font-size: 1rem;
    }
  }
`;
