// The small pieces: the offer check, the hash check, the browser store's merge, wallet error codes, the costs.
import { describe, expect, it } from "vitest";
import { encodeAbiParameters, type Hex } from "viem";
import {
  DISPUTE_GAS_ALLOWANCE,
  decodeExtraData,
  disputeFundsFor,
  fundsFor,
  readDisputeTerms,
  shortfallFor,
  unitsToWei,
} from "./costs";
import { checkFile, readAgreement, sha256Hex } from "./hash";
import { fetchOffer, parseOffer, ShopError, shopUrl } from "./shop";
import { memoryStore } from "./store";
import { isUnknownChain, isWalletRefusal, rootMessage, walletErrorCode } from "./walletErrors";
import { X402 } from "../config";

const LIT_SHA = "0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e";
// The agreement of the disputed payment of 1 Dec (dispute 2, court case 221), as pinned for the jurors.
const LIVE_AGREEMENT = new TextEncoder().encode(
  `{"nonce":"0xaa3c605ad4b6c8233132052ad164568b86c8530b78d22ddf3148c3bc078a7a30","paymentRequired":{"x402Version":2,"error":"Payment required","resource":{"url":"http://localhost:4021/bulb.png","description":"bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: ${LIT_SHA}","mimeType":"image/png"},"accepts":[{"scheme":"auth-capture","network":"eip155:5042002","amount":"10000","asset":"0x3600000000000000000000000000000000000000","payTo":"0x03331aA9E23BD3e8E703c0D872E011f5BFB0F86F","maxTimeoutSeconds":300,"extra":{}}]}}`,
);

