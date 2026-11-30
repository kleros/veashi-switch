import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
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
import { chainNow, isFinal, nowView, pollMs, viewerOf, type FollowRead } from "../follow/model";
import { useClock, useFolder, useFollow } from "../follow/useFollow";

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
  }
  > button {
    flex: none;
    white-space: nowrap;
  }
`;

const FindBox = styled.div`
  margin: 0 0 var(--gap-card);
`;

const Fresh: React.FC<{ read: FollowRead; failedAt: number | null; error: string | null; refreshing: boolean }> = ({
  read,
  failedAt,
  error,
  refreshing,
}) => {
  const every = pollMs(read.status);
  return (
    <>
      <span data-testid="x402-fresh">
        Read from the chains at {clockTime(read.readAt)}.{" "}
        {refreshing ? "Reading again…" : every ? `Reads again every ${every / 1000} s.` : "Final: no more reads needed."}
      </span>
      {error && failedAt !== null && (
        <span className="stale" role="status">
          Could not refresh at {clockTime(failedAt)}: {error} Showing the last read.
        </span>
      )}
      {read.linksError && <span className="stale">Some transaction links could not be read: {read.linksError}</span>}
    </>
  );
};

/** One live payment. */
const Live: React.FC<{ hash: Hex }> = ({ hash }) => {
  const q = useFollow(hash);
  const { address } = useAccount();
  const read = q.data;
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
    if (q.isError) {
      return (
        <Callout tone="err" title="Could not read this payment" data-testid="x402-read-error">
          <p>{plainError(q.error)}</p>
          <p style={{ marginTop: 10 }}>
            <LibButton small variant="secondary" text="Try again" type="button" onClick={() => void q.refetch()} />
          </p>
        </Callout>
      );
    }
    return (
      <Panel data-testid="x402-loading">
        <Loader size="lg" label="Reading the payment on Arc Testnet…" />
      </Panel>
    );
  }
  return (
    <FollowView
      hash={hash}
      read={read}
      viewer={viewer}
      clockMs={clockMs}
      folder={{ data: folder.data, loading: folder.isLoading }}
      fresh={
        <Fresh
          read={read}
          error={q.isError ? plainError(q.error) : null}
          failedAt={q.isError ? q.errorUpdatedAt : null}
          refreshing={q.isFetching && !isFinal(read.status)}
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
      folder={{ data: folder.data, loading: folder.isLoading }}
      fresh={<Fresh read={read} error={null} failedAt={null} refreshing={false} />}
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
              Payment <span className="mono">{shortHash(hash)}</span> <span className="net">· Arc Testnet</span>
            </>
          ) : preview !== null ? (
            <>
              Payment preview <span className="net">· {preview}</span>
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
        <Callout tone="err" title="This is not a payment hash" data-testid="x402-bad-hash">
          <p>
            A payment hash is 0x followed by 64 hex characters, as in the link the buy page gives after a payment. Paste one
            above to open it.
          </p>
        </Callout>
      )}
    </Shell>
  );
};
