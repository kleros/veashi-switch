import React, { useState } from "react";
import { Link } from "react-router-dom";
import styled from "styled-components";
import type { Address } from "viem";
import { shortHash } from "../../components/format";
import { Callout, LibButton } from "../../components/ui";
import { FEED_STEP, coverText, shortLeft, timeAgo } from "./feedModel";
import { ColHead, Column, HomeCard, Mono, SkeletonLine, ToneDot } from "./homeUi";
import { BUSY_TEXT, sameAddress, useAfter, type Feed, type FeedItem } from "./hooks";
import { OpenPayment } from "./OpenPayment";

/** Every payment on our operator, newest first: the recent window, the seed payments, and older pages on demand. */
export const LiveFeed: React.FC<{ feed: Feed; you?: Address; now: number }> = ({ feed, you, now }) => {
  const [shown, setShown] = useState(FEED_STEP);
  const { data, items } = feed;
  const hidden = items.length - shown;
  const showMore = () => {
    setShown((n) => n + FEED_STEP);
    if (hidden <= 0) feed.older();
  };
  // The dot is green only while every part of the feed reads: the events, and each row's payment and court progress.
  const down =
    !!feed.error ||
    feed.stale ||
    !!data?.logsError ||
    items.some((i) => i.state.key === "unreadable" || (!!i.read?.disputeError && !i.read.dispute));
  const slow = useAfter(5_000);
  return (
    <Column aria-labelledby="feed-h" data-testid="live-feed">
      <ColHead>
        <h2 id="feed-h">
          <LiveDot $down={down} aria-hidden="true" />
          Live on the escrow
        </h2>
      </ColHead>
      <HomeCard>
        <p className="sub" style={{ fontSize: "var(--fs-sm)" }}>
          What other buyers are doing right now. Open any of them to follow its case.
        </p>
        {feed.error ? (
          <Callout tone="err" title="The live feed did not load" data-testid="feed-error">
            <p>{feed.error}</p>
            <Retry onClick={feed.retry} />
          </Callout>
        ) : !data ? (
          <>
            <Rows aria-busy="true" aria-label="Loading the live feed" data-testid="feed-loading">
              {[78, 64, 70, 58].map((w) => (
                <li key={w}>
                  <ToneDot $tone="idle" />
                  <span className="text">
                    <SkeletonLine $w={`${w}%`} $h={14} />
                    <SkeletonLine $w="40%" $h={11} />
                  </span>
                </li>
              ))}
            </Rows>
            {slow && (
              <p className="muted" role="status" style={{ fontSize: "var(--fs-sm)" }}>
                {BUSY_TEXT}
              </p>
            )}
          </>
        ) : (
          <>
            {data.logsError && (
              <Callout tone="warn" title="Recent payments did not load" data-testid="feed-logs-error">
                <p>The Arc test network did not send the latest payments, so this list may miss some.</p>
                <Retry onClick={feed.retry} />
              </Callout>
            )}
            {items.length === 0 ? (
              <p className="muted" data-testid="feed-empty">
                No payments yet. Buy a test picture to make the first one.
              </p>
            ) : (
              <Rows data-testid="feed-rows">
                {items.slice(0, shown).map((item) => (
                  <Row key={item.row.hash} item={item} mine={sameAddress(item.payer, you)} now={now} />
                ))}
              </Rows>
            )}
          </>
        )}
        {data && (
          <Foot>
            {/* With the recent payments unread, "every payment since..." would not be true: the callout above says so. */}
            {!data.logsError && (
              <span className="muted" data-testid="feed-cover">
                {coverText(data.pages, data.reachedStart)}
                {feed.stale && ". Not updating: the network did not answer, trying again"}
              </span>
            )}
            {(hidden > 0 || !data.reachedStart) && (
              <LibButton
                small
                variant="secondary"
                type="button"
                text="Show older payments"
                isLoading={feed.olderBusy}
                disabled={feed.olderBusy}
                onClick={showMore}
                data-testid="feed-older"
              />
            )}
            {feed.olderError && (
              <p className="err" role="alert">
                Older payments did not load: {feed.olderError}
              </p>
            )}
          </Foot>
        )}
        {/* Without a wallet the start card carries this form (board R2-H2): the feed stays as tall as its rows. */}
        {you && (
          <Open>
            <OpenPayment label="Paid from another device? Open any payment by its ID" />
          </Open>
        )}
      </HomeCard>
    </Column>
  );
};

const Retry: React.FC<{ onClick(): void }> = ({ onClick }) => (
  <LibButton small variant="secondary" type="button" text="Try again" onClick={onClick} style={{ marginTop: 10 }} />
);

const Row: React.FC<{ item: FeedItem; mine: boolean; now: number }> = ({ item, mine, now }) => {
  const { row, state, time } = item;
  return (
    <li data-testid="feed-row" data-state={state.key}>
      <ToneDot $tone={state.tone} aria-hidden="true" />
      <span className="text">
        <span>
          <Link to={`/x402/payment/${row.hash}`}>{state.feed}</Link>
          {mine && <span className="you"> (you)</span>}
        </span>
        <span className="meta">
          <Mono title={row.hash}>{shortHash(row.hash)}</Mono>
          {time !== undefined && <> · {timeAgo(now, time)}</>}
          {state.windowEnd !== undefined && state.windowEnd > now && <> · closes in {shortLeft(state.windowEnd - now)}</>}
        </span>
      </span>
    </li>
  );
};

const LiveDot = styled.span<{ $down: boolean }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${({ $down }) => ($down ? "var(--warn)" : "var(--ok)")};
`;

const Rows = styled.ol`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  li {
    display: flex;
    gap: 12px;
    padding: 12px 0;
    border-bottom: 1px solid var(--stroke);
  }
  li:first-child {
    padding-top: 0;
  }
  li:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
  li > span[aria-hidden] {
    margin-top: 7px;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  a {
    color: var(--text);
    text-decoration: none;
  }
  a:hover {
    color: var(--blue);
    text-decoration: underline;
  }
  .you {
    color: var(--blue);
    font-weight: 600;
  }
  .meta {
    color: var(--text-3);
    font-size: 0.8125rem;
  }
`;

const Open = styled.div`
  padding-top: 16px;
  border-top: 1px solid var(--stroke);
`;

const Foot = styled.div`
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--stroke);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  font-size: var(--fs-sm);
  .err {
    width: 100%;
    color: var(--err);
  }
`;
