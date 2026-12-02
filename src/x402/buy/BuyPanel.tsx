// Step 1: the offer and the visitor's way to it. The picture (blurred until bought), its price and the terms read
// live as a compact list (escrow, window, court, jurors, dispute fee, dispute gas), then three things to have ready
// (a wallet, Arc, test USDC) and the one signature that pays. Explanations live in "How it works", not here.
import React from "react";
import styled from "styled-components";
import { Callout, Icon, LibButton } from "../../components/ui";
import { Loader } from "../../components/Loader";
import { formatAmount, formatBalance, shortAddress } from "../../components/format";
import { X402 } from "../config";
import { DISPUTE_GAS_ALLOWANCE, shortfallFor, type DisputeTerms, type Funds } from "./costs";
import { formatDuration } from "./model";
import { ActionBar, arcAddress, Ext, Facts, Phases, Section, type PhaseRow } from "./parts";
import type { ShopOffer } from "./shop";
import type { ArcWallet } from "./useArcWallet";
import promisedPicture from "./promised-bulb.png";

export type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

export type BuyPhase = "idle" | "price" | "sign" | "paying" | "saving";

const PHASE_ROWS: { key: BuyPhase; text: string }[] = [
  { key: "price", text: "Reading the merchant's price" },
  { key: "sign", text: "Confirm the signature in your wallet" },
  { key: "paying", text: "The merchant sends your payment to Arc and the file to you" },
  { key: "saving", text: "Checking the file" },
];

export function buyPhaseRows(phase: BuyPhase): PhaseRow[] {
  const at = PHASE_ROWS.findIndex((r) => r.key === phase);
  return PHASE_ROWS.map((r, i) => ({ key: r.key, text: r.text, state: i < at ? "done" : i === at ? "now" : "todo" }));
}

export const usdc = (units: bigint) => formatAmount(units, X402.usdcDecimals, "USDC");
export const nativeUsdc = (wei: bigint) => formatAmount(wei, 18, "USDC");
/** The gas a dispute transaction may cost at most, as the funds check counts it ("0.03 USDC"). */
export const disputeGas = () => nativeUsdc(DISPUTE_GAS_ALLOWANCE);

