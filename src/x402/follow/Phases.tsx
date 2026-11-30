import React from "react";
import styled, { css } from "styled-components";
import type { KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { Icon } from "../../components/ui";
import { Mark } from "./icons";
import { phasesOf, type CourtRead, type PhaseState } from "./model";

// Buy, Check, Court, Payout: the buy flow's four steps (boards C2-C4), for this payment.

const Box = styled.nav`
  display: grid;
  gap: 12px;
  > p {
    font-weight: 600;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    position: relative;
  }
`;

const tone: Record<PhaseState, ReturnType<typeof css>> = {
  done: css`
    .dot {
      color: var(--ok);
      border-color: var(--ok);
    }
  `,
  current: css`
    .dot {
      color: var(--on-accent);
      background: var(--purple);
      border-color: var(--purple);
    }
    .label {
      color: var(--text);
    }
  `,
  upcoming: css`
    .dot {
      color: var(--text-3);
      border-color: var(--stroke-strong);
    }
  `,
  skipped: css`
    .dot {
      color: var(--text-3);
      border-color: var(--stroke-strong);
      border-style: dashed;
    }
    .label,
    .note {
      color: var(--text-3);
    }
  `,
  failed: css`
    .dot {
      color: var(--err);
      border-color: var(--err);
    }
  `,
};

const Item = styled.li<{ $state: PhaseState }>`
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 4px;
  text-align: center;
  min-width: 0;
  /* the line to the next step, behind the dots */
  &:not(:last-child)::after {
    content: "";
    position: absolute;
    top: 13px;
    left: calc(50% + 20px);
    width: calc(100% - 40px + 8px);
    height: 2px;
    background: ${({ $state }) => ($state === "done" ? "color-mix(in srgb, var(--ok) 55%, transparent)" : "var(--stroke)")};
  }
  position: relative;
  .dot {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid;
    display: grid;
    place-items: center;
    font-size: var(--fs-sm);
    font-weight: 700;
    background: var(--ground);
    margin-bottom: 4px;
  }
  .dot svg {
    width: 16px;
    height: 16px;
  }
  .label {
    font-weight: 600;
    color: var(--text-2);
  }
  .note {
    font-size: var(--fs-sm);
    color: var(--text-2);
    overflow-wrap: anywhere;
  }
  ${({ $state }) => tone[$state]}
`;

const WORD: Record<PhaseState, string> = {
  done: "done",
  current: "now",
  upcoming: "next",
  skipped: "skipped",
  failed: "failed",
};

export const Phases: React.FC<{ status: KlerosX402PaymentStatus; court?: CourtRead }> = ({ status, court }) => {
  const { phases, step, done } = phasesOf(status, court);
  return (
    <Box aria-label="Steps of this payment" data-testid="x402-phases">
      <p>{done ? "Step 4 of 4 · done" : step !== null ? `Step ${step} of 4` : "Steps of this payment"}</p>
      <ol>
        {phases.map((p, i) => (
          <Item key={p.key} $state={p.state} aria-current={p.state === "current" ? "step" : undefined}>
            <span className="dot" aria-hidden="true">
              {p.state === "done" ? (
                <Icon.check />
              ) : p.state === "failed" ? (
                <Icon.alert />
              ) : p.state === "skipped" ? (
                <Mark.skip />
              ) : (
                i + 1
              )}
            </span>
            <span className="label">
              {p.label}
              <span className="visually-hidden">, {WORD[p.state]}</span>
            </span>
            {p.note && <span className="note">{p.note}</span>}
          </Item>
        ))}
      </ol>
    </Box>
  );
};
