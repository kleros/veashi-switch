// The buy page's reads of the ForeignGateway and of a case's links, against stand-in clients: which block the gateway
// is read at, which missing name fails the read, where the links start and how a read under way is shared.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toHex, type Hex } from "viem";
import type { KlerosX402PaymentStatus } from "kleros-x402-sdk";

const chain = vi.hoisted(() => {
  const reporter = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
  return {
    reporter,
    head: 1_000n,
    /** By reporter: the name its PROVIDER() gives; a reporter left out answers neither PROVIDER() nor name(). */
    names: new Map<string, string>(),
    /** By oracle ID: its reporter and enabled flag. */
    oracles: [] as { reporter: `0x${string}`; enabled: boolean }[],
    defaults: { oracleIDs: [] as bigint[], threshold: 1n },
    reads: [] as { functionName: string; blockNumber?: bigint }[],
    requests: [] as { method: string; params: { fromBlock: Hex; topics: (Hex | Hex[] | null)[] }[] }[],
    /** The topic of PaymentAuthorized: a search for it finds `authorization`, at block 100. */
    authorizedTopic: "" as string,
    authorization: `0x${"a1".repeat(32)}` as Hex,
    /** The operator's log read the links make (all its topics at once) fails. */
    failLinks: false,
  };
});

vi.mock("../clients", () => {
  const readContract = async (p: { address: string; functionName: string; args?: bigint[]; blockNumber?: bigint }) => {
    chain.reads.push({ functionName: p.functionName, ...(p.blockNumber !== undefined && { blockNumber: p.blockNumber }) });
    switch (p.functionName) {
      case "getDefaultOracles":
        return chain.defaults;
      case "oracleCount":
        return BigInt(chain.oracles.length);
      case "oracles": {
        const o = chain.oracles[Number(p.args![0])];
        return [o.reporter, chain.reporter(0xa0), chain.reporter(0xb0), o.enabled];
      }
      case "PROVIDER":
      case "name": {
        const name = chain.names.get(p.address.toLowerCase());
        if (name === undefined) throw new Error("execution reverted");
        return name;
      }
    }
    throw new Error(`unexpected read ${p.functionName}`);
  };
  const client = {
    getBlockNumber: async () => chain.head,
    getBlock: async () => ({ number: chain.head, timestamp: 1_800_000_000n }),
    readContract,
    request: async (r: { method: string; params: { fromBlock: Hex; topics: (Hex | Hex[] | null)[] }[] }) => {
      chain.requests.push(r);
      const [first] = r.params[0].topics;
      if (chain.failLinks && Array.isArray(first)) throw new Error("HTTP request failed.");
      if (first !== chain.authorizedTopic) return [];
      const at = (n: number) => `0x${n.toString(16)}`;
      return [
        {
          address: "0x0000000000000000000000000000000000000001",
          topics: r.params[0].topics,
          data: "0x",
          blockNumber: at(100),
          blockHash: `0x${"0".repeat(64)}`,
          transactionHash: chain.authorization,
          transactionIndex: at(0),
          logIndex: at(0),
          removed: false,
        },
      ];
    },
  };
  return {
    arcClient: client,
    homeClient: client,
    x402Reader: {
      deployment: {
        foreignGateway: "0x9b2F1d258F7ded62874807c6DD15247b5C6Cff37",
        homeGateway: "0x4c36FFA35Ce17CbDEeEB3582288828B933faCbA5",
        homeFromBlock: 1n,
      },
      payment: async () => ({ status: "Authorized", paymentInfo: { preApprovalExpiry: 1_799_999_000 } }),
    },
  };
});

const { readCaseLinks, readGatewayBridges, readLinks, paymentAnchor } = await import("./read");
const { operatorEventsAbi, topicsOf } = await import("./abi");
chain.authorizedTopic = topicsOf(operatorEventsAbi.filter((e) => e.name === "PaymentAuthorized"))[0];

beforeEach(() => {
  chain.names.clear();
  chain.reads.length = 0;
  chain.requests.length = 0;
  chain.failLinks = false;
});

