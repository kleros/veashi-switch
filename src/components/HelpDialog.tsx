import React, { useEffect, useRef } from "react";
import styled, { css } from "styled-components";
import { helpNote, helpStages, helpTerms } from "./copy";
import { Icon, IconButton } from "./ui";

const Dialog = styled.dialog<{ $width: number }>`
  border: 1px solid var(--stroke-strong);
  border-radius: var(--r-lg);
  background: var(--surface);
  color: var(--text);
  padding: 0;
  width: min(${(p) => p.$width}px, calc(100% - 32px));
  max-height: calc(100dvh - 32px);
  box-shadow: var(--shadow);
  &::backdrop {
    background: var(--backdrop);
  }
`;

const In = styled.div`
  padding: 24px;
  display: grid;
  gap: 16px;
  @media (max-width: 640px) {
    padding: 18px;
  }
`;

const Top = styled.div<{ $sticky?: boolean }>`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  ${(p) =>
    p.$sticky &&
    css`
      /* a long dialog scrolls under its title, so Close stays in reach */
      position: sticky;
      top: 0;
      z-index: 1;
      margin: -24px -24px 0;
      padding: 24px 24px 12px;
      background: var(--surface);
      box-shadow: 0 1px 0 var(--stroke);
      @media (max-width: 640px) {
        margin: -18px -18px 0;
        padding: 18px 18px 10px;
      }
    `}
`;

const Steps = styled.ol`
  margin: 0;
  padding-left: 1.3rem;
  display: grid;
  gap: 10px;
  color: var(--text-2);
  b {
    color: var(--text);
    font-weight: 600;
  }
`;

const Terms = styled.dl`
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 8px 16px;
  margin: 0;
  font-size: var(--fs-sm);
  dt {
    font-weight: 600;
  }
  dd {
    margin: 0;
    color: var(--text-2);
  }
  @media (max-width: 420px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    dd {
      margin-bottom: 8px;
    }
  }
`;

const Note = styled.p`
  font-size: var(--fs-sm);
  color: var(--text-2);
`;

/**
 * A native modal dialog with a title and Close (the library has no modal). Escape closes it natively; on close the
 * focus goes back to whatever opened it. Both demos' "How it works" use it.
 */
export const ModalDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  /** The title's id, which names the dialog. */
  titleId: string;
  title: React.ReactNode;
  testId: string;
  width?: number;
  /** The title and Close stay at the top while a long dialog scrolls. */
  stickyHead?: boolean;
  children: React.ReactNode;
}> = ({ open, onClose, titleId, title, testId, width = 560, stickyHead, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement as HTMLElement | null;
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onDialogClose = () => {
      onClose();
      const o = opener.current;
      opener.current = null;
      if (o && o.isConnected) o.focus();
    };
    d.addEventListener("close", onDialogClose);
    return () => d.removeEventListener("close", onDialogClose);
  }, [onClose]);
  return (
    <Dialog
      ref={ref}
      $width={width}
      aria-labelledby={titleId}
      data-testid={testId}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <In>
        <Top $sticky={stickyHead}>
          <h2 id={titleId}>{title}</h2>
          <IconButton type="button" aria-label="Close" onClick={() => ref.current?.close()}>
            <Icon.close />
          </IconButton>
        </Top>
        {children}
      </In>
    </Dialog>
  );
};

/** "How it works" for the Gateway Lightbulb: the stages of a switch request and the words on its pages. */
export const HelpDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  names?: { foreign: string; home: string; testnet?: boolean };
}> = ({ open, onClose, names }) => {
  const network = names?.testnet ? "testnet" : "devnet";
  return (
    <ModalDialog open={open} onClose={onClose} titleId="help-h" title="How a switch request works" testId="help-dialog">
      <Steps data-testid="help-stages">
        {helpStages(network).map((st) => (
          <li key={st.lead}>
            <b>{st.lead}</b> {st.rest}
          </li>
        ))}
      </Steps>
      <h3>Words on these pages</h3>
      <Terms data-testid="help-terms">
        {helpTerms(network).map((t) => (
          <React.Fragment key={t.term}>
            <dt>{t.term}</dt>
            <dd>{t.text}</dd>
          </React.Fragment>
        ))}
      </Terms>
      <Note>{helpNote(network)}</Note>
    </ModalDialog>
  );
};
