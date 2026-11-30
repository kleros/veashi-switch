// Steps 3 and 4. The Court step says where the dispute is on its loop and links the payment page (lane 3), which
// follows every transaction of the case; the Payout step says who got the money and how it got there.
import React from "react";
import { Link } from "react-router-dom";
import styled from "styled-components";
import type { Hex } from "viem";
import type { KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { ButtonLink, Callout, Icon } from "../../components/ui";
import { caseLine, loopProgress, type LocalMove, type Payout } from "./model";
import { Ext, Facts, ipfsLink, Section, TxLink } from "./parts";
import { RouteLoop } from "./RouteLoop";

export const paymentPath = (hash: Hex) => `/x402/payment/${hash}`;

/**
 * How a case reaches the court, in the words the payment page uses once the message is on Arbitrum: one sentence
 * everywhere, which says who moves it no further than the chain shows.
 */
export const CROSSING_NOTE =
  "The case crosses to Arbitrum over Axelar, then a delivery step on Arbitrum hands it to the court. On this testnet the delivery step can take a while.";

/** The figure under each node of the loop, from what is known live. */
export function loopSubs(o: {
  amount: string;
  fee: string | null;
  court: bigint | null;
  jurors: bigint | null;
  caseNumber?: bigint;
  /** The dispute was sent: its fee is paid, so the node speaks in the past. */
  disputed?: boolean;
}) {
  const court = o.court !== null ? `Kleros court ${o.court}` : "Kleros Court";
  const fee = o.fee ?? "the court fee";
  return [
    `${o.amount} held`,
    o.disputed ? `you paid ${fee}` : `you pay ${fee}`,
    o.caseNumber !== undefined ? `case ${o.caseNumber}${o.court !== null ? `, court ${o.court}` : ""}` : court,
    o.jurors !== null ? `${o.jurors} jurors vote` : "jurors vote",
    "from the court",
    "at the escrow",
    "to you or the merchant",
  ];
}

export const CourtPanel: React.FC<{
  paymentHash: Hex;
  status: KlerosX402PaymentStatus | undefined;
  local: LocalMove;
  amount: string;
  fee: string | null;
  court: bigint | null;
  jurors: bigint | null;
}> = ({ paymentHash, status, local, amount, fee, court, jurors }) => {
  const d = status?.dispute;
  const step = d?.step;
  const progress = loopProgress(step ?? "sent");
  const folder = status?.payment?.agreementURI;
  const disputeTx = local?.kind === "disputed" ? local.hash : undefined;
  const failing = step === "creation-failed" || step === "failure-received" || step === "reopened";
  return (
    <Section aria-labelledby="court-h" data-testid="court-panel">
      <header>
        <div>
          <h2 id="court-h" tabIndex={-1}>
            Where your case is
          </h2>
          <p data-testid="case-line">{caseLine(step)}</p>
        </div>
        <ButtonLink $primary to={paymentPath(paymentHash)} style={{ flex: "none" }} data-testid="follow-case">
          Follow the case
        </ButtonLink>
      </header>
      {(step === undefined || step === "sent" || step === "delivered") && (
        <p className="why" data-testid="relay-note">
          {CROSSING_NOTE} You can close this page and come back: the payment page follows every step.
        </p>
      )}
      {failing && (
        <Callout tone="warn" title="The court could not open the case">
          <p>
            The payment goes back to escrow with a short new window to dispute again. The juror part of the court fee can
            be refunded to you; the bridge part is not returned. This demo has no button for that refund yet.
          </p>
        </Callout>
      )}
      <RouteLoop
        progress={progress}
        subs={loopSubs({ amount, fee, court, jurors, caseNumber: d?.caseNumber, disputed: true })}
      />
      <Facts $min={220} data-testid="case-facts">
        <div>
          <dt>Court case</dt>
          <dd>
            {d?.caseNumber !== undefined && d.courtUrl ? (
              <Ext href={d.courtUrl}>Case {String(d.caseNumber)} on Kleros Court</Ext>
            ) : (
              "Not open yet"
            )}
          </dd>
        </div>
        <div>
          <dt>In escrow, waiting</dt>
          <dd>{amount}</dd>
        </div>
        <div>
          <dt>Dispute</dt>
          <dd>
            {disputeTx ? (
              <TxLink hash={disputeTx} label="Opened in" />
            ) : d ? (
              `Dispute ${String(d.disputeID)} on Arc`
            ) : (
              "Opening"
            )}
          </dd>
        </div>
        <div>
          <dt>Jurors see</dt>
          <dd>
            {folder ? (
              <Ext href={ipfsLink(folder)}>The agreement and the file you got</Ext>
            ) : (
              "The agreement and the file you got"
            )}
          </dd>
        </div>
      </Facts>
    </Section>
  );
};

export interface TrailStep {
  text: string;
  where: "Arc" | "Arbitrum";
}

/** What happened to the payment, in order, as far as the chain says. */
export function trailOf(status: KlerosX402PaymentStatus | undefined): TrailStep[] {
  const out: TrailStep[] = [{ text: "Paid into escrow", where: "Arc" }];
  const d = status?.dispute;
  if (status?.outcome === "released-early") out.push({ text: "Released by you", where: "Arc" });
  else if (status?.outcome === "refunded") out.push({ text: "Refunded by the merchant", where: "Arc" });
  else if (d && status?.outcome === "ruled") {
    out.push({ text: "Disputed", where: "Arc" });
    if (d.caseNumber !== undefined) out.push({ text: `Case ${d.caseNumber} opened`, where: "Arbitrum" });
    const ruled = d.ruling === 1n ? "Jurors ruled: refund" : d.ruling === 2n ? "Jurors ruled: pay the merchant" : undefined;
    out.push({ text: ruled ?? "Court refused to decide", where: "Arbitrum" });
    out.push({ text: "Ruling back", where: "Arc" });
  } else if (status?.stage === "window-closed" || status?.outcome === "captured") {
    out.push({ text: "Window closed", where: "Arc" });
  }
  return out;
}

export const PayoutPanel: React.FC<{
  paymentHash: Hex;
  status: KlerosX402PaymentStatus | undefined;
  local: LocalMove;
  payout: Payout;
  amount: string;
  fee: string | null;
}> = ({ paymentHash, status, local, payout, amount, fee }) => {
  const d = status?.dispute;
  const disputed = !!d || local?.kind === "disputed";
  const trail = trailOf(status);
  // money has moved only once the chain says settled; a closed window waits for the merchant to collect
  const settled = status?.stage === "settled";
  const final = !settled
    ? status?.stage === "window-closed"
      ? "Waiting for the merchant to collect"
      : "Still in escrow"
    : payout.to === "buyer"
      ? `${amount} to you`
      : payout.to === "shop"
        ? `${amount} to the merchant`
        : payout.to === "split"
          ? "Part to each side"
          : "Still in escrow";
  return (
    <>
      <Result $tone={payout.tone === "ok" ? "ok" : undefined} aria-labelledby="payout-h" data-testid="payout-panel">
        <span className={`icon ${payout.tone}`} aria-hidden="true">
          {payout.tone === "ok" ? <Icon.check /> : <Icon.info />}
        </span>
        <div className="answer">
          <h2 id="payout-h" tabIndex={-1}>
            {payout.title}
          </h2>
          <p className="big">{payout.body}</p>
          {disputed && fee && (
            <p>The {fee} dispute fee is not returned, also to a winner; that is a limit of this testnet demo.</p>
          )}
        </div>
        <ul className="links">
          {d?.caseNumber !== undefined && d.courtUrl && (
            <li>
              <Ext href={d.courtUrl}>Case {String(d.caseNumber)} on Kleros Court</Ext>
            </li>
          )}
          {local?.kind === "released" && (
            <li>
              <TxLink hash={local.hash} label="Release on the Arc explorer" />
            </li>
          )}
          <li>
            <Link to={paymentPath(paymentHash)} data-testid="payment-link">
              This payment, step by step
            </Link>
          </li>
          <li>
            <Link to="/x402/buy" data-testid="buy-again">
              Buy another picture
            </Link>
          </li>
        </ul>
      </Result>
      <Section aria-labelledby="trail-h" data-testid="trail">
        <h2 id="trail-h">What happened</h2>
        <Trail>
          {trail.map((t, i) => (
            <React.Fragment key={t.text}>
              {i > 0 && (
                <li aria-hidden="true" className="sep">
                  <Icon.right />
                </li>
              )}
              <li>
                {t.text} <span>· {t.where}</span>
              </li>
            </React.Fragment>
          ))}
          <li aria-hidden="true" className="sep">
            <Icon.right />
          </li>
          <li className={settled && payout.to !== "pending" ? "final" : undefined}>{final}</li>
        </Trail>
      </Section>
    </>
  );
};

const Result = styled(Section)`
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 16px 28px;
  padding: 32px;
  .icon {
    display: inline-grid;
    place-items: center;
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--text-2);
  }
  .icon.ok {
    background: var(--ok-bg);
    color: var(--ok);
  }
  .icon svg {
    width: 28px;
    height: 28px;
  }
  .answer {
    display: grid;
    gap: 8px;
  }
  .answer h2 {
    font-size: var(--fs-xl);
  }
  .answer p {
    color: var(--text-2);
    max-width: 70ch;
  }
  .answer .big {
    color: var(--text);
    font-size: var(--fs-lg);
  }
  .links {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
    font-weight: 600;
    min-width: 220px;
  }
  @media (max-width: 960px) {
    grid-template-columns: auto minmax(0, 1fr);
    .links {
      grid-column: 1 / -1;
      min-width: 0;
    }
  }
  @media (max-width: 640px) {
    padding: 20px 16px;
    grid-template-columns: minmax(0, 1fr);
    .icon {
      width: 44px;
      height: 44px;
    }
  }
`;

const Trail = styled.ol`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--surface-2);
    font-size: var(--fs-sm);
  }
  li span {
    color: var(--text-3);
  }
  li.final {
    color: var(--ok);
    font-weight: 600;
    background: var(--ok-bg);
  }
  li.sep {
    padding: 0;
    background: none;
    color: var(--text-3);
  }
  li.sep svg {
    width: 14px;
    height: 14px;
  }
  @media (max-width: 640px) {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    li.sep {
      display: none;
    }
  }
`;
