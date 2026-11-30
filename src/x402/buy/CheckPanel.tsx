// Step 2: what was promised next to what arrived, the hash verdict, and the buyer's two moves while the window is
// open: release (pay the merchant now) or dispute (pin the files, pay the court fee, send the case). Each move says what
// the wallet will ask before it opens, then shows its phases, and stays on screen after it finished.
import React, { useEffect, useMemo, useRef, useState } from "react";
import styled from "styled-components";
import type { Hex } from "viem";
import { Callout, LibButton } from "../../components/ui";
import { X402 } from "../config";
import type { DisputePhase, ReleasePhase } from "./actions";
import { nativeUsdc } from "./BuyPanel";
import type { DisputeTerms, Funds } from "./costs";
import type { FileCheck } from "./hash";
import type { Offered } from "./model";
import { ActionBar, Ext, ipfsLink, Phases, Section, TxLink, type PhaseRow } from "./parts";
import type { PaymentRecord } from "./store";
import type { MoveState } from "./useMoves";
import type { ArcWallet } from "./useArcWallet";
import promisedPicture from "./promised-bulb.png";

const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-8)}`;

/** An object URL for the received picture, revoked when it changes or the panel goes. */
function useObjectUrl(file: Uint8Array | undefined, type: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !type?.startsWith("image/")) return setUrl(null);
    const u = URL.createObjectURL(new Blob([file], { type }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file, type]);
  return url;
}

/** Each phase as an instruction while it is ahead or under way, and as what happened once it is done. */
const RELEASE_ROWS: { key: ReleasePhase; text: string; done: string }[] = [
  { key: "confirm", text: "Confirm the release in your wallet", done: "Release confirmed in your wallet" },
  { key: "mining", text: "Waiting for Arc to confirm it", done: "Released on Arc" },
];

export function releaseRows(state: Extract<MoveState, { kind: "release" }>): PhaseRow[] {
  const at = RELEASE_ROWS.findIndex((r) => r.key === state.phase);
  return RELEASE_ROWS.map((r, i) => {
    const done = state.done || i < at;
    const failed = !!state.error && i === at;
    return {
      key: r.key,
      state: failed ? "failed" : done ? "done" : i === at ? "now" : "todo",
      text: done && !failed ? r.done : r.text,
      extra: r.key === "mining" && state.hash ? <TxLink hash={state.hash} /> : undefined,
    };
  });
}

export function disputeRows(state: Extract<MoveState, { kind: "dispute" }>, fee: string): PhaseRow[] {
  const rows: { key: DisputePhase; text: string; done: string }[] = [
    { key: "sign", text: "Sign the pin request in your wallet (free)", done: "Pin request signed" },
    { key: "pin", text: "Pinning the agreement and your file for the jurors", done: "Agreement and file pinned for the jurors" },
    {
      key: "check",
      text: "Reading the pinned files back, as jurors will (up to a minute)",
      done: "Pinned files read back, as jurors will",
    },
    { key: "confirm", text: `Confirm the dispute in your wallet: ${fee} court fee plus gas`, done: `Dispute confirmed in your wallet: ${fee} court fee` },
    { key: "mining", text: "Waiting for Arc to confirm it", done: "Dispute opened on Arc" },
  ];
  const at = rows.findIndex((r) => r.key === state.phase);
  return rows.map((r, i) => {
    const done = state.done || i < at;
    const failed = !!state.error && i === at;
    return {
      key: r.key,
      state: failed ? "failed" : done ? "done" : i === at ? "now" : "todo",
      text: done && !failed ? r.done : r.text,
      extra:
        r.key === "mining" && state.hash ? (
          <TxLink hash={state.hash} />
        ) : r.key === "check" && state.agreementURI ? (
          <Ext href={ipfsLink(state.agreementURI)}>The jurors' folder</Ext>
        ) : undefined,
    };
  });
}

export const CheckPanel: React.FC<{
  paymentHash: Hex;
  amount: string;
  record: PaymentRecord | undefined;
  check: FileCheck | null;
  /** The SHA-256 the agreement (or the offer) names, also when no file arrived. */
  offeredSha: string | null;
  /** True when the merchant answered the payment without a file. */
  noFile: boolean;
  offered: Offered;
  terms: DisputeTerms | null;
  /** Why the court fee could not be read, when it could not. */
  termsError?: string | null;
  onRetryTerms?(): void;
  /** Whether the wallet pays the court fee and the dispute's gas now (the price already left it). */
  funds: Funds;
  move: MoveState;
  wallet: ArcWallet;
  onRelease(): void;
  onDispute(): void;
  onBack(): void;
}> = ({
  amount,
  record,
  check,
  offeredSha,
  noFile,
  offered,
  terms,
  termsError,
  onRetryTerms,
  funds,
  move,
  wallet,
  onRelease,
  onDispute,
  onBack,
}) => {
  const delivered = record?.delivered;
  const arrivedUrl = useObjectUrl(delivered?.file, delivered?.type);
  const fee = terms ? nativeUsdc(terms.arbitrationCost) : "the court fee";
  const promisedIsOurs = offeredSha === X402.offeredSha256;
  const verdict = check?.verdict;
  const named = check?.source === "offer" ? "merchant's offer" : "agreement";
  const disputeFirst = verdict === "wrong";
  const cannotPayFee = offered.dispute && funds !== "enough" && funds !== "unknown";
  const showMoves = offered.open || move.kind !== "idle";
  const kb = useMemo(() => (delivered ? `${Math.max(1, Math.round(delivered.file.length / 1024))} KB` : ""), [delivered]);
  // The release button says what it does, and claims the file is right only when the hash check says so.
  const releaseText = verdict === "right" ? "It's right, pay the merchant" : verdict === "wrong" ? "Pay the merchant anyway" : "Release the payment to the merchant";
  const moved = move.kind !== "idle" && !!move.done;
  // When a move starts its buttons go: focus moves to the phases, which say what the wallet and the chain do now.
  const phasesRef = useRef<HTMLDivElement>(null);
  const moving = move.kind !== "idle";
  useEffect(() => {
    if (moving) phasesRef.current?.focus();
  }, [moving]);
  const releaseButton = (
    <LibButton
      key="release"
      variant={disputeFirst || noFile ? "secondary" : "primary"}
      type="button"
      text={releaseText}
      disabled={!offered.release}
      onClick={onRelease}
      data-testid="release"
    />
  );
  const disputeButton = (
    <LibButton
      key="dispute"
      variant={disputeFirst ? "primary" : "secondary"}
      type="button"
      text={`Dispute · pay ${fee}`}
      disabled={!offered.dispute || cannotPayFee}
      onClick={onDispute}
      data-testid="dispute"
    />
  );

  return (
    <Section aria-labelledby="check-h" data-testid="check-panel">
      <header>
        <div>
          <h2 id="check-h">Check the file</h2>
          <p>
            {offered.open && !moved
              ? `${amount} is in escrow on Arc. If you do nothing, the merchant can collect it once the window closes.`
              : `What the ${named} promised, next to the file the merchant sent.`}
          </p>
        </div>
      </header>

      <Figures>
        <figure data-testid="promised">
          <div className="frame">
            {promisedIsOurs ? (
              <img src={promisedPicture} alt="Promised: a lit light bulb" width={128} height={128} />
            ) : (
              <span className="none">The {named} names the file by its SHA-256 only.</span>
            )}
          </div>
          <figcaption>
            {/* the signed agreement when this browser kept it, else the merchant's offer: never one captioned as the other */}
            <b>Promised in the {named}</b>
            <span>
              {promisedIsOurs ? "Lit bulb · PNG · " : ""}
              {offeredSha ? (
                <span className="mono" title={offeredSha}>
                  {short(offeredSha)}
                </span>
              ) : (
                "no SHA-256 named"
              )}
            </span>
          </figcaption>
        </figure>
        <figure data-testid="arrived" className={verdict === "wrong" ? "wrong" : verdict === "right" ? "right" : undefined}>
          <div className="frame">
            {arrivedUrl ? (
              <img src={arrivedUrl} alt={verdict === "wrong" ? "What arrived: not the promised picture" : "What arrived"} />
            ) : (
              <span className="none">
                {noFile
                  ? "The merchant sent no file for this payment."
                  : delivered
                    ? "The file is not a picture this page can show."
                    : "This browser has no file for this payment."}
              </span>
            )}
          </div>
          <figcaption>
            <b>What arrived</b>
            <span>
              {delivered ? (
                <>
                  {(delivered.type.split("/")[1] ?? "file").toUpperCase()} · {kb} ·{" "}
                  <span className="mono" title={delivered.sha256}>
                    {short(delivered.sha256)}
                  </span>
                </>
              ) : (
                "nothing kept here"
              )}
            </span>
          </figcaption>
        </figure>
      </Figures>

      {verdict === "wrong" && (
        <Callout tone="err" title={`The file's SHA-256 does not match the one in the ${named}`} data-testid="verdict">
          <p>
            {offered.open
              ? "The merchant sent a different file. You can dispute: jurors compare the file you got with the hash in " +
                `the ${named}.`
              : `The merchant sent a different file than the ${named} names.`}
          </p>
        </Callout>
      )}
      {verdict === "right" && (
        <Callout tone="ok" title={`The file matches the ${named}`} data-testid="verdict">
          <p>
            {offered.open
              ? `Its SHA-256 is the one the ${named} names. ` +
                "Pay the merchant now, or wait: the merchant can collect it once the window closes."
              : `Its SHA-256 is the one the ${named} names.`}
          </p>
        </Callout>
      )}
      {verdict === "unknown" && (
        <Callout tone="info" title="This page cannot check the file" data-testid="verdict">
          <p>The agreement names no SHA-256 to compare with.</p>
        </Callout>
      )}

      {showMoves && (
        <ActionBar data-testid="moves">
          {move.kind === "idle" ? (
            <>
              <div className="text">
                <p data-testid="moves-explainer">
                  <b>Pay the merchant:</b> one transaction on Arc releases the {amount} to the merchant now. Gas is a fraction of a
                  cent, paid in USDC.
                </p>
                <p style={{ marginTop: 8 }}>
                  <b>Dispute:</b> your wallet asks twice. First a free signature, so this site pins the agreement and the
                  file you got for the jurors. Then one transaction that pays the {fee} court fee, plus about 0.02 USDC of
                  gas, and sends the case to the court on Arbitrum. The fee is not returned, even if you win. The court then
                  decides on the whole {amount}.
                </p>
                {offered.reason && (
                  <p className="why" data-testid="moves-why">
                    {offered.reason}
                  </p>
                )}
                {offered.open && (!wallet.address || !wallet.onArc) && (
                  <p className="wallet-row" data-testid="moves-wallet">
                    {!wallet.address ? (
                      wallet.options.length === 0 ? (
                        <span>No browser wallet found. Install one to release or dispute.</span>
                      ) : (
                        wallet.options.map((o) => (
                          <LibButton
                            key={o.id}
                            small
                            variant="secondary"
                            type="button"
                            text={o.label}
                            disabled={wallet.busy}
                            onClick={() => void wallet.connect(o.id)}
                          />
                        ))
                      )
                    ) : (
                      <LibButton
                        small
                        variant="secondary"
                        type="button"
                        text="Switch to Arc Testnet"
                        disabled={wallet.busy}
                        onClick={() => void wallet.switchToArc()}
                      />
                    )}
                  </p>
                )}
                {wallet.error && (
                  <p role="alert" className="err-line">
                    {wallet.error}
                  </p>
                )}
                {!offered.reason && cannotPayFee && (
                  <p className="why" data-testid="moves-why">
                    A dispute needs {fee} plus about 0.03 USDC of gas, more than this wallet holds now.{" "}
                    <Ext href={X402.faucetUrl}>Get test USDC</Ext>
                  </p>
                )}
                {offered.dispute && !terms && termsError && (
                  <p className="why" data-testid="terms-error">
                    The court fee could not be read: {termsError}{" "}
                    {onRetryTerms && <LibButton small variant="secondary" type="button" text="Read it again" onClick={onRetryTerms} />}
                  </p>
                )}
              </div>
              <div className="moves">{disputeFirst ? [disputeButton, releaseButton] : [releaseButton, disputeButton]}</div>
            </>
          ) : (
            <div className="text" ref={phasesRef} tabIndex={-1} aria-label="What happens now">
              <Phases
                rows={move.kind === "release" ? releaseRows(move) : disputeRows(move, fee)}
                data-testid={move.kind === "release" ? "release-phases" : "dispute-phases"}
              />
              {move.error && (
                <>
                  <p role="alert" className="err-line" data-testid="move-error">
                    {move.error}
                  </p>
                  {offered.open && (
                    <p style={{ marginTop: 12 }}>
                      <LibButton small variant="secondary" type="button" text="Back to the choice" onClick={onBack} />
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </ActionBar>
      )}
    </Section>
  );
};

const Figures = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
  figure {
    margin: 0;
    display: grid;
    align-content: start;
    gap: 10px;
    min-width: 0;
  }
  .frame {
    height: 280px;
    border-radius: var(--r-lg);
    background: var(--bulb-glass);
    border: 1px solid transparent;
    display: grid;
    place-items: center;
    overflow: hidden;
    padding: 16px;
  }
  .frame img {
    width: 176px;
    height: 176px;
    object-fit: contain;
  }
  figure.wrong .frame {
    border-color: var(--err);
  }
  figure.right .frame {
    border-color: color-mix(in srgb, var(--ok) 60%, transparent);
  }
  .none {
    color: var(--text-2);
    text-align: center;
    max-width: 32ch;
  }
  figcaption {
    display: grid;
    gap: 2px;
  }
  figcaption span {
    color: var(--text-2);
    font-size: var(--fs-sm);
    overflow-wrap: anywhere;
  }
  @media (max-width: 640px) {
    gap: 12px;
    .frame {
      height: 168px;
      padding: 8px;
    }
    .frame img {
      width: 112px;
      height: 112px;
    }
    .none {
      font-size: var(--fs-sm);
    }
  }
`;
