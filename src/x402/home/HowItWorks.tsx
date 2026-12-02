// "How it works" for the x402 demo: the top bar's dialog on the home, buy and payment pages. The pages say what is
// true now in a headline and one short line; the why (how the escrow works, what a dispute asks, how the bridges
// carry a case, the fees) is here, grouped by topic, each answer folded under a short title so the dialog scans.
import React, { useContext } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import styled from "styled-components";
import { formatAmount } from "../../components/format";
import { ModalDialog } from "../../components/HelpDialog";
import { StepNum } from "../../components/ui";
import { DISPUTE_GAS_ALLOWANCE } from "../buy/costs";
import { formatDuration } from "./feedModel";
import { useDemoParams, type DemoParams } from "./hooks";
import { disputePrice, price } from "./prices";

export interface GuideItem {
  title: string;
  text: string;
  /** A short list under the text: the circuit's marks. */
  list?: string[];
}

export interface GuideSection {
  id: string;
  title: string;
  items: GuideItem[];
}

export interface Guide {
  steps: { title: string; text: string }[];
  sections: GuideSection[];
}

/** The dialog's words, with the live price, window, fee and jurors once read; never a made-up figure before. */
export function guide(params?: DemoParams): Guide {
  const fee = disputePrice(params);
  const gas = formatAmount(DISPUTE_GAS_ALLOWANCE, 18);
  const jurors = params?.jurors ? `${params.jurors} jurors of ` : "";
  return {
    steps: [
      { title: "Pay into escrow", text: `You sign ${price()} USDC on Arc. The money waits in escrow, a contract that holds it.` },
      {
        title: "Check the file",
        text: `${params ? `You have ${formatDuration(params.windowSeconds)} to dispute.` : "You have a set time to dispute."} This merchant sends the wrong file now and then: that is the part to try.`,
      },
      {
        title: "Court on Arbitrum",
        text: fee
          ? `A dispute costs ${fee} USDC and takes the case to ${jurors}Kleros Court on Arbitrum.`
          : `A dispute takes the case to ${jurors}Kleros Court on Arbitrum.`,
      },
      { title: "Money moves on Arc", text: "The ruling comes back to Arc, and the escrow pays you or the merchant." },
    ],
    sections: [
      {
        id: "buying",
        title: "Buying",
        items: [
          {
            title: "What x402 is",
            text:
              "x402 lets a website ask for a payment before it sends you a file. Here the file is a picture, paid with " +
              "test USDC on Arc, a public test network. Test tokens have no value.",
          },
          {
            title: "Wallet and test USDC",
            text:
              "Any wallet that can add a custom network works. Switch it to Arc Testnet, where the picture is paid for; " +
              "the buy page connects it if you have not yet. Get test USDC from Circle's faucet: pick Arc Testnet.",
          },
          {
            title: "The one signature",
            text:
              "Buying asks for one signature. It is free and costs no gas: it lets the Kleros escrow take the price " +
              "from your wallet for this picture. The merchant's server puts the payment on Arc and pays its gas.",
          },
          {
            title: "How the file is checked",
            text: "The picture's SHA-256 goes into the agreement you sign, so anyone can check the file you get against it.",
          },
          {
            title: "If the file is right",
            text:
              "Pay the merchant now with one transaction on Arc. Or wait: once the window closes, nobody can dispute, " +
              "and the merchant, or anyone, collects the money with one call to the escrow. Until then it stays in escrow.",
          },
          {
            title: "If no file arrives",
            text:
              "A merchant that takes the payment but sends no file did not deliver. The money is in escrow all the " +
              "same, and the merchant can collect it once the window closes. Without the file, the buy page cannot " +
              "show it or open a dispute.",
          },
          {
            title: "Finding a payment again",
            text:
              "Your payments on the home page lists yours, with the time left to check the file. From another device, " +
              "open a payment by its ID: 0x and 64 characters from 0-9 and a-f, as in the link the buy page gives. " +
              "The live feed shows other buyers' payments; open any to follow its case.",
          },
        ],
      },
      {
        id: "disputes",
        title: "Disputes",
        items: [
          {
            title: "What a dispute asks of your wallet",
            text:
              "Two prompts. First a free signature, so the site can pin the agreement and the file you got on IPFS, " +
              "where the jurors open them. Then one transaction that pays the dispute fee and sends the case to the " +
              "court, which decides on the whole payment.",
          },
          {
            title: "How the court decides",
            text:
              "The jurors read the files first (the evidence period), then vote. Either side can then appeal on Kleros " +
              "Court until the appeal period ends. If nobody does, the ruling is final; once it is executed on Kleros " +
              "Court it goes back to Arc, and the money moves.",
          },
          {
            title: "Following the jurors",
            text: "The case's page on Kleros Court shows where the jurors are. There the buyer is called the payer.",
          },
          {
            title: "If the court cannot open the case",
            text:
              "If Arbitrum does not open the case in time, no jurors vote. The failure crosses back to Arc, and once it " +
              "is applied the dispute window opens again, so the buyer can dispute again. A new dispute pins the files again.",
          },
          {
            title: "A payout that does not go through",
            text: "If the escrow records a ruling but cannot pay it out yet, the money stays in escrow until anyone retries the payout on Arc.",
          },
        ],
      },
      {
        id: "bridges",
        title: "Bridges and crossings",
        items: [
          {
            title: "Several bridges: k of n must agree",
            text:
              "A message between Arc and Arbitrum crosses over its route's bridges: Axelar, LayerZero, CCTP v2 or CCIP. " +
              "A route can use one bridge or several, and sets how many must deliver, for example 2 of 3: once that many " +
              "have delivered, the case goes on, so a slow or stuck bridge does not hold it up. A dispute keeps the " +
              "bridges it opened with; a buyer cannot pick them.",
          },
          {
            title: "Reading the case's circuit",
            text:
              "On the buy page and a payment's page, the top lane carries the dispute from Arc Testnet to Kleros Court " +
              "on Arbitrum Sepolia, and the bottom lane brings the ruling back. The padlock is the escrow: shut while it holds the " +
              "money, open once it pays out. Each strand is one bridge; the circle where they meet counts the " +
              "deliveries against the number needed.",
            list: [
              "A tick beside a bridge: it delivered the message.",
              "A clock and a dashed, moving strand: sent, not arrived yet.",
              "A faint strand: nothing sent on that leg yet, or the case went on without that bridge.",
              "On a narrow screen: the same circuit as a list, in order.",
            ],
          },
          {
            title: "Each bridge's message",
            text:
              "A bridge's name links to its message: Axelarscan for Axelar, LayerZero Scan for LayerZero, the CCIP " +
              "explorer for CCIP. CCTP v2 has no public explorer, so its name links to the sending transaction on the " +
              "chain's explorer.",
          },
          {
            title: "Why a crossing waits",
            text:
              "Some bridges carry a message only once the sending chain's blocks are final. With CCTP v2, Circle " +
              "signs a message from Arc within a minute, but one from Arbitrum only after about 20 minutes. This " +
              "testnet has no CCTP relayer, so someone delivers Circle's signature by hand. Then a delivery step " +
              "hands the message on: on Arbitrum to the court, on Arc to the escrow.",
          },
          {
            title: "Who moves each step",
            text:
              "A keeper opens the court case once it is on Arbitrum, usually within minutes. When a ruling or a failure " +
              "reaches Arc, the keeper applies it, usually within minutes: a ruling moves the money, a failure opens " +
              "the window again.",
          },
          {
            title: "When a page is slow",
            text:
              "A payment's page reads both chains again as the case moves, so you can close it and come back later. " +
              "Arc's public test network is shared and rate-limits, so reads can be slow or fail now and then. The " +
              "page tries again on its own; until then a list may miss the latest payments.",
          },
        ],
      },
      {
        id: "fees",
        title: "Fees",
        items: [
          {
            title: "The dispute fee",
            text: `${fee ? `${fee} USDC, the` : "The"} jurors' fee plus the bridges'. It is not returned, even if you win: a limit of this testnet demo.`,
          },
          {
            title: "Gas",
            text:
              `Arc's gas is paid in USDC. Paying the merchant costs a fraction of a cent, and a dispute allows up to ` +
              `${gas} USDC. Keep a little more than the price and the dispute fee.`,
          },
          {
            title: "If the court could not open the case",
            text: "The buyer can claim back the juror part of the dispute fee. The bridge part is not returned. This demo has no button for that claim yet.",
          },
        ],
      },
    ],
  };
}