export const BuyPanel: React.FC<{
  offer: Load<ShopOffer>;
  terms: Load<DisputeTerms>;
  wallet: ArcWallet;
  /** The visitor's balance read, null until connected on Arc. */
  balance: { value: bigint | null; error: string | null; retry(): void } | null;
  funds: Funds;
  phase: BuyPhase;
  error: string | null;
  onBuy(): void;
  onRetryOffer(): void;
  onRetryTerms(): void;
}> = ({ offer, terms, wallet, balance, funds, phase, error, onBuy, onRetryOffer, onRetryTerms }) => {
  const price = offer.state === "ready" ? offer.value.priceUnits : X402.priceUnits;
  const t = terms.state === "ready" ? terms.value : null;
  const busy = phase !== "idle";
  const unread = terms.state === "loading" ? "…" : "Unknown";
  const ready = offer.state === "ready" && !!wallet.address && wallet.onArc && funds !== "empty" && funds !== "unknown";
  // What the visitor still needs before paying, said with how paying works in one line: "Connect a wallet; then one
  // free signature, no gas." A problem to fix first (an unread balance or offer) is the line on its own.
  const next = !wallet.address
    ? "Connect a wallet"
    : !wallet.onArc
      ? "Switch your wallet to Arc Testnet"
      : funds === "unknown" && !balance?.error
        ? "Reading your balance"
        : funds === "empty"
          ? `Your wallet needs at least ${usdc(price)}`
          : null;
  const blocked =
    funds === "unknown" && balance?.error
      ? "Your balance could not be read. Read it again above."
      : offer.state !== "ready"
        ? "The merchant's offer has not loaded."
        : null;
  const line =
    !error && next ? `${next}; then one free signature, no gas.` : ((!error && blocked) || "One free signature, no gas.");
  return (
    <Section aria-labelledby="buy-h" data-testid="buy-panel">
      <header>
        <div>
          <h2 id="buy-h">Buy</h2>
          <p>The merchant sends the wrong file sometimes, on purpose.</p>
        </div>
        <Testnet title="Public testnets only: test tokens have no value">Test tokens only</Testnet>
      </header>

      <Offer>
        <div className="pic">
          <img src={promisedPicture} alt="Blurred preview of the picture on sale, a lit light bulb" width={128} height={128} />
        </div>
        <div className="what">
          <h3>Lit bulb</h3>
          <p className="price" data-testid="price">
            {usdc(price)}
          </p>
          {offer.state === "ready" ? (
            <p className="hash">
              PNG · SHA-256{" "}
              <span className="mono" title={offer.value.sha256}>
                {`${offer.value.sha256.slice(0, 8)}…${offer.value.sha256.slice(-8)}`}
              </span>
            </p>
          ) : offer.state === "loading" ? (
            <Loader label="Reading the merchant's offer…" />
          ) : null}
        </div>
        <Facts $min={180} className="terms" data-testid="terms">
          <div>
            <dt>Held in</dt>
            <dd>
              <Ext href={arcAddress(X402.escrow)}>
                Escrow <span className="mono">{shortAddress(X402.escrow)}</span>
              </Ext>
            </dd>
          </div>
          <div>
            <dt>Dispute window</dt>
            <dd>{t ? formatDuration(Number(t.disputeWindow)) : unread}</dd>
          </div>
          <div>
            <dt>Court</dt>
            <dd>{t?.court != null ? `Kleros court ${t.court}` : unread}</dd>
          </div>
          <div>
            <dt>Jurors</dt>
            <dd>{t?.jurors != null ? String(t.jurors) : unread}</dd>
          </div>
          <div>
            <dt>Dispute fee</dt>
            <dd>{t ? `${nativeUsdc(t.arbitrationCost)}, not returned` : unread}</dd>
          </div>
          <div>
            <dt>Dispute gas</dt>
            <dd>up to {disputeGas()}</dd>
          </div>
        </Facts>
      </Offer>

      {offer.state === "error" && (
        <Callout tone="err" title="The merchant's offer did not load" data-testid="offer-error">
          <p>{offer.message}</p>
          <p style={{ marginTop: 8 }}>
            <LibButton small variant="secondary" type="button" text="Try again" onClick={onRetryOffer} />
          </p>
        </Callout>
      )}
      {terms.state === "error" && (
        <Callout tone="warn" title="Arc did not answer" data-testid="terms-error">
          <p>Window, court and fee unread: {terms.message}</p>
          <p style={{ marginTop: 8 }}>
            <LibButton small variant="secondary" type="button" text="Read them again" onClick={onRetryTerms} />
          </p>
        </Callout>
      )}

      <Ready aria-label="Before you buy" data-testid="ready">
        <li className={wallet.address ? "ok" : "todo"}>
          <span className="mark" aria-hidden="true">{wallet.address ? <Icon.check /> : "1"}</span>
          <div>
            <span className="k">Wallet</span>
            {wallet.address ? (
              <span className="v">
                <span className="mono" title={wallet.address}>{shortAddress(wallet.address)}</span>
                <button type="button" className="link" onClick={wallet.disconnect}>
                  Disconnect
                </button>
              </span>
            ) : wallet.connecting ? (
              <span className="v">Connecting…</span>
            ) : (
              <span className="v btns">
                {wallet.options.length === 0 && <span>No browser wallet found. Install one to buy.</span>}
                {wallet.options.map((o) => (
                  <LibButton
                    key={o.id}
                    small
                    variant="secondary"
                    type="button"
                    text={o.label}
                    disabled={wallet.busy}
                    onClick={() => void wallet.connect(o.id)}
                  />
                ))}
              </span>
            )}
          </div>
        </li>
        <li className={wallet.onArc ? "ok" : "todo"}>
          <span className="mark" aria-hidden="true">{wallet.onArc ? <Icon.check /> : "2"}</span>
          <div>
            <span className="k">Network</span>
            {wallet.onArc ? (
              <span className="v">Arc Testnet</span>
            ) : wallet.address ? (
              <span className="v btns">
                <LibButton
                  small
                  variant="secondary"
                  type="button"
                  text="Switch to Arc Testnet"
                  disabled={wallet.busy}
                  onClick={() => void wallet.switchToArc()}
                  data-testid="switch-arc"
                />
              </span>
            ) : (
              <span className="v muted">Arc Testnet</span>
            )}
          </div>
        </li>
        <li className={funds === "enough" || funds === "picture-only" ? "ok" : "todo"}>
          <span className="mark" aria-hidden="true">
            {funds === "enough" || funds === "picture-only" ? <Icon.check /> : "3"}
          </span>
          <div>
            <span className="k">Test USDC</span>
            {!wallet.address || !wallet.onArc ? (
              <span className="v muted">
                <Ext href={X402.faucetUrl}>Circle's faucet</Ext>
              </span>
            ) : balance?.error ? (
              <span className="v" data-testid="balance-error">
                {balance.value !== null && <b>{formatBalance(balance.value, 18, "USDC", 2)}</b>}
                <span className="note">
                  {balance.value !== null ? "an earlier read; the last one failed" : "Your balance could not be read"}
                  {" · "}
                  <LibButton small variant="secondary" type="button" text="Read it again" onClick={balance.retry} />
                </span>
              </span>
            ) : balance?.value == null ? (
              <span className="v">
                <Loader label="Reading your balance…" />
              </span>
            ) : (
              <span className="v" data-testid="balance">
                <b>{formatBalance(balance.value, 18, "USDC", 2)}</b>
                <span className="note">
                  {funds === "enough"
                    ? "enough for a picture and a dispute"
                    : funds === "picture-only"
                      ? t
                        ? `enough for the picture; a dispute needs ` +
                          `${nativeUsdc(shortfallFor(balance.value, price, t.arbitrationCost))} more`
                        : "enough for the picture"
                      : "not enough yet"}
                  {funds !== "enough" && (
                    <>
                      {" · "}
                      <Ext href={X402.faucetUrl}>Get test USDC</Ext>
                    </>
                  )}
                </span>
              </span>
            )}
          </div>
        </li>
      </Ready>
      {wallet.error && (
        <p role="alert" className="err-line">
          {wallet.error}
        </p>
      )}

      <ActionBar>
        <div className="text">
          {busy ? (
            <Phases rows={buyPhaseRows(phase)} data-testid="buy-phases" />
          ) : (
            <p data-testid="buy-explainer">{line}</p>
          )}
          {error && (
            <p role="alert" className="err-line" data-testid="buy-error">
              {error}
            </p>
          )}
        </div>
        <div className="moves">
          <LibButton
            type="button"
            text={`Sign and pay ${usdc(price)}`}
            disabled={!ready || busy}
            isLoading={busy}
            onClick={onBuy}
            data-testid="buy"
          />
        </div>
      </ActionBar>
    </Section>
  );
};

