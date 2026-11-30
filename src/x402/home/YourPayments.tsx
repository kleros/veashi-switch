import React from "react";
import { Link } from "react-router-dom";
import styled, { css } from "styled-components";
import { formatAmount, formatBalance, shortAddress, shortHash } from "../../components/format";
import { ButtonLink, Callout, FieldError, Icon, LibButton } from "../../components/ui";
import { DISPUTE_GAS_ALLOWANCE } from "../buy/costs";
import { X402 } from "../config";
import { PAGE_HOURS, formatDuration, loopCost, shortLeft, timeAgo } from "./feedModel";
import { disputePrice, price } from "./HowItWorks";
import { ColHead, Column, HomeCard, Mono, OutButton, OutLink, PicturePreview, SkeletonLine, StepMark, TonePill } from "./homeUi";
import { BUSY_TEXT, sameAddress, useAfter, type ArcWallet, type DemoParams, type Feed, type FeedItem } from "./hooks";
import { OpenPayment } from "./OpenPayment";

interface Props {
  feed: Feed;
  wallet: ArcWallet;
  params?: DemoParams;
  balance: { value?: bigint; error: boolean };
  now: number;
}

/** The visitor's side: how to start (no wallet), what to do next (no payment yet), or their payments from the chain. */
export const YourPayments: React.FC<Props> = (props) => {
  const { feed, wallet } = props;
  const mine = feed.items.filter((i) => sameAddress(i.payer, wallet.address));
  // Rows whose payer is not known yet because they are still loading or could not be read: "no payments" would be a
  // guess until they are. A row read in full with no payer (a seed hash Arc does not know) is nobody's payment.
  const unknownPayer = feed.items.filter((i) => !i.payer && (i.state.key === "loading" || i.state.key === "unreadable"));
  const slow = useAfter(5_000);
  return (
    <Column aria-labelledby="mine-h" data-testid="your-payments">
      <ColHead>
        <h2 id="mine-h">Your payments</h2>
        {wallet.connected && wallet.address && (
          <Mono className="muted" style={{ fontSize: "var(--fs-sm)" }} title={wallet.address}>
            {shortAddress(wallet.address)}
          </Mono>
        )}
      </ColHead>
      {!wallet.connected && !wallet.reconnecting ? (
        <FirstVisit {...props} />
      ) : feed.error ? (
        <HomeCard data-testid="mine-error">
          <Callout tone="err" title="Your payments did not load">
            <p>{feed.error}</p>
            <LibButton small variant="secondary" type="button" text="Try again" onClick={feed.retry} style={{ marginTop: 10 }} />
          </Callout>
        </HomeCard>
      ) : !feed.data || !wallet.connected || (mine.length === 0 && unknownPayer.some((i) => i.state.key === "loading")) ? (
        <HomeCard aria-busy="true" aria-label="Loading your payments" data-testid="mine-loading">
          <Items>
            {[0, 1].map((i) => (
              <Item key={i} $tone="idle">
                <div className="body">
                  <SkeletonLine $w="45%" $h={16} />
                  <SkeletonLine $w="80%" />
                  <SkeletonLine $w="30%" $h={11} />
                </div>
              </Item>
            ))}
          </Items>
          {slow && (
            <p className="muted" role="status" style={{ fontSize: "var(--fs-sm)" }}>
              {BUSY_TEXT}
            </p>
          )}
        </HomeCard>
      ) : mine.length === 0 && feed.data.logsError ? (
        // The recent payments were not read: "no payments" would be a guess.
        <HomeCard data-testid="mine-error">
          <Callout tone="err" title="Your payments did not load">
            <p>The Arc test network did not send the recent payments. Your payments may be among them.</p>
            <LibButton small variant="secondary" type="button" text="Try again" onClick={feed.retry} style={{ marginTop: 10 }} />
          </Callout>
        </HomeCard>
      ) : mine.length === 0 && unknownPayer.length > 0 ? (
        <HomeCard data-testid="mine-incomplete">
          <Callout tone="warn" title="Some payments could not be read yet">
            <p>Yours may be among them. This page reads them again in a moment.</p>
            <LibButton small variant="secondary" type="button" text="Try again" onClick={feed.retry} style={{ marginTop: 10 }} />
          </Callout>
        </HomeCard>
      ) : mine.length === 0 ? (
        <NoPayments {...props} />
      ) : (
        <Story {...props} mine={mine} />
      )}
    </Column>
  );
};

