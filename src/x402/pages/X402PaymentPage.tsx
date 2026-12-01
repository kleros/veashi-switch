import React, { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import styled from "styled-components";
import type { Hex } from "viem";
import { useAccount } from "wagmi";
import { plainError } from "../../components/errors";
import { clockTime, shortHash } from "../../components/format";
import { Loader } from "../../components/Loader";
import { Callout, LibButton, PageHead, Panel, Shell } from "../../components/ui";
import { FindPayment, isPaymentHash } from "../follow/FindPayment";
import { FollowView } from "../follow/FollowView";
import type { FixtureName } from "../follow/fixtures";
import { chainNow, nowView, pollMs, viewerOf, type FollowRead } from "../follow/model";
import { NOT_FOUND_MS, useClock, useFolder, useFollow } from "../follow/useFollow";

// /x402/payment/:paymentHash: one x402 payment on Arc and, once disputed, its case at Kleros Court on Arbitrum
// Sepolia, read live from both chains. The page only reads; it never asks for a wallet signature.

const Head = styled(PageHead)`
  align-items: center;
  h1 {
    min-width: 0;
  }
  h1 .mono {
    white-space: nowrap;
  }
  h1 .net {
    font-weight: 400;
    color: var(--text-2);
    white-space: nowrap;
  }
  /* On a phone the network gets its own line, without the separator, instead of a line that starts with "·" */
  @media (max-width: 640px) {
    h1 .net {
      display: block;
    }
    h1 .sep {
      display: none;
    }
  }
  > button {
    flex: none;
    white-space: nowrap;
  }
`;

const FindBox = styled.div`
  margin: 0 0 var(--gap-card);
`;

const Fresh: React.FC<{
  read: FollowRead;
  failedAt: number | null;
  error: string | null;
  refreshing: boolean;
  /** How often the page reads again, or null when it stopped. */
  every: number | null;
  linksLoading?: boolean;
  onReread?: () => void;
}> = ({ read, failedAt, error, refreshing, every, linksLoading, onReread }) => {
  const notFound = read.status.stage === "not-found";
  return (
    <>
      <span data-testid="x402-fresh">
        Read at {clockTime(read.readAt)} ·{" "}
        {refreshing
          ? "reading again…"
          : every
            ? `again every ${every / 1000} s`
            : notFound
              ? `stopped after ${NOT_FOUND_MS / 60_000} min`
              : "final"}
        {!refreshing && !every && notFound && onReread && (
          <>
            {" "}
            <LibButton small variant="secondary" text="Read it again" type="button" onClick={onReread} />
          </>
        )}
      </span>
      {linksLoading && <span>Loading links…</span>}
      {error && failedAt !== null && (
        <span className="stale" role="status">
          Refresh failed at {clockTime(failedAt)}, showing the last read: {error}
        </span>
      )}
      {/* The links read failed (a test network's RPC refused or timed out), not the visitor: say what is missing, and
          when it is read again. A final payment is not read again by itself. */}
      {read.linksError && (
        <span className="stale" title={read.linksError} data-testid="x402-links-error">
          {read.status.dispute ? "Links and bridges" : "Links"} not read yet: the test network did not answer.{" "}
          {every ? (
            `Trying again every ${every / 1000} s.`
          ) : onReread ? (
            <LibButton small variant="secondary" text="Read it again" type="button" onClick={onReread} />
          ) : null}
        </span>
      )}
    </>
  );
};

/** True once `ms` have passed since mount: a slow first read says why it waits. */
function useSlow(ms: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), ms);
    return () => window.clearTimeout(id);
  }, [ms]);
  return slow;
}

