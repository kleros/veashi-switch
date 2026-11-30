// Where a payment's log reads start. `x402Reader.status` reads the operator's events on Arc from the operator's deploy
// block, and the case lookup on Arbitrum from the HomeGateway's: on 1 Dec 2026 that was one eth_getLogs on Arc (about
// two blocks a second, 10,000 blocks a call, so one more call every 83 minutes) and about 100 on Arbitrum Sepolia (13 s
// before the page could say anything). For a payment this browser signed, the signature's time bounds every event:
// klerosX402Fetch signs with `preApprovalExpiry` at most 300 s ahead (its buyer limit), and the merchant authorizes after
// the signature, so all the payment's events, and its case on Arbitrum, come after `preApprovalExpiry - 300`. Reads start
// at a block no later than a margin before that, found from the chain's pace and checked against the block's own time.

/** Seconds before `preApprovalExpiry` to start reading: the 300 s timeout, and a wide margin for clocks. */
export const BEFORE_EXPIRY_S = 7_200;
/** Blocks the chain's pace is measured over. */
export const PACE_SPAN = 20_000n;

export interface BlockAt {
  number: bigint;
  timestamp: bigint;
}

export interface Blocks {
  getBlock(args?: { blockNumber: bigint }): Promise<{ number: bigint | null; timestamp: bigint }>;
}

/** A first guess at the last block before `since` (unix seconds), counted back from `head` at the measured pace. */
export function estimateBlock(head: BlockAt, sample: BlockAt, since: bigint, floor: bigint): bigint {
  const span = head.number - sample.number;
  const secs = head.timestamp - sample.timestamp;
  if (span <= 0n || secs <= 0n || since >= head.timestamp) return since >= head.timestamp ? head.number : floor;
  const back = ((head.timestamp - since) * span) / secs + 1n;
  return head.number - back < floor ? floor : head.number - back;
}

/**
 * A block whose time is at or before `since`, and not before `floor`: the estimate, moved back (twice as far each time)
 * until the chain says its time is early enough. Block times only grow, so every later event is at or after it.
 */
export async function blockBefore(client: Blocks, since: bigint, floor: bigint): Promise<bigint> {
  const head = await client.getBlock();
  if (head.number === null || head.number <= floor) return floor;
  const sampleNumber = head.number - PACE_SPAN > floor ? head.number - PACE_SPAN : floor;
  const sample = await client.getBlock({ blockNumber: sampleNumber });
  const headAt = { number: head.number, timestamp: head.timestamp };
  let at = estimateBlock(headAt, { number: sampleNumber, timestamp: sample.timestamp }, since, floor);
  let step = (head.number - at) / 4n + 100n;
  for (let i = 0; i < 12 && at > floor; i++) {
    const block = await client.getBlock({ blockNumber: at });
    if (block.timestamp <= since) return at;
    at = at - step > floor ? at - step : floor;
    step *= 2n;
  }
  return floor;
}

/**
 * Where `x402Reader.status` should start for a payment signed in this browser, or `{}` (the deploy blocks) when the
 * signature's time is unknown or a chain does not answer.
 */
export async function paymentRange(
  preApprovalExpiry: number | bigint | undefined,
  chains: { arc: Blocks; arcFloor: bigint; home: Blocks; homeFloor: bigint },
): Promise<{ fromBlock?: bigint; homeFromBlock?: bigint }> {
  if (preApprovalExpiry === undefined || Number(preApprovalExpiry) <= 0) return {};
  const since = BigInt(preApprovalExpiry) - BigInt(BEFORE_EXPIRY_S);
  const [fromBlock, homeFromBlock] = await Promise.all([
    blockBefore(chains.arc, since, chains.arcFloor).catch(() => undefined),
    blockBefore(chains.home, since, chains.homeFloor).catch(() => undefined),
  ]);
  return { fromBlock, homeFromBlock };
}