/** The dialog's body: the four steps in view, then each topic's answers folded under their titles. */
export const GuideBody: React.FC<{ params?: DemoParams }> = ({ params }) => {
  const g = guide(params);
  return (
    <>
      <Steps data-testid="x402-help-steps">
        {g.steps.map((s, i) => (
          <li key={s.title}>
            <b>
              <StepNum aria-hidden="true">{i + 1}</StepNum>
              {s.title}
            </b>
            <span>{s.text}</span>
          </li>
        ))}
      </Steps>
      {g.sections.map((sec) => (
        <Topic key={sec.id} aria-labelledby={`x402-help-${sec.id}`} data-testid={`x402-help-${sec.id}`}>
          <h3 id={`x402-help-${sec.id}`}>{sec.title}</h3>
          {sec.items.map((it) => (
            <details key={it.title}>
              <summary>
                <span>{it.title}</span>
                <Chevron />
              </summary>
              <div className="answer">
                <p>{it.text}</p>
                {it.list && (
                  <ul>
                    {it.list.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          ))}
        </Topic>
      ))}
    </>
  );
};

/** The live figures from Arc, read only while the dialog is open (the home shares the same cached read). */
const LiveGuideBody: React.FC = () => {
  const params = useDemoParams();
  return <GuideBody params={params.data} />;
};

/**
 * The x402 "How it works" dialog. Its body mounts only while open, so the pages read nothing extra until it is. Outside
 * the app's query provider (the setup-error screen) it shows the words without the live figures.
 */
export const HowItWorks: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const live = useContext(QueryClientContext) !== undefined;
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="x402-help-h"
      title="How the x402 escrow works"
      testId="x402-help-dialog"
      width={640}
      stickyHead
    >
      {open && (live ? <LiveGuideBody /> : <GuideBody />)}
    </ModalDialog>
  );
};

const Chevron: React.FC = () => (
  <svg className="chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Steps = styled.ol`
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  li {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 14px 16px;
    border-radius: var(--r-lg);
    background: var(--surface-2);
  }
  b {
    display: flex;
    align-items: center;
    font-weight: 600;
  }
  li > span {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
  @media (max-width: 560px) {
    grid-template-columns: minmax(0, 1fr);
    li {
      padding: 12px 14px;
    }
  }
`;

const Topic = styled.section`
  display: flex;
  flex-direction: column;
  h3 {
    font-size: var(--fs-md);
    font-weight: 600;
    margin: 4px 0 6px;
  }
  details {
    border-top: 1px solid var(--stroke);
  }
  details:last-of-type {
    border-bottom: 1px solid var(--stroke);
  }
  summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 8px 2px;
    cursor: pointer;
    list-style: none;
    color: var(--text);
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary:hover {
    color: var(--purple-2);
  }
  .chev {
    flex: none;
    color: var(--text-3);
    transition: transform 0.2s var(--ease-out);
  }
  details[open] .chev {
    transform: rotate(180deg);
  }
  .answer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 2px 14px;
    color: var(--text-2);
    max-width: 62ch;
  }
  .answer ul {
    margin: 0;
    padding-left: 1.2rem;
    display: grid;
    gap: 4px;
  }
  @media (prefers-reduced-motion: reduce) {
    .chev {
      transition: none;
    }
  }
`;