/** One live payment. */
const Live: React.FC<{ hash: Hex }> = ({ hash }) => {
  const { query: q, read, linksLoading, notFoundPolling } = useFollow(hash);
  const { address } = useAccount();
  const slow = useSlow(6_000);
  const viewer = read ? viewerOf(read.status, address) : "visitor";
  const uri = read?.status.payment?.agreementURI;
  const folder = useFolder(uri || undefined, read?.status.payment?.paymentInfo.salt);
  const windowEnd = read ? nowView(read, viewer).windowEnd : undefined;
  const clockMs = useClock(windowEnd !== undefined);
  // The window closing changes the stage: read again once it has.
  const askedAt = useRef<number | null>(null);
  useEffect(() => {
    if (!read || windowEnd === undefined || q.isFetching) return;
    if (chainNow(read, clockMs) >= windowEnd + 2 && askedAt.current !== windowEnd) {
      askedAt.current = windowEnd;
      void q.refetch();
    }
  }, [read, windowEnd, clockMs, q]);

  if (!read) {
    if (q.isError && !q.isFetching) {
      return (
        <Callout tone="err" title="Could not read this payment" data-testid="x402-read-error">
          <p>{plainError(q.error)} Retrying every 20 s.</p>
          <p style={{ marginTop: 10 }}>
            <LibButton small variant="secondary" text="Try again now" type="button" onClick={() => void q.refetch()} />
          </p>
        </Callout>
      );
    }
    return (
      <Panel data-testid="x402-loading">
        <Loader size="lg" label="Reading the payment…" />
        {(slow || q.failureCount > 0) && (
          <p style={{ marginTop: 12, color: "var(--text-2)" }} role="status">
            The testnet is slow right now; still reading.
          </p>
        )}
      </Panel>
    );
  }
  const every = read.status.stage === "not-found" ? (notFoundPolling ? pollMs(read.status) : null) : pollMs(read.status);
  return (
    <FollowView
      hash={hash}
      read={read}
      viewer={viewer}
      clockMs={clockMs}
      folder={{ data: folder.data, loading: folder.isLoading, refreshing: folder.isFetching, onRetry: () => void folder.refetch() }}
      fresh={
        <Fresh
          read={read}
          error={q.isError ? plainError(q.error) : null}
          failedAt={q.isError ? q.errorUpdatedAt : null}
          refreshing={q.isFetching && every !== null}
          every={every}
          linksLoading={linksLoading}
          onReread={() => void q.refetch()}
        />
      }
    />
  );
};

/** Development only (`yarn dev`): every state the reader can return, from the model tests' fixtures. */
const Preview: React.FC<{ name: string }> = ({ name }) => {
  const [mod, setMod] = useState<typeof import("../follow/fixtures") | null>(null);
  const [loadedAt] = useState(() => Date.now());
  useEffect(() => {
    if (import.meta.env.DEV) void import("../follow/fixtures").then(setMod);
  }, []);
  const { address } = useAccount();
  const fixture = mod?.FIXTURES[name as FixtureName];
  const read = fixture && { ...fixture, readAt: loadedAt };
  const folder = useFolder(read?.status.payment?.agreementURI || undefined, read?.status.payment?.paymentInfo.salt);
  const windowEnd = read ? nowView(read, "visitor").windowEnd : undefined;
  const clockMs = useClock(windowEnd !== undefined);
  if (!mod) return <Loader label="Loading the preview…" />;
  if (!read) {
    return (
      <Callout tone="info" title="Preview states">
        <p>{Object.keys(mod.FIXTURES).join(", ")}</p>
      </Callout>
    );
  }
  return (
    <FollowView
      hash={`0x${"0".repeat(60)}9c2e`}
      read={read}
      viewer={viewerOf(read.status, address)}
      clockMs={clockMs}
      folder={{ data: folder.data, loading: folder.isLoading, refreshing: folder.isFetching, onRetry: () => void folder.refetch() }}
      fresh={<Fresh read={read} error={null} failedAt={null} refreshing={false} every={pollMs(read.status)} />}
    />
  );
};

export const X402PaymentPage: React.FC = () => {
  const { paymentHash = "" } = useParams();
  const preview = import.meta.env.DEV && paymentHash.startsWith("preview-") ? paymentHash.slice("preview-".length) : null;
  const valid = isPaymentHash(paymentHash);
  const hash = valid ? (paymentHash.toLowerCase() as Hex) : null;
  const [findOpen, setFindOpen] = useState(!valid && preview === null);
  useEffect(() => setFindOpen(!valid && preview === null), [valid, preview]);
  return (
    <Shell>
      <Head>
        <h1>
          {hash ? (
            <>
              Payment <span className="mono">{shortHash(hash)}</span> <span className="net"><span className="sep">· </span>Arc Testnet</span>
            </>
          ) : preview !== null ? (
            <>
              Payment preview <span className="net"><span className="sep">· </span>{preview}</span>
            </>
          ) : (
            "Find a payment"
          )}
        </h1>
        {(hash || preview !== null) && (
          <LibButton
            variant="secondary"
            text="Find a payment"
            type="button"
            aria-expanded={findOpen}
            onClick={() => setFindOpen((o) => !o)}
            data-testid="x402-find-toggle"
          />
        )}
      </Head>
      {findOpen && (
        <FindBox>
          <FindPayment autoFocus={!!hash} onDone={() => setFindOpen(false)} />
        </FindBox>
      )}
      {preview !== null ? (
        <Preview name={preview} />
      ) : hash ? (
        <Live key={hash} hash={hash} />
      ) : (
        <Callout tone="err" title="This is not a payment ID" data-testid="x402-bad-hash">
          <p>
            A payment ID is 0x and 64 hex characters. Paste one above, or <Link to="/x402">see the live payments</Link>.
          </p>
        </Callout>
      )}
    </Shell>
  );
};
