import React from "react";
import styled from "styled-components";
import { shortAddress, shortHash } from "../../components/format";
import { Loader } from "../../components/Loader";
import { useCopy } from "../../components/Toast";
import { Icon, LibButton, Panel, PanelHead } from "../../components/ui";
import promisedPicture from "../buy/promised-bulb.png";
import { X402 } from "../config";
import type { FolderView } from "./folder";
import {
  amountOf,
  arcAddressUrl,
  arcTxUrl,
  clockOf,
  courtCaseUrl,
  feeFact,
  formatAgo,
  formatLeft,
  wasDisputed,
  type FollowRead,
  type Viewer,
} from "./model";

// The payment's facts (amounts, buyer, merchant, window, state) and, once disputed, what the jurors open: the
// agreement folder (board C3's case summary, and "Jurors see").


const Facts = styled.dl<{ $wide: boolean }>`
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(${({ $wide }) => ($wide ? "220px" : "160px")}, 100%), 1fr));
  gap: 16px 24px;
  > div {
    min-width: 0;
  }
  > div.full {
    grid-column: 1 / -1;
  }
  dt {
    color: var(--text-3);
    font-size: var(--fs-sm);
  }
  dd {
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }
  dd .big {
    font-size: var(--fs-lg);
    font-weight: 600;
  }
  dd svg {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-left: 4px;
    vertical-align: -1px;
  }
  .hash {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .hash code {
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .copy {
    background: transparent;
    border: 1px solid var(--stroke);
    border-radius: var(--r);
    color: var(--blue);
    font: inherit;
    font-size: var(--fs-sm);
    font-weight: 600;
    padding: 2px 10px;
    min-height: 32px;
    cursor: pointer;
  }
  .copy:hover {
    border-color: var(--stroke-strong);
  }
  @media (max-width: 640px) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 14px 16px;
  }
`;

const Ext: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
    <Icon.external />
  </a>
);

/** The payment's state in plain words, from the escrow's own status. */
function stateWords(read: FollowRead): string {
  const p = read.status.payment;
  if (!p) return "Not found";
  switch (p.status) {
    case "Authorized":
      return read.status.stage === "window-closed" ? "In escrow, window closed" : "In escrow, window open";
    case "Disputed":
      return "In escrow, disputed";
    case "Resolved":
      return "Ruled, payout pending";
    case "Captured":
      return "Paid to the merchant";
    case "Voided":
      return "Refunded to the buyer";
    default:
      return p.status;
  }
}

