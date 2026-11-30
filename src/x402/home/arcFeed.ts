// The feed's chain access on Arc testnet: the shared readers of src/x402/clients.ts, one log pager for the feed.
import type { Hex } from "viem";
import { arcClient, x402Reader } from "../clients";
import { X402 } from "../config";
import { operatorPaymentEventsAbi } from "./abi";
import { PAGE_BLOCKS } from "./feedModel";
import { pagedEvents, type FeedConfig, type FeedDeps, type OperatorLog } from "./feedSource";

export const feedConfig: FeedConfig = {
  deployBlock: X402.operatorFromBlock,
  seeds: X402.seedPayments,
  pageBlocks: PAGE_BLOCKS,
};

// One pager for the app's life: it keeps the newest page's events, so coming back to the page reads only new blocks.
const events = pagedEvents(
  arcClient,
  async (from, to) =>
    (await arcClient.getLogs({
      address: X402.operator,
      events: operatorPaymentEventsAbi,
      fromBlock: from,
      toBlock: to,
      strict: true,
    })) as unknown as OperatorLog[],
);

export const arcFeedDeps: FeedDeps = {
  head: async () => {
    const b = await arcClient.getBlock();
    return { number: b.number, timestamp: Number(b.timestamp) };
  },
  events,
  payment: async (hash: Hex) => {
    const p = await x402Reader.payment(hash);
    return {
      status: p.status,
      disputeWindowEnd: Number(p.disputeWindowEnd),
      authorizedAmount: BigInt(p.authorizedAmount),
      payer: p.paymentInfo.payer,
      receiver: p.paymentInfo.receiver,
    };
  },
  dispute: async (hash: Hex, fromBlock: bigint) => (await x402Reader.status(hash, { fromBlock })).dispute,
};
