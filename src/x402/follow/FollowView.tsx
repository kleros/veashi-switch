import React from "react";
import styled from "styled-components";
import { ButtonLink } from "../../components/ui";
import { FilesPanel, PaymentPanel } from "./DetailPanels";
import type { FolderView } from "./folder";
import { NowCard } from "./NowCard";
import { PathPanel } from "./PathPanel";
import { Phases } from "./Phases";
import { casePath, chainNow, nowView, type FollowRead, type Viewer } from "./model";

// One payment, as read: the four steps, the answer, the dispute's path, the facts and the jurors' files. Presentational,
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
  folder: { data?: FolderView; loading: boolean };
  fresh?: React.ReactNode;
}> = ({ hash, read, viewer, clockMs, folder, fresh }) => {
  const view = nowView(read, viewer);
  const path = casePath(read);
  const p = read.status.payment;
  const secondsLeft = view.windowEnd !== undefined ? view.windowEnd - chainNow(read, clockMs) : undefined;
  const uri = p?.agreementURI ?? "";
  return (
    <Stack>
      {p && <Phases status={read.status} />}
      <NowCard view={view} secondsLeft={secondsLeft} fresh={fresh} />
      {path && <PathPanel path={path} />}
      {p && (
        <div className="details">
          <PaymentPanel read={read} hash={hash} viewer={viewer} wide={uri === ""} />
          {uri !== "" && <FilesPanel uri={uri} folder={folder.data} loading={folder.loading} />}
        </div>
      )}
      {read.status.stage === "settled" && (
        <div className="next">
          <ButtonLink to="/x402/buy" $primary data-testid="x402-buy-another">
            Buy another picture
          </ButtonLink>
        </div>
      )}
    </Stack>
  );
};
