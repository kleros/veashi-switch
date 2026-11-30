import React from "react";
import styled from "styled-components";
import { formatAmount } from "../../components/format";
import { ButtonLink, StepNum } from "../../components/ui";
import { X402 } from "../config";
import { formatDuration } from "./feedModel";
import { HomeCard } from "./homeUi";
import type { DemoParams } from "./hooks";

export const price = () => formatAmount(X402.priceUnits, X402.usdcDecimals);
export const disputePrice = (p?: DemoParams) => (p ? formatAmount(p.disputeCost, 18) : null);

/** The answer first: what the demo is, the one action, and the four steps with the live price, window and court fee. */
export const HowItWorks: React.FC<{ params?: DemoParams }> = ({ params }) => {
  const fee = disputePrice(params);
  const steps = [
    { title: "Pay into escrow", text: `You sign ${price()} USDC on Arc. The merchant sends the picture.` },
    {
      title: "Check the file",
      text: `${params ? `You have ${formatDuration(params.windowSeconds)} to dispute.` : "You have a set time to dispute."} This merchant sends the wrong file now and then.`,
    },
    {
      title: "Court on Arbitrum",
      text: fee
        ? `A dispute costs ${fee} USDC. It takes the case to ${params?.jurors ? `${params.jurors} jurors of ` : ""}Kleros Court on Arbitrum.`
        : "A dispute takes the case to Kleros Court on Arbitrum.",
    },
    { title: "Money moves on Arc", text: "The ruling comes back to Arc, and the escrow pays you or the merchant." },
  ];
  return (
    <Hero as="section" aria-labelledby="x402-hero" data-testid="x402-hero">
      <div className="top">
        <div className="lead">
          <h1 id="x402-hero">Pay with x402. If the file is wrong, Kleros Court decides.</h1>
          <p>
            Buy a picture with test USDC on Arc. The money waits in escrow, so the merchant is paid only once you are happy
            or the window closes.
          </p>
        </div>
        <ButtonLink to="/x402/buy" $primary className="cta" data-testid="hero-buy">
          Buy a test picture
        </ButtonLink>
      </div>
      <Steps id="how-it-works" aria-labelledby="how-h" tabIndex={-1}>
        <h2 id="how-h" className="visually-hidden">
          How it works
        </h2>
        <ol>
          {steps.map((s, i) => (
            <li key={s.title}>
              <b>
                <StepNum aria-hidden="true">{i + 1}</StepNum>
                {s.title}
              </b>
              <span>{s.text}</span>
            </li>
          ))}
        </ol>
      </Steps>
    </Hero>
  );
};

const Hero = styled(HomeCard)`
  gap: 28px;
  padding: 32px;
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
    gap: 10px;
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
    max-width: 62ch;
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

const Steps = styled.div`
  scroll-margin-top: calc(var(--bar-h, 0px) + 16px);
  &:focus {
    outline: none;
  }
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
  li {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 16px;
    border-radius: var(--r-lg);
    background: var(--surface-2);
  }
  b {
    display: flex;
    align-items: center;
    font-weight: 600;
  }
  li > span {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  @media (max-width: 1040px) {
    ol {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 560px) {
    ol {
      grid-template-columns: minmax(0, 1fr);
    }
    li {
      padding: 12px 14px;
    }
  }
`;
