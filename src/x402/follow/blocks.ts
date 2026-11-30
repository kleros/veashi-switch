// Where a payment's log reads start. Scanning from the operator's deploy block on every page load grows with the
// chains (Arc makes ~7,000 blocks an hour, Arbitrum Sepolia ~11,000), so reads start near the payment instead. A start
// block must never be later than the first event it has to find: these helpers only ever answer a block whose time
// is at or before the target, and fall back to the floor (the deploy block) when unsure.

export interface BlockInfo {
  number: bigint;
  timestamp: bigint;
}

/** What the search needs of a viem public client. */
export interface BlockSource {
  getBlock(args?: { blockNumber?: bigint }): Promise<{ number: bigint | null; timestamp: bigint }>;
}

async function read(client: BlockSource, blockNumber?: bigint): Promise<BlockInfo> {
  const b = await client.getBlock(blockNumber === undefined ? undefined : { blockNumber });
  if (b.number === null) throw new Error("The RPC gave a block without a number");
  return { number: b.number, timestamp: b.timestamp };
}

export interface BlockSearch {
  /** The lowest block to answer: the contract's deploy block. */
  floor: BlockInfo;
  /** The latest block, if already read. */
  head?: BlockInfo;
  /** Close enough: stop once the answer is at most this many seconds before the target. Default 120. */
  tolerance?: bigint;
  /** At most this many block reads after the head. Default 8. */
  maxReads?: number;
}

/**
 * A block whose time is at or before `time` (seconds), at most `tolerance` seconds before it when the reads allow,
 * never below the floor. Interpolation search between a block known to be at or before the target and one known to
 * be after it: block times need not be even, every guess is checked against the chain before it is kept.
 */
export async function blockAtOrBefore(client: BlockSource, time: bigint, search: BlockSearch): Promise<bigint> {
  const { floor, tolerance = 120n, maxReads = 8 } = search;
  if (time <= floor.timestamp) return floor.number;
  const head = search.head ?? (await read(client));
  if (time >= head.timestamp) return head.number;
  let lo = floor;
  let hi = head;
  let last: "lo" | "hi" | null = null;
  let streak = 0;
  for (let reads = 0; reads < maxReads && hi.number - lo.number > 1n && time - lo.timestamp > tolerance; reads++) {
    const span = hi.timestamp - lo.timestamp;
    let guess = span > 0n ? lo.number + ((time - lo.timestamp) * (hi.number - lo.number)) / span : lo.number + 1n;
    // A halt or a burst skews the interpolation and the same bound keeps moving by little: go halfway to the middle.
    if (streak >= 2) guess = (guess + (lo.number + hi.number) / 2n) / 2n;
    if (guess <= lo.number) guess = lo.number + 1n;
    if (guess >= hi.number) guess = hi.number - 1n;
    const b = await read(client, guess);
    const side = b.timestamp <= time ? "lo" : "hi";
    if (side === "lo") lo = b;
    else hi = b;
    streak = side === last ? streak + 1 : 1;
    last = side;
  }
  return lo.number;
}

/** The blocks from `from` to `to` in chunks of at most `size`, newest last. */
export function chunks(from: bigint, to: bigint, size: bigint): [bigint, bigint][] {
  const out: [bigint, bigint][] = [];
  for (let start = from; start <= to; start += size) out.push([start, start + size - 1n < to ? start + size - 1n : to]);
  return out;
}