describe("the offer", () => {
  const good = { sha256: LIT_SHA.toUpperCase(), priceUnits: "10000", payTo: X402.merchant, operator: X402.operator, network: X402.network };
  it("reads the shop's offer", () => {
    expect(parseOffer(good)).toEqual({ ...good, sha256: LIT_SHA, priceUnits: 10_000n });
    expect(parseOffer({ ...good, priceUnits: 10_000 }).priceUnits).toBe(10_000n);
  });
  it.each([
    ["another operator", { operator: "0x0000000000000000000000000000000000000001" }, /not paid into the Kleros escrow/],
    ["another network", { network: "eip155:1" }, /not paid into the Kleros escrow/],
    ["a higher price", { priceUnits: "10001" }, /asks more/],
    ["no hash", { sha256: "abc" }, /incomplete/],
    ["a price in hex", { priceUnits: "0x10" }, /incomplete/],
  ])("refuses %s", (_n, change, error) => {
    expect(() => parseOffer({ ...good, ...change })).toThrow(error);
  });
  it("makes a shop that does not answer an error, not a blank", async () => {
    await expect(fetchOffer((async () => new Response("", { status: 502 })) as typeof fetch, "https://shop.test")).rejects.toThrow(ShopError);
    await expect(fetchOffer((async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch, "https://shop.test")).rejects.toThrow(
      /does not answer/,
    );
    const ok = await fetchOffer((async (u: RequestInfo | URL) => {
      expect(String(u)).toBe("https://shop.test/.netlify/functions/x402-offer");
      return Response.json(good);
    }) as typeof fetch, "https://shop.test");
    expect(ok.sha256).toBe(LIT_SHA);
  });
  it("builds absolute URLs for the SDK's Request", () => {
    expect(shopUrl("/.netlify/functions/x402-picture", "http://127.0.0.1:5311")).toBe("http://127.0.0.1:5311/.netlify/functions/x402-picture");
  });
});

describe("the hash check", () => {
  it("hashes with WebCrypto like sha256sum", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("reads the offered hash, price and payee from the live agreement", () => {
    expect(readAgreement(LIVE_AGREEMENT)).toMatchObject({ sha256: LIT_SHA, amount: 10_000n, payTo: X402.merchant, mimeType: "image/png" });
    expect(readAgreement(new TextEncoder().encode("not json"))).toEqual({});
  });
  it("judges against the agreement first, the offer second, and says when it cannot", () => {
    expect(checkFile(LIT_SHA, LIVE_AGREEMENT, "ff".repeat(32))).toMatchObject({ verdict: "right", source: "agreement" });
    expect(checkFile("00".repeat(32), LIVE_AGREEMENT)).toMatchObject({ verdict: "wrong", offered: LIT_SHA });
    expect(checkFile(LIT_SHA, undefined, LIT_SHA.toUpperCase())).toMatchObject({ verdict: "right", source: "offer" });
    expect(checkFile(LIT_SHA, undefined)).toMatchObject({ verdict: "unknown", offered: null, source: "none" });
  });
});

describe("the store", () => {
  const hash = `0x${"AB".repeat(32)}` as Hex;
  it("merges each write into one record per payment, keyed in lower case, newest first", async () => {
    const store = memoryStore();
    await store.saveAgreement(hash, new Uint8Array([1, 2]));
    await store.saveDelivered(hash, { name: "picture.png", type: "image/png", file: new Uint8Array([3]), sha256: "x" });
    await store.saveOffer(hash, LIT_SHA);
    const record = await store.get(hash.toLowerCase() as Hex);
    expect(record).toMatchObject({ paymentHash: hash.toLowerCase(), agreement: new Uint8Array([1, 2]), offerSha256: LIT_SHA });
    expect(record?.delivered?.name).toBe("picture.png");
    await new Promise((r) => setTimeout(r, 2));
    const later = `0x${"cd".repeat(32)}` as Hex;
    await store.saveAgreement(later, new Uint8Array([9]));
    expect((await store.list()).map((r) => r.paymentHash)).toEqual([later, hash.toLowerCase()]);
    expect(store.persistent).toBe(false);
  });
  it("keeps its own copy of the agreement bytes", async () => {
    const store = memoryStore();
    const bytes = new Uint8Array([1, 2, 3]);
    await store.saveAgreement(hash, bytes);
    bytes[0] = 99;
    expect((await store.get(hash))?.agreement?.[0]).toBe(1);
  });
});

describe("wallet errors", () => {
  const wrapped = (inner: object) => Object.assign(new Error("Transaction failed"), { cause: Object.assign(new Error("RPC error"), { cause: inner }) });
  it("finds the refusal down the cause chain", () => {
    expect(isWalletRefusal(wrapped({ code: 4001, message: "nope" }))).toBe(true);
    expect(isWalletRefusal(wrapped({ name: "UserRejectedRequestError" }))).toBe(true);
    expect(isWalletRefusal(new Error("MetaMask Tx Signature: User denied transaction signature."))).toBe(true);
    expect(isWalletRefusal(wrapped({ code: -32603, message: "execution reverted" }))).toBe(false);
    expect(walletErrorCode(wrapped({ code: -32603 }))).toBe(-32603);
  });
  it("finds an unknown chain in data.originalError too", () => {
    expect(isUnknownChain(Object.assign(new Error("x"), { data: { originalError: { code: 4902 } } }))).toBe(true);
    expect(isUnknownChain(new Error("x"))).toBe(false);
  });
  it("gives the innermost message and survives a cause loop", () => {
    const a: { message: string; cause?: unknown } = { message: "outer" };
    a.cause = { message: "inner", cause: a };
    expect(rootMessage(a)).toBe("inner");
  });
});

describe("costs", () => {
  const extra = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [8n, 3n, 1n]);
  it("decodes the court and the jurors from the extra data", () => {
    expect(decodeExtraData(extra)).toEqual({ court: 8n, jurors: 3n });
    expect(decodeExtraData("0x01")).toEqual({ court: null, jurors: null });
  });
  it("reads the window and the fee for the operator's own extra data", async () => {
    const calls: string[] = [];
    const reader = {
      readContract: async (args: { address: string; functionName: string; args?: readonly unknown[] }) => {
        calls.push(`${args.address}.${args.functionName}`);
        if (args.functionName === "disputeWindow") return 3600n;
        if (args.functionName === "arbitratorExtraData") return extra;
        expect(args.args).toEqual([extra]);
        return 2_545_000_000_000_000_000n;
      },
    };
    expect(await readDisputeTerms(reader as never)).toEqual({ disputeWindow: 3600n, arbitrationCost: 2_545_000_000_000_000_000n, court: 8n, jurors: 3n });
    expect(calls).toContain(`${X402.foreignGateway}.arbitrationCost`);
  });
  it("compares the balance with the costs in wei", () => {
    const fee = 2_545_000_000_000_000_000n;
    const price = unitsToWei(10_000n);
    expect(price).toBe(10_000_000_000_000_000n);
    expect(fundsFor(null, 10_000n, fee)).toBe("unknown");
    expect(fundsFor(price - 1n, 10_000n, fee)).toBe("empty");
    expect(fundsFor(price, 10_000n, fee)).toBe("picture-only");
    expect(fundsFor(price + fee + DISPUTE_GAS_ALLOWANCE, 10_000n, fee)).toBe("enough");
    expect(fundsFor(10n ** 20n, 10_000n, null)).toBe("picture-only");
  });

  it("covers the measured gas of a real dispute (0.0155 USDC)", () => {
    expect(DISPUTE_GAS_ALLOWANCE).toBeGreaterThanOrEqual(618_716n * 25_000_000_000n);
  });

  it("names the real shortfall for a picture and a dispute, not the whole fee", () => {
    const fee = 2_545_000_000_000_000_000n;
    const oneUsdc = 10n ** 18n;
    expect(shortfallFor(oneUsdc, 10_000n, fee)).toBe(unitsToWei(10_000n) + fee + DISPUTE_GAS_ALLOWANCE - oneUsdc);
    expect(shortfallFor(10n ** 20n, 10_000n, fee)).toBe(0n);
  });

  it("after buying, asks only for the fee and gas: the price already left the wallet", () => {
    const fee = 2_545_000_000_000_000_000n;
    expect(disputeFundsFor(fee + DISPUTE_GAS_ALLOWANCE, fee)).toBe("enough");
    expect(disputeFundsFor(fee + DISPUTE_GAS_ALLOWANCE - 1n, fee)).toBe("picture-only");
    expect(disputeFundsFor(null, fee)).toBe("unknown");
    expect(disputeFundsFor(10n ** 20n, null)).toBe("unknown");
  });
});
