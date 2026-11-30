// The feed's chain access on Arc testnet: the shared readers of src/x402/clients.ts, one log pager for the feed.
import type { Hex } from "viem";
import { arcClient, homeClient, x402Reader } from "../clients";
import { X402 } from "../config";
import { blockAtOrBefore, type BlockSource } from "../follow/blocks";
import { paymentAnchor } from "../follow/read";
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
      token: p.paymentInfo.token,
    };
  },
  dispute: async (hash: Hex, from: bigint | undefined) => {
    // A seed whose events are older than the loaded pages: start where the payment starts, as its own page does.
    const anchor = from === undefined ? await paymentAnchor(hash) : undefined;
    const fromBlock = anchor?.fromBlock ?? (from as bigint);
    const homeFromBlock = anchor?.homeFromBlock ?? (await homeStart(fromBlock).catch(() => undefined));
    try {
      return (await x402Reader.status(hash, { fromBlock, ...(homeFromBlock !== undefined && { homeFromBlock }) })).dispute;
    } catch (e) {
      // The case's event lies before the estimated Arbitrum start: read again from the HomeGateway's first block.
      const missed = /no CrossChainDisputeIncoming was found/i.test(e instanceof Error ? e.message : String(e));
      if (homeFromBlock === undefined || !missed) throw e;
      return (await x402Reader.status(hash, { fromBlock })).dispute;
    }
  },
};

/** The Arbitrum reads of a dispute start this long before its payment's first event on Arc. */
const HOME_MARGIN = 600n;
const homeStarts = new Map<string, Promise<bigint>>();

/**
 * Where a disputed row's Arbitrum reads start: a block from before its first Arc event (minus a margin), so the case
 * lookup does not scan Arbitrum Sepolia from the HomeGateway's deploy block on every load. Read once per Arc block.
 */
function homeStart(arcBlock: bigint): Promise<bigint> {
  const key = String(arcBlock);
  let p = homeStarts.get(key);
  if (!p) {
    p = (async () => {
      const at = await arcClient.getBlock({ blockNumber: arcBlock });
      const floorBlock = x402Reader.deployment.homeFromBlock;
      const floor = await homeClient.getBlock({ blockNumber: floorBlock });
      return blockAtOrBefore(homeClient as unknown as BlockSource, at.timestamp - HOME_MARGIN, {
        floor: { number: floorBlock, timestamp: floor.timestamp },
      });
    })();
    p.catch(() => homeStarts.delete(key));
    homeStarts.set(key, p);
  }
  return p;
}
