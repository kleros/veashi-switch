import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import styled from "styled-components";
import { Shell } from "../../components/ui";
import { HowItWorks } from "../home/HowItWorks";
import { LiveFeed } from "../home/LiveFeed";
import { YourPayments } from "../home/YourPayments";
import { useArcBalance, useArcWallet, useDemoParams, useFeed, useNow } from "../home/hooks";

/**
 * The x402 demo's home (Home 2): how it works, the visitor's payments and the live feed of every payment on our
 * operator, all read from Arc and Arbitrum Sepolia. Without a wallet, or before a first payment, the left column is
 * the start card; the feed is filled either way.
 */
export const X402HomePage: React.FC = () => {
  const feed = useFeed();
  const wallet = useArcWallet();
  const params = useDemoParams();
  const balance = useArcBalance(wallet.connected ? wallet.address : undefined);
  const now = useNow();
  const loc = useLocation();

  // "How it works" in the top bar links here with #how-it-works: bring the steps into view, below the sticky bar.
  useEffect(() => {
    if (loc.hash !== "#how-it-works") return;
    const el = document.getElementById("how-it-works");
    if (!el) return;
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [loc.key, loc.hash]);

  return (
    <Page>
      <HowItWorks params={params.data} />
      <Columns>
        <YourPayments
          feed={feed}
          wallet={wallet}
          params={params.data}
          balance={{ value: balance.data, error: balance.isError }}
          now={now}
        />
        <LiveFeed feed={feed} you={wallet.connected ? wallet.address : undefined} now={now} />
      </Columns>
    </Page>
  );
};

const Page = styled(Shell)`
  display: flex;
  flex-direction: column;
  gap: var(--gap-card);
  padding-top: 32px;
  padding-bottom: 64px;
  @media (max-width: 640px) {
    padding-top: 16px;
    gap: 20px;
  }
`;

/** Your payments and the live feed side by side, top and bottom aligned; stacked below 960 px. */
const Columns = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  align-items: stretch;
  gap: var(--gap-card);
  @media (max-width: 960px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;
