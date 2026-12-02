import { describe, expect, it } from "vitest";
import { blockAtOrBefore, chunks, type BlockSource } from "./blocks";

/** A chain whose block times are uneven: 1 s blocks, then a 30 minute halt, then 0.25 s blocks. */
function unevenChain(length: number) {
  const times: bigint[] = [];
  let t = 1_000_000n;
  for (let n = 0; n < length; n++) {
    times.push(t);
    t += n === 4_000 ? 1_800n : n < 4_000 ? 1n : n % 4 === 0 ? 1n : 0n;
  }
  let reads = 0;
  const client: BlockSource = {
    async getBlock(args) {
      reads++;
      const n = args?.blockNumber ?? BigInt(length - 1);
      return { number: n, timestamp: times[Number(n)] };
    },
  };
  return { client, times, reads: () => reads };
}

describe("blockAtOrBefore", () => {
  it("never answers a block later than the target, on uneven block times", async () => {
    const { client, times } = unevenChain(20_000);
    const floor = { number: 0n, timestamp: times[0] };
    for (const target of [times[10] + 0n, times[3_999], times[4_001] - 1n, times[4_001], times[12_345], times[19_998]]) {
      const n = await blockAtOrBefore(client, target, { floor, tolerance: 0n, maxReads: 40 });
      expect(times[Number(n)] <= target, `target ${target}`).toBe(true);
    }
  });

  it("gets close in a few reads", async () => {
    const { client, times, reads } = unevenChain(20_000);
    const floor = { number: 0n, timestamp: times[0] };
    const target = times[15_000];
    const n = await blockAtOrBefore(client, target, { floor, tolerance: 120n });
    expect(target - times[Number(n)] <= 120n).toBe(true);
    expect(reads()).toBeLessThanOrEqual(9);
  });

  it("answers the floor for a time before it and the head for a time after it", async () => {
    const { client, times } = unevenChain(100);
    const floor = { number: 10n, timestamp: times[10] };
    expect(await blockAtOrBefore(client, times[3], { floor })).toBe(10n);
    expect(await blockAtOrBefore(client, times[99] + 50n, { floor })).toBe(99n);
  });

  it("stays at or before the target when it runs out of reads", async () => {
    const { client, times } = unevenChain(20_000);
    const floor = { number: 0n, timestamp: times[0] };
    const n = await blockAtOrBefore(client, times[18_000], { floor, tolerance: 0n, maxReads: 1 });
    expect(times[Number(n)] <= times[18_000]).toBe(true);
  });
});

describe("chunks", () => {
  it("covers a range in pieces of at most the size", () => {
    expect(chunks(10n, 30n, 10n)).toEqual([
      [10n, 19n],
      [20n, 29n],
      [30n, 30n],
    ]);
    expect(chunks(5n, 4n, 10n)).toEqual([]);
  });
});
