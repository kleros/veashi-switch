import React from "react";
import styled from "styled-components";
import { ButtonLink, Panel } from "../../components/ui";
import { FilesPanel, PaymentPanel } from "./DetailPanels";
import { FindPayment } from "./FindPayment";
import type { FolderView } from "./folder";
import { NowCard } from "./NowCard";
import { PathPanel } from "./PathPanel";
import { Phases } from "./Phases";
import { caseCircuit, slowCrossing } from "./caseCircuit";
import { chainNow, isFailureStep, nowView, type FollowRead, type NowView, type Viewer } from "./model";

// One payment, as read: the four steps, the answer, the dispute's circuit, the facts and the jurors' files. Presentational,
// so the live page and the development preview of every state render the same thing.

const Stack = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--gap-card);
  > * {
    min-width: 0;
    grid-column: 1 / -1; /* a Panel spans 12 columns of the app's Grid; here there is one */
  }
  .details {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: var(--gap-card);
    align-items: stretch;
  }
  .next {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
`;

export const FollowView: React.FC<{
  hash: string;
  read: FollowRead;
  viewer: Viewer;
  /** The local clock, ticking while a window runs. */
  clockMs: number;
  folder: { data?: FolderView; loading: boolean; refreshing?: boolean; onRetry?: () => void };
  fresh?: React.ReactNode;
}> = ({ hash, read, viewer, clockMs, folder, fresh }) => {
  // A crossing slower than usual: the card's one line says so and links the waiting bridges' messages.
  const base = nowView(read, viewer);
  const slow = slowCrossing(read, caseCircuit(read));
  const view: NowView = slow ? { ...base, lede: slow.lede, links: [...base.links, ...slow.links] } : base;
  const p = read.status.payment;
  const secondsLeft = view.windowEnd !== undefined ? view.windowEnd - chainNow(read, clockMs) : undefined;
  const uri = p?.agreementURI ?? "";
  const stage = read.status.stage;
  // The buyer can still act on an open window: the buy page holds the file and the release and dispute buttons.
  const reopened = stage === "case-not-opened" && read.status.dispute?.step === "reopened";
  const canAct = viewer === "buyer" && (stage === "window-open" || reopened);
  return (
    <Stack>
      {p && <Phases status={read.status} court={read.court} />}
      <NowCard view={view} secondsLeft={secondsLeft} fresh={fresh} />
      {canAct && (
        <div className="next">
          <ButtonLink to={`/x402/buy?payment=${hash}`} $primary data-testid="x402-check-payment">
            Check the file and decide
          </ButtonLink>
        </div>
      )}
      {stage === "not-found" && (
        <Panel data-testid="x402-not-found-next">
          <FindPayment />
          <p style={{ marginTop: 12 }}>
            <ButtonLink to="/x402" data-testid="x402-live-feed">
              See the live payments
            </ButtonLink>
          </p>
        </Panel>
      )}
      <PathPanel read={read} />
      {p && (
        <div className="details">
          <PaymentPanel read={read} hash={hash} viewer={viewer} wide={uri === ""} />
          {uri !== "" && (
            <FilesPanel
              uri={uri}
              folder={folder.data}
              loading={folder.loading}
              refreshing={folder.refreshing}
              onRetry={folder.onRetry}
              noCase={read.status.dispute !== undefined && isFailureStep(read.status.dispute.step)}
            />
          )}
        </div>
      )}
      {stage === "settled" && (
        <div className="next">
          <ButtonLink to="/x402/buy" $primary data-testid="x402-buy-another">
            {viewer === "buyer" ? "Buy another picture" : "Buy a test picture"}
          </ButtonLink>
        </div>
      )}
    </Stack>
  );
};
