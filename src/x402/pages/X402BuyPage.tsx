import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import styled from "styled-components";
import { isHash, type Hex } from "viem";
import { findDeployment, type KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { ButtonLink, Callout, Icon, LibButton, PageHead, Shell } from "../../components/ui";
import { Loader } from "../../components/Loader";
import { shortHash } from "../../components/format";
import { arcClient, homeClient, x402Deployments, x402Reader } from "../clients";
import { X402 } from "../config";
import { buyPicture } from "../buy/buy";
import { BuyPanel, nativeUsdc, usdc, type BuyPhase, type Load } from "../buy/BuyPanel";
import { CheckPanel } from "../buy/CheckPanel";
import { disputeFundsFor, fundsFor, readBalance, readDisputeTerms, type DisputeTerms } from "../buy/costs";
import { checkFile, readAgreement } from "../buy/hash";
import {
  caseShort,
  formatDuration,
  offeredMoves,
  payoutOf,
  secondsLeft,
  stepOf,
  type LocalMove,
} from "../buy/model";
import { CourtPanel, CROSSING_NOTE, loopSubs, PayoutPanel } from "../buy/OutcomePanels";
import { Section, Steps, TxLink, type StepNotes } from "../buy/parts";
import { paymentRange } from "../buy/range";
import { RouteLoop } from "../buy/RouteLoop";
import { fetchOffer, SHOP_PATHS, ShopError, shopUrl, type ShopOffer } from "../buy/shop";
import { x402Signer } from "../buy/signer";
import { browserStore, type BuyStore, type PaymentRecord } from "../buy/store";
import { useArcWallet, type ArcWallet } from "../buy/useArcWallet";
import { useMoves } from "../buy/useMoves";
import { firstLine, isWalletRefusal } from "../buy/walletErrors";

// Buy a test picture: the guided flow of the x402 demo (design boards R2-Buy-step1, C2-C4). Step 1 buys; then the
// page is about one payment, `?payment=<hash>`, so a reload or a shared link comes back to it: check the file, release
// or dispute, follow the court, see the payout. Every figure is read live from the merchant's offer, Arc or Arbitrum.

/** One store per page load: IndexedDB, or memory when the browser refuses it (then a reload loses the files). */
let storeOnce: Promise<BuyStore> | undefined;
const getStore = () => (storeOnce ??= browserStore());

function useLoad<T>(load: () => Promise<T>, deps: React.DependencyList): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ state: "loading" });
    load().then(
      (value) => live && setState({ state: "ready", value }),
      (e: unknown) => live && setState({ state: "error", message: firstLine(e) }),
    );
    return () => {
      live = false;
    };
  }, [attempt, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return [state, () => setAttempt((a) => a + 1)];
}

export interface BalanceRead {
  /** The last balance read, native USDC (18 decimals); null until one answered. */
  value: bigint | null;
  /** Set while the latest read failed: `value`, if any, is from an earlier read and decides nothing. */
  error: string | null;
  retry(): void;
}