/** Not connected: the start card (connect, get USDC, buy) and opening a payment by its ID. */
const FirstVisit: React.FC<Props> = ({ wallet, params, feed }) => {
  const court = courtToWatch(feed);
  return (
    <HomeCard $accent data-testid="start-card" data-state="first-visit">
      <Intro>
        <PicturePreview />
        <div className="copy">
          <h3>Start here</h3>
          <p>
            Connect a wallet to see your payments. Buy one picture to try the whole loop: pay, check the file, dispute it if
            the merchant cheated.
          </p>
        </div>
      </Intro>
      <StepList>
        <Step
          n={1}
          state="current"
          title="Connect a wallet on Arc Testnet"
          text="Any wallet that can add a custom network."
          error={wallet.error}
          action={
            <LibButton
              text={wallet.connecting ? "Connecting…" : "Connect wallet"}
              type="button"
              isLoading={wallet.busy || wallet.connecting}
              disabled={wallet.busy || wallet.connecting}
              onClick={wallet.connect}
              data-testid="connect"
            />
          }
        />
        <Step n={2} state="todo" title="Get test USDC" text={usdcNeed(params)} action={<OutButton href={X402.faucetUrl}>Circle's faucet</OutButton>} />
        <Step
          n={3}
          state="todo"
          title="Buy the picture"
          text={`A picture of a lit light bulb, ${price()} USDC. The buy page connects your wallet if you skipped step 1.`}
          action={
            <ButtonLink to="/x402/buy" data-testid="start-buy">
              Buy a test picture
            </ButtonLink>
          }
        />
      </StepList>
      <Bottom>
        <OpenPayment label="Paid from another device? Open any payment by its ID" />
        {court && <WatchCase court={court} />}
      </Bottom>
    </HomeCard>
  );
};

/** A payment in court to follow, best one with its case number. */
const courtToWatch = (feed: Feed) =>
  feed.items.find((i) => i.state.key === "in-court" && i.state.caseNumber !== undefined) ??
  feed.items.find((i) => i.state.key === "in-court");

const WatchCase: React.FC<{ court: FeedItem }> = ({ court }) => (
  <Watch data-testid="watch-first">
    <span>Just want to watch first? Open a payment in the live feed and follow its case from Arc to Arbitrum and back.</span>
    <Link to={`/x402/payment/${court.row.hash}`}>
      {court.state.caseNumber !== undefined ? `Follow case ${court.state.caseNumber} in court now` : "Follow a case in court now"}
    </Link>
  </Watch>
);

/** What to hold to buy and dispute once: the picture, the court fee, and the gas of the dispute. */
const usdcNeed = (params?: DemoParams) =>
  params
    ? `You need about ${formatAmount(loopCost(X402.priceUnits, params.disputeCost + DISPUTE_GAS_ALLOWANCE), 18)} USDC on Arc Testnet ` +
      `(pick Arc Testnet on Circle's faucet): ${price()} for the picture, ${disputePrice(params)} if you dispute, and a little gas.`
    : `A picture costs ${price()} USDC on Arc Testnet and a dispute costs more. USDC also pays the gas on Arc.`;

/** Connected, nothing bought yet: what is done, and Buy as the next step; or watch a live case first. */
const NoPayments: React.FC<Props> = ({ feed, wallet, params, balance }) => {
  const priceNative = X402.priceUnits * 10n ** 12n;
  const needed = priceNative + (params?.disputeCost ?? 0n) + DISPUTE_GAS_ALLOWANCE;
  const enough = balance.value !== undefined && params !== undefined && balance.value >= needed;
  const done = [wallet.onArc, enough, false];
  const current = done.indexOf(false) + 1;
  const state = (n: number) => (done[n - 1] ? "done" : n === current ? "current" : "todo");
  const data = feed.data!;
  const court = courtToWatch(feed);
  const costs = `A picture costs ${price()}${params ? `; a dispute adds ${disputePrice(params)}` : ""}.`;
  return (
    <HomeCard $accent data-testid="start-card" data-state="no-payments">
      <Intro>
        <PicturePreview />
        <div className="copy">
          <h3>
            {data.reachedStart
              ? "No payments from this wallet yet"
              : `No payments from this wallet in the last ${data.pages * PAGE_HOURS} hours`}
          </h3>
          <p>
            You're ready to buy. After you pay, your payment shows here, and you have{" "}
            {params ? formatDuration(params.windowSeconds) : "a set time"} to check the file.
          </p>
        </div>
      </Intro>
      <StepList>
        {wallet.onArc ? (
          <Step n={1} state="done" title="Wallet connected on Arc Testnet" text={<Mono>{shortAddress(wallet.address!)}</Mono>} />
        ) : (
          <Step
            n={1}
            state="current"
            title="Switch your wallet to Arc Testnet"
            text="Your wallet is on another network. The picture is paid for on Arc."
            error={wallet.error}
            action={
              <LibButton
                text="Switch to Arc Testnet"
                type="button"
                isLoading={wallet.busy}
                disabled={wallet.busy}
                onClick={wallet.switchToArc}
                data-testid="switch-arc"
              />
            }
          />
        )}
        <Step
          n={2}
          state={state(2)}
          title={enough ? "Enough test USDC" : "Get test USDC"}
          text={
            balance.value !== undefined
              ? `You have ${formatBalance(balance.value, 18, undefined, 2)} USDC. ${costs}`
              : balance.error
                ? `Your balance did not load. ${costs}`
                : `Checking your balance. ${costs}`
          }
          action={
            enough ? (
              <OutLink href={X402.faucetUrl} className="quiet">
                Get more
              </OutLink>
            ) : (
              <OutButton href={X402.faucetUrl}>Circle's faucet</OutButton>
            )
          }
        />
        <Step
          n={3}
          state={state(3)}
          title="Buy the picture"
          text={`A lit light bulb, ${price()} USDC. The merchant may send the wrong file: that is the part to try.`}
          action={
            <ButtonLink to="/x402/buy" $primary={current === 3} data-testid="start-buy">
              Buy a test picture
            </ButtonLink>
          }
        />
      </StepList>
      <Bottom>
        {!data.reachedStart && <Further feed={feed} />}
        {court && <WatchCase court={court} />}
      </Bottom>
    </HomeCard>
  );
};

/** Connected with payments: one item each, the newest first, each opening its page. */
const Story: React.FC<Props & { mine: FeedItem[] }> = ({ feed, mine, now }) => (
  <HomeCard data-testid="my-payments">
    <Items>
      {mine.map((item) => (
        <PaymentItem key={item.row.hash} item={item} now={now} />
      ))}
    </Items>
    {!feed.data!.reachedStart && (
      <Bottom>
        <Further feed={feed} />
      </Bottom>
    )}
  </HomeCard>
);

const Further: React.FC<{ feed: Feed }> = ({ feed }) => (
  <p className="further">
    Looking back {feed.data!.pages * PAGE_HOURS} hours.{" "}
    <button type="button" className="link" onClick={feed.older} disabled={feed.olderBusy} data-testid="mine-older">
      {feed.olderBusy ? "Looking further back…" : "Look further back"}
    </button>
  </p>
);

const PaymentItem: React.FC<{ item: FeedItem; now: number }> = ({ item, now }) => {
  const { row, state, read, amount, time } = item;
  const ours = sameAddress(read?.payment?.receiver, X402.merchant);
  const left = state.windowEnd !== undefined && state.windowEnd > now ? ` · ${shortLeft(state.windowEnd - now)} left` : "";
  return (
    <Item $tone={state.attention ? state.tone : "idle"} $attention={state.attention} data-testid="my-payment" data-state={state.key}>
      <div className="body">
        <span className="head">
          <b>
            {ours ? "Test picture" : "Payment"}
            {amount !== undefined && ` · ${formatAmount(amount, X402.usdcDecimals)} USDC`}
          </b>
          <TonePill tone={state.tone}>
            {state.pill}
            {left}
          </TonePill>
        </span>
        <p>{state.mine}</p>
        <span className="meta">
          <Mono title={row.hash}>{shortHash(row.hash)}</Mono>
          {time !== undefined && <> · {timeAgo(now, time)}</>}
        </span>
      </div>
      <ButtonLink to={`/x402/payment/${row.hash}`} $primary={state.attention} aria-label={`Open payment ${shortHash(row.hash)}`}>
        Open
      </ButtonLink>
    </Item>
  );
};

const Step: React.FC<{
  n: number;
  state: "done" | "current" | "todo";
  title: string;
  text: React.ReactNode;
  action?: React.ReactNode;
  error?: string | null;
}> = ({ n, state, title, text, action, error }) => (
  <StepRow $state={state} aria-current={state === "current" ? "step" : undefined} data-step-state={state}>
    <StepMark n={n} state={state} />
    <span className="what">
      <b>
        {title}
        {state === "done" && <span className="visually-hidden"> (done)</span>}
      </b>
      <span>{text}</span>
      {error && (
        <FieldError role="alert" style={{ marginTop: 4 }}>
          <Icon.alert />
          {error}
        </FieldError>
      )}
    </span>
    {action && <span className="act">{action}</span>}
  </StepRow>
);

const Intro = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px 20px;
  > .copy {
    flex: 1 1 280px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  h3 {
    font-size: 1.25rem;
  }
  p {
    color: var(--text-2);
  }
`;

const StepList = styled.ol`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

const StepRow = styled.li<{ $state: "done" | "current" | "todo" }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  padding: 14px 16px;
  border-radius: var(--r-lg);
  border: 1px solid transparent;
  background: var(--surface-2);
  ${({ $state }) =>
    $state === "current" &&
    css`
      background: var(--tint);
      border-color: var(--purple-2);
    `}
  .what {
    flex: 1 1 240px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .what > span {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  .act {
    flex: none;
  }
  .act button,
  .act a {
    min-height: 44px;
  }
  .quiet {
    font-weight: 600;
    font-size: var(--fs-sm);
  }
  @media (max-width: 640px) {
    .act {
      flex: 1 1 100%;
      padding-left: 44px;
    }
    .act > a:not(.quiet),
    .act > button {
      width: 100%;
    }
  }
`;

/** What sits at the foot of the card, whatever the card's height: the card fills its column. */
const Bottom = styled.div`
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  &:empty {
    display: none;
  }
  .further {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  .link {
    background: none;
    border: 0;
    padding: 0;
    outline: none;
    color: var(--blue);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .link:focus-visible {
    outline: 2px solid var(--purple-2);
  }
`;

const Watch = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 14px 16px;
  border: 1px dashed var(--stroke-strong);
  border-radius: var(--r-lg);
  background: var(--ground);
  font-size: var(--fs-sm);
  > span {
    flex: 1 1 300px;
    color: var(--text-2);
  }
  a {
    font-weight: 600;
  }
`;

const Items = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const Item = styled.li<{ $tone: string; $attention?: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface-2);
  border: 1px solid transparent;
  ${({ $attention, $tone }) =>
    $attention &&
    css`
      border-color: ${$tone === "err" ? "var(--err)" : "var(--blue)"};
    `}
  .body {
    flex: 1 1 280px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .body > p {
    font-size: var(--fs-sm);
  }
  .meta {
    color: var(--text-3);
    font-size: 0.8125rem;
  }
  @media (max-width: 640px) {
    > a {
      width: 100%;
    }
  }
`;