/** A day and time on the visitor's clock: the date only when it is not today. */
function dayAndTime(seconds: number): string {
  const at = new Date(seconds * 1000);
  const today = at.toDateString() === new Date().toDateString();
  return `${today ? "" : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, `}${clockOf(seconds)}`;
}

/**
 * The dispute window row: when it ends or ended, with how far that is from now; for a payment that no longer needs it,
 * why not (released or refunded early, or disputed).
 */
export function windowFact(read: FollowRead): { label: string; text: string } {
  const { status } = read;
  const p = status.payment!;
  const end = Number(p.disputeWindowEnd);
  const now = Number(status.now);
  if (status.stage === "settled" && !wasDisputed(status)) {
    if (status.outcome === "released-early") return { label: "Dispute window", text: "Not needed: released early" };
    if (status.outcome === "refunded") return { label: "Dispute window", text: "Not needed: refunded" };
  }
  if (status.stage === "in-court" || (status.stage === "settled" && status.outcome === "ruled"))
    return { label: "Dispute window", text: "Closed by the dispute" };
  return now >= end
    ? { label: "Dispute window closed", text: `${dayAndTime(end)} (${formatAgo(now - end)} ago)` }
    : { label: "Dispute window ends", text: `${dayAndTime(end)} (in ${formatLeft(end - now)})` };
}

export const PaymentPanel: React.FC<{ read: FollowRead; hash: string; viewer: Viewer; wide: boolean }> = ({ read, hash, viewer, wide }) => {
  const copy = useCopy();
  const p = read.status.payment!;
  const d = read.status.dispute;
  const fee = feeFact(read);
  const usdc = amountOf(read.status);
  const settled = read.status.stage === "settled";
  const inEscrow = ["Authorized", "Disputed", "Resolved"].includes(p.status) ? p.authorizedAmount - p.capturedAmount : 0n;
  // Settled: whatever was not captured went back to the buyer, whichever way it settled.
  const refunded = settled ? p.authorizedAmount - p.capturedAmount : 0n;
  const windowRow = windowFact(read);
  return (
    <Panel aria-labelledby="x402-pay-h" data-testid="x402-payment-facts" $span={wide ? 12 : 6}>
      <PanelHead>
        <div>
          <h2 id="x402-pay-h">The payment</h2>
          <p>Read from the escrow on Arc Testnet.</p>
        </div>
      </PanelHead>
      <Facts $wide={wide}>
        <div>
          <dt>Price</dt>
          <dd>
            <span className="big">{usdc(p.authorizedAmount)}</span>
          </dd>
        </div>
        <div>
          <dt>In escrow now</dt>
          <dd>
            <span className="big">{usdc(inEscrow)}</span>
          </dd>
        </div>
        <div>
          <dt>Paid to the merchant</dt>
          <dd>{usdc(p.capturedAmount)}</dd>
        </div>
        <div>
          <dt>Refunded to the buyer</dt>
          <dd>{usdc(refunded)}</dd>
        </div>
        <div>
          <dt>State</dt>
          <dd>{stateWords(read)}</dd>
        </div>
        <div>
          <dt>{windowRow.label}</dt>
          <dd>{windowRow.text}</dd>
        </div>
        <div>
          <dt>Buyer{viewer === "buyer" ? " (you)" : ""}</dt>
          <dd>
            <Ext href={arcAddressUrl(p.paymentInfo.payer)}>
              <code>{shortAddress(p.paymentInfo.payer)}</code>
            </Ext>
          </dd>
        </div>
        <div>
          <dt>Merchant{viewer === "merchant" ? " (you)" : ""}</dt>
          <dd>
            <Ext href={arcAddressUrl(p.paymentInfo.receiver)}>
              <code>{shortAddress(p.paymentInfo.receiver)}</code>
            </Ext>
          </dd>
        </div>
        {fee && (
          <div className={fee.text.length > 40 ? "full" : undefined}>
            <dt>Dispute fee paid</dt>
            <dd data-testid="x402-fee">
              {fee.text}
              {fee.refundTx && (
                <>
                  {" "}
                  <Ext href={arcTxUrl(fee.refundTx.hash)}>Refund on the Arc explorer</Ext>
                </>
              )}
            </dd>
          </div>
        )}
        {d?.caseNumber !== undefined && (
          <div>
            <dt>Court case</dt>
            <dd>
              <Ext href={courtCaseUrl(d.caseNumber)}>#{String(d.caseNumber)} in Kleros Court</Ext>
            </dd>
          </div>
        )}
        {read.txs.authorized && (
          <div>
            <dt>Paid into escrow</dt>
            <dd>
              <Ext href={arcTxUrl(read.txs.authorized.hash)}>
                <code>{shortHash(read.txs.authorized.hash)}</code>
              </Ext>
            </dd>
          </div>
        )}
        <div className="full">
          <dt>Payment ID</dt>
          <dd className="hash">
            <code data-testid="x402-payment-hash">{hash}</code>
            <button type="button" className="copy" onClick={() => void copy(hash, "Payment ID copied")}>
              Copy
            </button>
          </dd>
        </div>
      </Facts>
    </Panel>
  );
};

// ---------------------------------------------------------------------------------------------------------------

const Files = styled.div`
  display: grid;
  gap: 16px;
  .pair {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 12px;
  }
  .file {
    border: 1px solid var(--stroke);
    border-radius: var(--r);
    padding: 12px 14px;
    display: grid;
    gap: 6px;
    align-content: start;
    min-width: 0;
  }
  .file h3 {
    font-size: var(--fs-sm);
    color: var(--text-2);
    font-weight: 600;
  }
  .file p {
    font-size: var(--fs-sm);
    color: var(--text-2);
    overflow-wrap: anywhere;
  }
  .file .sha {
    font-family: var(--font-code);
    font-size: 0.8125rem;
    color: var(--text);
  }
  .thumb {
    display: block;
    width: 128px;
    height: 128px;
    object-fit: contain;
    border-radius: var(--r);
    background: var(--surface-2);
    border: 1px solid var(--stroke);
  }
  .verdict {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-weight: 600;
  }
  .verdict svg {
    width: 16px;
    height: 16px;
    flex: none;
    margin-top: 3px;
  }
  .verdict.ok {
    color: var(--ok);
  }
  .verdict.err {
    color: var(--err);
  }
  .verdict.warn {
    color: var(--warn);
    font-weight: 400;
    align-items: center;
  }
  .verdict.plain {
    color: var(--text-2);
    font-weight: 400;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    font-weight: 600;
  }
  .links a {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    min-height: 24px;
  }
  .links svg {
    width: 12px;
    height: 12px;
  }
  @media (max-width: 480px) {
    .pair {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;

const shortSha = (sha: string) => `${sha.slice(0, 8)}…${sha.slice(-8)}`;

/** The offer's words without the hash they end with: the hash is shown on its own line. */
const withoutHash = (text: string) => text.replace(/\s*SHA-256\b.{0,40}?\b[0-9a-fA-F]{64}\b\.?\s*$/, "") || text;

export const FilesPanel: React.FC<{
  uri: string;
  folder: FolderView | undefined;
  loading: boolean;
  refreshing?: boolean;
  onRetry?: () => void;
  /** The latest dispute's case was never opened: no juror saw these files. */
  noCase?: boolean;
}> = ({ uri, folder, loading, refreshing, onRetry, noCase }) => {
  const failed = folder?.failed;
  const promisedIsOurs = folder?.offer?.sha256 === X402.offeredSha256;
  return (
    <Panel aria-labelledby="x402-files-h" data-testid="x402-files" $span={6}>
      <PanelHead>
        <div>
          <h2 id="x402-files-h">{noCase ? "The dispute files" : "What the jurors open"}</h2>
          <p>
            {noCase
              ? "The court case was not opened, so no jurors saw these. A new dispute pins them again."
              : "The buyer saved these files on IPFS when disputing. Jurors open them from there."}
          </p>
        </div>
      </PanelHead>
      {loading && !folder ? (
        <Loader label="Opening the files…" />
      ) : !folder?.agreementUrl ? (
        <p className="sub">
          The agreement is recorded as <code>{uri}</code>, which is not an IPFS link the Court can open.
        </p>
      ) : (
        <Files>
          {failed && (
            <p className="verdict warn" role="status" data-testid="x402-files-failed">
              <Icon.alert />
              <span>
                Could not open {failed.listing || (failed.agreement && failed.delivered) ? "the files" : "one of the files"}{" "}
                on cdn.kleros.link right now.{" "}
                {onRetry && (
                  <LibButton
                    small
                    variant="secondary"
                    type="button"
                    text={refreshing ? "Trying…" : "Try again"}
                    disabled={refreshing}
                    onClick={onRetry}
                  />
                )}
              </span>
            </p>
          )}
          <div className="pair">
            <div className="file">
              <h3>Promised in the agreement</h3>
              {promisedIsOurs && (
                <img className="thumb" src={promisedPicture} alt="Promised: a lit light bulb" loading="lazy" />
              )}
              <p>
                {folder.offer?.description
                  ? withoutHash(folder.offer.description)
                  : failed?.agreement
                    ? "Could not open the agreement right now."
                    : "The agreement names no file."}
              </p>
              {folder.offer?.sha256 && (
                <p>
                  SHA-256 <span className="sha">{shortSha(folder.offer.sha256)}</span>
                </p>
              )}
            </div>
            <div className="file">
              <h3>Pinned by the buyer</h3>
              {folder.delivered ? (
                <>
                  {folder.delivered.isImage && folder.delivered.sha256 && (
                    <img className="thumb" src={folder.delivered.url} alt="The file the buyer pinned" loading="lazy" />
                  )}
                  <p>{folder.delivered.name}</p>
                  {folder.delivered.sha256 ? (
                    <p>
                      SHA-256 <span className="sha">{shortSha(folder.delivered.sha256)}</span>
                    </p>
                  ) : (
                    <p>Could not open it right now.</p>
                  )}
                </>
              ) : failed?.listing || failed?.delivered ? (
                <p>Could not read the folder right now.</p>
              ) : (
                <p>No delivered file in the folder.</p>
              )}
            </div>
          </div>
          {folder.hashMatches === false ? (
            <p className="verdict err" data-testid="x402-hash-verdict">
              <Icon.alert />
              The file the buyer pinned is not the picture the agreement promised.
            </p>
          ) : folder.hashMatches === true ? (
            <p className="verdict ok" data-testid="x402-hash-verdict">
              <Icon.check />
              The file the buyer pinned is the picture the agreement promised.
            </p>
          ) : null}
          {folder.saltMatches !== undefined && (
            <p className={`verdict ${folder.saltMatches ? "plain" : "err"}`}>
              {folder.saltMatches ? <Icon.check /> : <Icon.alert />}
              {folder.saltMatches
                ? "This agreement is the one the payment was signed with."
                : "This agreement is not the one the payment was signed with, so it says nothing about what was promised."}
            </p>
          )}
          <p className="links">
            <a href={folder.agreementUrl} target="_blank" rel="noreferrer">
              agreement.json
              <Icon.external />
            </a>
            {folder.delivered && (
              <a href={folder.delivered.url} target="_blank" rel="noreferrer">
                {folder.delivered.name}
                <Icon.external />
              </a>
            )}
            {folder.folderUrl && (
              <a href={folder.folderUrl} target="_blank" rel="noreferrer">
                The whole folder
                <Icon.external />
              </a>
            )}
          </p>
        </Files>
      )}
    </Panel>
  );
};