/** The visitor's native USDC on Arc, read again every 15 s (the faucet takes a moment) and when asked. */
function useBalance(wallet: ArcWallet): BalanceRead {
  const [value, setValue] = useState<bigint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const address = wallet.onArc ? wallet.address : null;
  useEffect(() => {
    setValue(null);
    setError(null);
  }, [address]);
  useEffect(() => {
    if (!address) return;
    let live = true;
    const read = () =>
      readBalance(address).then(
        (b) => {
          if (!live) return;
          setValue(b);
          setError(null);
        },
        (e: unknown) => live && setError(firstLine(e)),
      );
    void read();
    const id = window.setInterval(read, 15_000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [address, tick]);
  const retry = useCallback(() => setTick((t) => t + 1), []);
  return { value, error, retry };
}

/** The balance that may decide what the page offers: none while unread or while its latest read failed. */
const currentBalance = (wallet: ArcWallet, balance: BalanceRead) =>
  wallet.address && wallet.onArc && !balance.error ? balance.value : null;

/** A clock for the window's countdown: re-renders every second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [on]);
  return now;
}

function buyFailure(e: unknown): string {
  if (isWalletRefusal(e)) return "You declined the signature in your wallet. Nothing was paid.";
  if (e instanceof ShopError) return firstLine(e);
  const line = firstLine(e);
  if (/no auth-capture payment/i.test(line))
    return (
      "The merchant's offer is not one this page pays: it must go into the Kleros escrow on Arc, in USDC, for at most " +
      "0.01 USDC. Nothing was signed."
    );
  if (/failed to fetch|network/i.test(line))
    return "The demo merchant does not answer. Check your connection and try again. Nothing was paid.";
  return `The purchase stopped: ${line}`;
}

export const X402BuyPage: React.FC = () => {
  const [params] = useSearchParams();
  const asked = params.get("payment");
  const paymentHash = asked && isHash(asked) ? (asked.toLowerCase() as Hex) : null;
  const wallet = useArcWallet();
  const [offer, retryOffer] = useLoad(() => fetchOffer(), []);
  const [terms, retryTerms] = useLoad(() => readDisputeTerms(), []);
  const balance = useBalance(wallet);
  const price = offer.state === "ready" ? offer.value.priceUnits : X402.priceUnits;
  const fee = terms.state === "ready" ? terms.value.arbitrationCost : null;
  const funds = fundsFor(currentBalance(wallet, balance), price, fee);
  // After buying, the price has left the wallet: a dispute needs the fee and its gas only.
  const disputeFunds = disputeFundsFor(currentBalance(wallet, balance), fee);

  return (
    <Shell data-testid="x402-buy">
      {paymentHash ? (
        <PaymentFlow
          key={paymentHash}
          paymentHash={paymentHash}
          wallet={wallet}
          terms={terms.state === "ready" ? terms.value : null}
          termsError={terms.state === "error" ? terms.message : null}
          retryTerms={retryTerms}
          funds={disputeFunds}
          onMoved={balance.retry}
        />
      ) : (
        <BuyStep
          wallet={wallet}
          offer={offer}
          terms={terms}
          balance={wallet.address && wallet.onArc ? balance : null}
          funds={funds}
          retryOffer={retryOffer}
          retryTerms={retryTerms}
          invalidParam={asked !== null && !paymentHash ? asked : null}
        />
      )}
    </Shell>
  );
};

const BuyStep: React.FC<{
  wallet: ArcWallet;
  offer: Load<ShopOffer>;
  terms: Load<DisputeTerms>;
  balance: BalanceRead | null;
  funds: ReturnType<typeof fundsFor>;
  retryOffer(): void;
  retryTerms(): void;
  invalidParam: string | null;
}> = ({ wallet, offer, terms, balance, funds, retryOffer, retryTerms, invalidParam }) => {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<BuyPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const t = terms.state === "ready" ? terms.value : null;
  const price = offer.state === "ready" ? offer.value.priceUnits : X402.priceUnits;

  const buy = async () => {
    if (offer.state !== "ready") return;
    setError(null);
    setPhase("price");
    try {
      const [store, client] = await Promise.all([getStore(), wallet.client()]);
      const signer = x402Signer(client, { beforePrompt: () => setPhase("sign"), afterPrompt: () => setPhase("paying") });
      const result = await buyPicture({
        signer,
        store,
        url: shopUrl(SHOP_PATHS.picture),
        offerSha256: offer.value.sha256,
        offer: offer.value,
      });
      setPhase("saving");
      navigate(`/x402/buy?payment=${result.paymentHash}`, { state: { deliveryError: result.deliveryError, fromBuy: true } });
    } catch (e) {
      setError(buyFailure(e));
      setPhase("idle");
    }
  };

  return (
    <>
      <PageHead>
        <div>
          <h1>Buy a picture, let Kleros check it</h1>
          <p>
            Pay with x402 on Arc. The money waits in escrow. If the file is wrong, you dispute, and the Kleros court on
            Arbitrum decides who gets it; the answer comes back to Arc.
          </p>
        </div>
        <ButtonLink to="/x402">Back to home</ButtonLink>
      </PageHead>
      <Stack>
        {invalidParam && (
          <Callout tone="warn" title="That is not a payment hash">
            <p>
              <span className="mono">{invalidParam}</span> is not 0x and 64 hex characters. Buy a new picture below, or
              open a payment from the home page.
            </p>
          </Callout>
        )}
        <Steps current={1} />
        <BuyPanel
          offer={offer}
          terms={terms}
          wallet={wallet}
          balance={balance}
          funds={funds}
          phase={phase}
          error={error}
          onBuy={() => void buy()}
          onRetryOffer={retryOffer}
          onRetryTerms={retryTerms}
        />
        <Section aria-labelledby="route-h" data-testid="route-preview">
          <header>
            <div>
              <h2 id="route-h">Where the money and the case go</h2>
              <p>
                Without a dispute, the money stays in escrow and the merchant can collect it once the window closes. With
                one, the case makes this loop.
              </p>
            </div>
          </header>
          <RouteLoop
            progress={null}
            subs={loopSubs({
              amount: usdc(price),
              fee: t ? nativeUsdc(t.arbitrationCost) : null,
              court: t?.court ?? null,
              jurors: t?.jurors ?? null,
            })}
          />
          <p className="why">{CROSSING_NOTE}</p>
        </Section>
      </Stack>
    </>
  );
};

interface StatusRead {
  value?: KlerosX402PaymentStatus;
  /** When `value` was read, ms: the countdown runs on from the chain's `now` at that moment. */
  readAt: number;
  error?: string;
}

/** How long a payment Arc does not know is read again for, without a signature of it here to bound the wait. */
const NOT_FOUND_POLL_MS = 120_000;
/** After a signature's preApprovalExpiry the escrow takes no authorization: a minute more, then stop. */
const EXPIRY_MARGIN_S = 60;

/**
 * Re-read pace by stage: quick while the buyer can act, calm while the court works, never once settled. A payment Arc
 * does not show yet is read every 5 s only while it can still appear (`notFoundUntil`, ms).
 */
const pollMs = (s: KlerosX402PaymentStatus | undefined, notFoundUntil: number) =>
  !s || s.stage === "not-found"
    ? Date.now() < notFoundUntil
      ? 5_000
      : null
    : s.stage === "window-open"
      ? 15_000
      : s.stage === "in-court" || s.stage === "case-not-opened"
        ? 30_000
        : s.stage === "window-closed"
          ? 60_000
          : null;

const PaymentFlow: React.FC<{
  paymentHash: Hex;
  wallet: ArcWallet;
  terms: DisputeTerms | null;
  termsError: string | null;
  retryTerms(): void;
  /** Whether the wallet pays a dispute now: the fee and its gas (disputeFundsFor). */
  funds: ReturnType<typeof fundsFor>;
  onMoved(): void;
}> = ({ paymentHash, wallet, terms, termsError, retryTerms, funds, onMoved }) => {
  const [record, setRecord] = useState<PaymentRecord | undefined>();
  const [recordRead, setRecordRead] = useState(false);
  // Set by the buy step when the paid answer came but its file could not be read or kept in this browser.
  const arrival = useLocation().state as { deliveryError?: string; fromBuy?: boolean } | null;
  const [read, setRead] = useState<StatusRead>({ readAt: 0 });
  const [local, setLocal] = useState<LocalMove>(null);

  useEffect(() => {
    let live = true;
    getStore()
      .then((s) => s.get(paymentHash))
      .then(
        (r) => live && (setRecord(r), setRecordRead(true)),
        () => live && setRecordRead(true),
      );
    return () => {
      live = false;
    };
  }, [paymentHash]);

  // the verdict needs the received file; the promised hash only the agreement (or the offer read before buying)
  const check = useMemo(
    () => (record?.delivered ? checkFile(record.delivered.sha256, record.agreement, record.offerSha256) : null),
    [record],
  );
  const offeredSha =
    check?.offered ?? (record?.agreement ? readAgreement(record.agreement).sha256 : undefined) ?? record?.offerSha256 ?? null;

  // Reads start shortly before the signature, not at the deploy blocks (see range.ts): its time comes from this
  // browser's receipt, or for a payment opened from a link, from the payment on Arc.
  const [range, setRange] = useState<Awaited<ReturnType<typeof paymentRange>> | null>(null);
  useEffect(() => {
    if (!recordRead) return;
    let live = true;
    const home = findDeployment(X402.network, x402Deployments);
    const local = record?.receipt?.paymentInfo.preApprovalExpiry;
    const expiry =
      local !== undefined
        ? Promise.resolve(local)
        : x402Reader.payment(paymentHash).then(
            (p) => (p.status === "None" ? undefined : p.paymentInfo.preApprovalExpiry),
            () => undefined,
          );
    void expiry
      .then((e) =>
        paymentRange(e, {
          arc: arcClient,
          arcFloor: X402.operatorFromBlock,
          home: homeClient,
          homeFloor: home?.kind === "gateway" ? home.homeFromBlock : 0n,
        }),
      )
      .then((r) => live && setRange(r));
    return () => {
      live = false;
    };
  }, [recordRead]); // eslint-disable-line react-hooks/exhaustive-deps

  // A payment Arc does not show yet: read again until the signature kept here expires, or for two minutes.
  const [openedAt] = useState(() => Date.now());
  const signedExpiry = record?.receipt?.paymentInfo.preApprovalExpiry;
  const notFoundUntil =
    signedExpiry !== undefined ? (Number(signedExpiry) + EXPIRY_MARGIN_S) * 1000 : openedAt + NOT_FOUND_POLL_MS;

  const reread = useCallback(async () => {
    if (!range) return;
    try {
      const value = await x402Reader.status(paymentHash, range);
      setRead({ value, readAt: Date.now() });
    } catch (e) {
      setRead((prev) => ({ ...prev, error: firstLine(e) }));
    }
  }, [paymentHash, range]);

  const status = read.value;
  const pace = pollMs(status, notFoundUntil);
  useEffect(() => {
    void reread();
  }, [reread]);
  useEffect(() => {
    if (pace === null || !range) return;
    const id = window.setTimeout(() => void reread(), pace);
    return () => window.clearTimeout(id);
  }, [reread, pace, read, range]);

  const windowOpen = status?.payment?.status === "Authorized";
  const now = useNow(!!windowOpen);
  const left = status?.payment ? secondsLeft(status.payment.disputeWindowEnd, status.now, read.readAt, now) : 0;
  // At zero the chain decides: read it again rather than trust the local clock.
  useEffect(() => {
    if (windowOpen && left === 0 && read.readAt > 0) void reread();
  }, [windowOpen, left === 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const moved = useCallback(
    (m: LocalMove) => {
      setLocal(m);
      onMoved();
      void reread();
    },
    [onMoved, reread],
  );
  const moves = useMoves(paymentHash, wallet, moved);

  // The court could not open the case and Arc reopened the window: the finished dispute gives way to a new choice.
  const reopenedID = status?.dispute?.step === "reopened" ? status.dispute.disputeID : undefined;
  const { reset: resetMoves } = moves;
  useEffect(() => {
    if (reopenedID === undefined) return;
    setLocal((l) => (l?.kind === "disputed" && l.disputeID === reopenedID ? null : l));
    resetMoves();
  }, [reopenedID, resetMoves]);

  // Focus follows the page: to the title when the purchase opened it, to the new panel when a move finished.
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (arrival?.fromBuy) titleRef.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = local?.kind === "disputed" ? "court-h" : local?.kind === "released" ? "payout-h" : null;
    const heading = id ? document.getElementById(id) : null;
    if (!heading) return;
    heading.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    heading.focus({ preventScroll: true });
  }, [local?.kind]);

  const signedAmount = record?.receipt ? BigInt(record.receipt.paymentInfo.maxAmount) : X402.priceUnits;
  const amountUnits = status?.payment?.authorizedAmount ?? signedAmount;
  const amount = usdc(amountUnits);
  // The fee a dispute from this page paid, as confirmed; else the current quote.
  const feeWei = local?.kind === "disputed" && local.fee !== undefined ? local.fee : terms?.arbitrationCost;
  const fee = feeWei !== undefined ? nativeUsdc(feeWei) : null;
  const hasFiles = !!record?.agreement && !!record?.delivered;
  const noFile = !!record?.agreement && !record.delivered && (record.receipt?.status ?? 0) !== 200;
  const offered = offeredMoves(status, left, wallet.address, wallet.onArc, hasFiles);
  if (offered.open && noFile && offered.reason?.startsWith("This browser does not hold"))
    offered.reason = "The merchant sent no file for this payment, so this page cannot open a dispute for it.";
  const step = stepOf(status, local);
  const payout = payoutOf(status, local, amount);
  const settled = status?.stage === "settled";
  const found = !!status && status.stage !== "not-found";
  const released = local?.kind === "released" || status?.outcome === "released-early";
  const disputed = !!status?.dispute || local?.kind === "disputed";
  const closed = settled || status?.stage === "window-closed";
  // notes only for what Arc showed: nothing while loading or for a hash it does not know
  const notes: StepNotes = found
    ? {
        1: "paid",
        2: released ? "released" : disputed ? "disputed" : "no dispute",
        3: status?.dispute?.step === "executed" ? "ruled" : closed && !disputed ? "no case" : undefined,
      }
    : {};
  // the Check panel stays while the buyer can act, while a move runs or shows its result, and as the record of the file
  const showCheck = step === 2 || moves.state.kind !== "idle" || hasFiles || offered.open;
  const loading = !status && !read.error;

  return (
    <>
      <PageHead>
        <div>
          <h1 ref={titleRef} tabIndex={-1}>
            Payment{" "}
            <span className="mono" style={{ whiteSpace: "nowrap" }} title={paymentHash}>
              {shortHash(paymentHash)}
            </span>{" "}
            <TitleNet>
              <span className="sep">· </span>Arc Testnet
            </TitleNet>
          </h1>
          <StatusLine status={status} left={left} local={local} loading={loading} />
        </div>
        <ButtonLink to="/x402">Back to home</ButtonLink>
      </PageHead>
      <Stack>
        <Steps current={step} notes={notes} finished={step === 4 && settled} />
        {read.error && (
          <Callout tone="err" title="Arc did not answer" data-testid="status-error">
            <p>The payment could not be read: {read.error}</p>
            <p style={{ marginTop: 8 }}>
              <LibButton small variant="secondary" type="button" text="Read it again" onClick={() => void reread()} />
            </p>
          </Callout>
        )}
        {loading && <Loader label="Reading the payment on Arc…" size="lg" data-testid="status-loading" />}
        {status?.stage === "not-found" && (
          <NotFound record={record} recordRead={recordRead} polling={pace !== null} onReread={() => void reread()} />
        )}
        {arrival?.deliveryError && !record?.delivered && (
          <Callout tone="warn" title="Paid, but the file is not in this browser" data-testid="delivery-error">
            <p>{arrival.deliveryError}</p>
            <p style={{ marginTop: 8 }}>
              The payment is in escrow all the same. This page cannot show the file or open a dispute with it.
            </p>
          </Callout>
        )}
        {record?.receipt && status && record.receipt.status !== 200 && status.stage !== "not-found" && (
          <Callout tone="warn" title="The merchant took the payment but sent no file" data-testid="no-file">
            <p>
              Arc shows the payment in escrow, but the merchant's answer was{" "}
              {record.receipt.status ? `status ${record.receipt.status}` : "lost on the way"}. The merchant did not deliver.
              If you do nothing, it can collect the money once the window closes, and this page cannot open a dispute
              without the file. Releasing pays the merchant now.
            </p>
          </Callout>
        )}
        {status && step === 3 && (
          <CourtPanel
            paymentHash={paymentHash}
            status={status}
            local={local}
            amount={amount}
            fee={fee}
            court={terms?.court ?? null}
            jurors={terms?.jurors ?? null}
          />
        )}
        {status && step === 4 && (
          <PayoutPanel paymentHash={paymentHash} status={status} local={local} payout={payout} amount={amount} fee={fee} />
        )}
        {status && status.stage !== "not-found" && showCheck && (
          <CheckPanel
            key={paymentHash}
            paymentHash={paymentHash}
            amount={amount}
            record={record}
            check={check}
            offeredSha={offeredSha}
            noFile={noFile}
            offered={offered}
            terms={terms}
            termsError={termsError}
            onRetryTerms={retryTerms}
            funds={funds}
            move={moves.state}
            wallet={wallet}
            onRelease={() => void moves.release()}
            onDispute={() => record && void moves.dispute(record, amountUnits)}
            onBack={moves.reset}
          />
        )}
        {record?.receipt?.settlement?.transaction && (
          <p className="why" data-testid="authorize-tx">
            The merchant's server put your payment on Arc in <TxLink hash={record.receipt.settlement.transaction} />.
          </p>
        )}
      </Stack>
    </>
  );
};

const StatusLine: React.FC<{ status?: KlerosX402PaymentStatus; left: number; local: LocalMove; loading: boolean }> = ({
  status,
  left,
  local,
  loading,
}) => {
  // While loading, the page body shows the one loading line.
  if (loading || !status) return null;
  const s = status.stage;
  if (local?.kind === "released" && s === "window-open")
    return (
      <Line className="ok" data-testid="status-line">
        <Icon.check /> Released to the merchant
      </Line>
    );
  if (local?.kind === "disputed" && s === "window-open")
    return (
      <Line className="court" data-testid="status-line">
        <Icon.clock /> {caseShort("sent")}
      </Line>
    );
  switch (s) {
    case "window-open":
      return (
        <Line className="warn" data-testid="status-line">
          <Icon.clock /> Dispute window open · {formatDuration(left)} left
        </Line>
      );
    case "window-closed":
      return (
        <Line data-testid="status-line">
          <Icon.info /> Window closed · the merchant can collect
        </Line>
      );
    case "in-court":
    case "case-not-opened":
      return (
        <Line className="court" data-testid="status-line">
          <Icon.clock /> {s === "in-court" ? caseShort(status.dispute?.step) : "The court could not open the case"}
        </Line>
      );
    case "settled":
      return (
        <Line className="ok" data-testid="status-line">
          <Icon.check /> {payoutOf(status, local, "").title}
        </Line>
      );
    case "not-found":
      return (
        <Line data-testid="status-line">
          <Icon.info /> Not on Arc yet
        </Line>
      );
  }
};

const NotFound: React.FC<{ record?: PaymentRecord; recordRead: boolean; polling: boolean; onReread(): void }> = ({
  record,
  recordRead,
  polling,
  onReread,
}) => {
  const expiry = record?.receipt?.paymentInfo.preApprovalExpiry;
  const until = expiry ? new Date(Number(expiry) * 1000) : null;
  if (!recordRead) return null;
  const again = polling ? (
    " This page reads Arc again every few seconds."
  ) : (
    <>
      {" "}
      <LibButton small variant="secondary" type="button" text="Read it again" onClick={onReread} />
    </>
  );
  return (
    <Callout tone="info" title="Arc shows no payment with this hash yet" data-testid="not-found">
      {record ? (
        <p>
          You signed it in this browser.{" "}
          {until && until.getTime() > Date.now()
            ? `Your signature stays valid until ${until.toLocaleTimeString("en-GB")}; ` +
              "if no payment shows by then, nothing was taken."
            : "Your signature has expired, so nothing more can be taken with it."}
          {again}
        </p>
      ) : (
        <p>
          Check the hash, or open the payment from the home page. If you just paid, it can take a few seconds to show.
          {again}
        </p>
      )}
    </Callout>
  );
};

/** The network in the title: on a phone on its own line, without the separator, never a line that starts with "·". */
const TitleNet = styled.span`
  white-space: nowrap;
  @media (max-width: 640px) {
    display: block;
    .sep {
      display: none;
    }
  }
`;

const Stack = styled.div`
  display: grid;
  gap: var(--gap-card);
  min-width: 0;
  .why {
    color: var(--text-3);
    font-size: var(--fs-sm);
  }
`;

const Line = styled.p`
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  color: var(--text-2);
  svg {
    width: 18px;
    height: 18px;
    flex: none;
  }
  &.warn {
    color: var(--warn);
  }
  &.ok {
    color: var(--ok);
  }
  &.court {
    color: var(--purple-2);
  }
`;