describe("readGatewayBridges", () => {
  /** Arc's gateway as on 2 Dec 2026, with its own reporters for each test (names read are kept by reporter). */
  const gateway = (base: number) => {
    chain.oracles = [
      { reporter: chain.reporter(base), enabled: true },
      { reporter: chain.reporter(base + 1), enabled: true },
      { reporter: chain.reporter(base + 2), enabled: false },
    ];
    chain.defaults = { oracleIDs: [1n], threshold: 1n };
    chain.names.set(chain.reporter(base).toLowerCase(), "axelar");
    chain.names.set(chain.reporter(base + 1).toLowerCase(), "cctp");
    chain.names.set(chain.reporter(base + 2).toLowerCase(), "layer-zero");
  };

  it("reads the default, the count and every oracle at one block", async () => {
    gateway(0x100);
    const g = await readGatewayBridges();
    expect(g).toEqual({
      oracles: [
        { id: 0, provider: "axelar", enabled: true },
        { id: 1, provider: "cctp", enabled: true },
        { id: 2, provider: "layer-zero", enabled: false },
      ],
      defaults: { ids: [1], threshold: 1 },
    });
    const gatewayReads = chain.reads.filter((r) => ["getDefaultOracles", "oracleCount", "oracles"].includes(r.functionName));
    expect(gatewayReads).toHaveLength(5);
    expect(gatewayReads.every((r) => r.blockNumber === chain.head)).toBe(true);
  });

  it("lists a bridge outside the default whose name did not come back, and fails only for one in the default", async () => {
    gateway(0x200);
    chain.names.delete(chain.reporter(0x202).toLowerCase()); // LayerZero, switched off
    expect((await readGatewayBridges()).oracles[2]).toEqual({ id: 2, provider: "", enabled: false });
    gateway(0x300);
    chain.names.delete(chain.reporter(0x301).toLowerCase()); // CCTP v2, which new disputes take
    await expect(readGatewayBridges()).rejects.toThrow("The name of bridge 1 could not be read.");
  });
});

describe("readCaseLinks", () => {
  const hash = `0x${"ab".repeat(32)}` as Hex;
  const status = {
    stage: "in-court",
    now: 1_800_000_000n,
    failedDisputes: [],
    payment: { paymentInfo: { preApprovalExpiry: 1_799_999_000 } },
    dispute: { disputeID: 2n, disputeHash: hash, step: "sent" },
  } as unknown as KlerosX402PaymentStatus;
  const start = { fromBlock: 600n, homeFromBlock: 700n };

  it("starts where the page's own reads start, without a search of its own, and keeps it for this call only", async () => {
    const { txs, linksError } = await readCaseLinks(hash, status, start);
    expect(linksError).toBeUndefined();
    expect(txs.disputes.map((d) => d.disputeID)).toEqual([2n]);
    const logs = chain.requests.filter((r) => r.method === "eth_getLogs");
    expect(logs[0].params[0].fromBlock).toBe(toHex(600n));
    // not the payment's anchor: the payment page still finds its own, with the authorization's link
    chain.requests.length = 0;
    expect(await readLinks(hash, status)).toEqual({ txs: { refunds: [], disputes: [] } });
    expect(chain.requests).toHaveLength(0);
  });

  it("shares a read under way instead of starting a second one, and reads again once it ended", async () => {
    const other = `0x${"cd".repeat(32)}` as Hex;
    const first = readCaseLinks(other, status, start);
    const second = readCaseLinks(other, status, start);
    expect(second).toBe(first);
    await first;
    const third = readCaseLinks(other, status, start);
    expect(third).not.toBe(first);
    await third;
  });

  it("leaves the payment page its authorization link when that page's links read fails after the buy page's", async () => {
    const paid = `0x${"12".repeat(32)}` as Hex;
    // the buy page's read, from its own start: no authorization in it
    expect((await readCaseLinks(paid, status, start)).txs.authorized).toBeUndefined();
    // then the payment page anchors the payment, and its links read fails
    expect(await paymentAnchor(paid)).toEqual({ fromBlock: 100n, homeFromBlock: expect.any(BigInt) });
    chain.failLinks = true;
    const { txs, linksError } = await readLinks(paid, status);
    expect(linksError).toBeDefined();
    expect(txs.authorized).toEqual({ hash: chain.authorization, block: 100n });
  });

  it("never throws: without a start or a payment it reads nothing", async () => {
    const none = { ...status, payment: undefined } as unknown as KlerosX402PaymentStatus;
    expect(await readCaseLinks(`0x${"ef".repeat(32)}` as Hex, none)).toEqual({ txs: { refunds: [], disputes: [] } });
    expect(chain.requests).toHaveLength(0);
  });
});
