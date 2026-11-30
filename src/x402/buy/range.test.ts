import { describe, expect, it } from "vitest";
import { blockBefore, BEFORE_EXPIRY_S, estimateBlock, paymentRange, type Blocks } from "./range";

/** A chain whose block n has time `timeOf(n)`; counts the reads. */
function chain(head: bigint, timeOf: (n: bigint) => bigint) {
  const reads: (bigint | "head")[] = [];
  const client: Blocks = {
    async getBlock(args) {
      const n = args?.blockNumber ?? head;
      reads.push(args ? n : "head");
      if (n > head) throw new Error("no such block");
      return { number: n, timestamp: timeOf(n) };
    },
  };
  return { client, reads };
}

describe("estimateBlock", () => {
  it("counts back at the measured pace", () => {
    // 2 blocks a second: 1000 s before the head is 2000 blocks back
    expect(estimateBlock({ number: 100_000n, timestamp: 50_000n }, { number: 80_000n, timestamp: 40_000n }, 49_000n, 0n)).toBe(97_999n);
  });
  it("stops at the floor, and gives the head for a time at or after it", () => {
    expect(estimateBlock({ number: 100_000n, timestamp: 50_000n }, { number: 80_000n, timestamp: 40_000n }, 0n, 90_000n)).toBe(90_000n);
    expect(estimateBlock({ number: 100_000n, timestamp: 50_000n }, { number: 80_000n, timestamp: 40_000n }, 60_000n, 0n)).toBe(100_000n);
  });
});

describe("blockBefore", () => {
  it("returns a block at or before the time when the pace holds", async () => {
    const { client } = chain(1_000_000n, (n) => n / 2n);
    const at = await blockBefore(client, 400_000n, 0n);
    expect(at / 2n).toBeLessThanOrEqual(400_000n);
    expect(at).toBeGreaterThan(799_000n);
  });

  it("moves back when the chain was slower before than now", async () => {
    // 1 block a second up to 900k, then 10 a second: the recent pace overshoots into the past
    const timeOf = (n: bigint) => (n <= 900_000n ? n : 900_000n + (n - 900_000n) / 10n);
    const { client, reads } = chain(1_000_000n, timeOf);
    const since = 850_000n;
    const at = await blockBefore(client, since, 0n);
    expect(timeOf(at)).toBeLessThanOrEqual(since);
    expect(reads.length).toBeLessThan(10);
  });

  it("never goes before the floor", async () => {
    const { client } = chain(1_000_000n, (n) => n);
    expect(await blockBefore(client, 10n, 500_000n)).toBe(500_000n);
    expect(await blockBefore(client, 999_999_999n, 2_000_000n)).toBe(2_000_000n);
  });
});

describe("paymentRange", () => {
  const floors = { arcFloor: 0n, homeFloor: 0n };
  it("keeps the deploy blocks when the signature's time is unknown", async () => {
    const { client } = chain(1_000n, (n) => n);
    expect(await paymentRange(undefined, { arc: client, home: client, ...floors })).toEqual({});
    expect(await paymentRange(0, { arc: client, home: client, ...floors })).toEqual({});
  });

  it("starts both chains before the signature, and falls back per chain", async () => {
    const arc = chain(2_000_000n, (n) => n / 2n);
    const home = chain(4_000_000n, (n) => n / 4n);
    const expiry = 900_000;
    const r = await paymentRange(expiry, { arc: arc.client, home: home.client, ...floors });
    expect(r.fromBlock! / 2n).toBeLessThanOrEqual(BigInt(expiry - BEFORE_EXPIRY_S));
    expect(r.homeFromBlock! / 4n).toBeLessThanOrEqual(BigInt(expiry - BEFORE_EXPIRY_S));
    const down: Blocks = { getBlock: () => Promise.reject(new Error("429")) };
    expect(await paymentRange(expiry, { arc: down, home: home.client, ...floors })).toEqual({
      fromBlock: undefined,
      homeFromBlock: r.homeFromBlock,
    });
  });
});