const Testnet = styled.span`
  color: var(--warn);
  font-weight: 600;
  font-size: var(--fs-sm);
  white-space: nowrap;
`;

const Offer = styled.div`
  display: grid;
  /* the name and price take their own width; the six terms fill the rest, three by two */
  grid-template-columns: 168px max-content minmax(0, 1fr);
  gap: 24px 32px;
  /* the picture and the terms box share top and bottom; the name and price sit between them, centred */
  align-items: stretch;
  .pic {
    width: 168px;
    min-height: 168px;
    border-radius: var(--r-lg);
    background: var(--bulb-glass);
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .pic img {
    width: 128px;
    height: 128px;
    filter: blur(7px) saturate(1.1);
    transform: scale(1.05);
  }
  .what {
    display: grid;
    gap: 6px;
    align-content: center;
  }
  .what h3 {
    font-size: var(--fs-lg);
  }
  .what p {
    color: var(--text-2);
    max-width: 52ch;
  }
  .what .price {
    color: var(--text);
    font-size: 2rem;
    font-weight: 700;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }
  .what .hash {
    font-size: var(--fs-sm);
  }
  .what .hash .mono {
    white-space: nowrap;
  }
  .terms {
    padding: 16px 20px;
    border-radius: var(--r-lg);
    background: var(--surface-2);
    a {
      color: var(--blue-on-tint);
    }
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px 24px;
    align-content: center;
  }
  @media (max-width: 1180px) and (min-width: 961px) {
    .terms {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 960px) {
    grid-template-columns: 168px minmax(0, 1fr);
    .terms {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 640px) {
    grid-template-columns: 112px minmax(0, 1fr);
    gap: 16px;
    .pic {
      width: 112px;
      height: 112px;
    }
    .pic img {
      width: 96px;
      height: 96px;
    }
    .pic {
      min-height: 112px;
    }
    .what .price {
      font-size: 1.5rem;
    }
    /* a compact list on a phone: the label left, the value right, one row each */
    .terms {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
      padding: 14px 16px;
    }
    .terms > div {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
    }
    .terms dt {
      flex: none;
    }
    .terms dd {
      margin: 0;
      text-align: right;
      min-width: 0;
    }
  }
`;

const Ready = styled.ol`
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  li {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 14px 16px;
    border: 1px solid var(--stroke);
    border-radius: var(--r-lg);
    min-width: 0;
  }
  li.ok {
    border-color: color-mix(in srgb, var(--ok) 40%, var(--stroke));
  }
  li > div {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .mark {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    flex: none;
    border-radius: 50%;
    border: 1px solid var(--stroke-strong);
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text-2);
  }
  li.ok .mark {
    border-color: transparent;
    background: var(--ok-bg);
    color: var(--ok);
  }
  .mark svg {
    width: 14px;
    height: 14px;
  }
  .k {
    font-size: var(--fs-sm);
    color: var(--text-3);
  }
  .v {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    min-width: 0;
  }
  .v.btns {
    margin-top: 2px;
  }
  .v .note {
    font-size: var(--fs-sm);
    color: var(--text-2);
  }
  .link {
    background: none;
    border: 0;
    padding: 0;
    color: var(--blue);
    font: inherit;
    font-size: var(--fs-sm);
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  @media (max-width: 960px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;
