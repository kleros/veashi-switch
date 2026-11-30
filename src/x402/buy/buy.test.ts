import { describe, expect, it } from "vitest";
import { keccak256, verifyTypedData, type Address, type Hex } from "viem";
import { authorizationTypes } from "@x402/evm";
import { buyPicture, deliveredName, type ShownOffer } from "./buy";
import { checkFile, sha256Hex } from "./hash";
import { memoryStore } from "./store";
import { x402Signer } from "./signer";
import { AUTHORIZE_TX, fakeShop, fakeWallet, paymentRequired, PICTURE_URL } from "./testing";
import { isWalletRefusal } from "./walletErrors";
import { X402 } from "../config";

const LIT = new TextEncoder().encode("the lit bulb's bytes");
const CRACKED = new TextEncoder().encode("the cracked bulb's bytes");

async function setup(deliver: Parameters<typeof fakeShop>[0]["deliver"], options: Parameters<typeof fakeWallet>[0] = {}) {
  const wallet = fakeWallet(options);
  const shop = fakeShop({ required: paymentRequired(await sha256Hex(LIT)), deliver });
  const store = memoryStore();
  const prompts: string[] = [];
  const signer = x402Signer(wallet.walletClient, {
    beforePrompt: () => prompts.push("open"),
    afterPrompt: () => prompts.push("signed"),
  });
  return { wallet, shop, store, signer, prompts };
}

describe("buyPicture: the 402 round trip", () => {
  it("answers the 402 with one signature into our escrow, keeps the agreement, receipt and file, and checks the hash", async () => {
    const { wallet, shop, store, signer, prompts } = await setup({ status: 200, file: LIT });
    const result = await buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch, offerSha256: await sha256Hex(LIT) });

    expect(result.status).toBe(200);
    expect(shop.requests).toHaveLength(2);
    expect(shop.requests[0].headers.has("PAYMENT-SIGNATURE")).toBe(false);
    expect(wallet.count("eth_signTypedData_v4")).toBe(1);
    expect(prompts).toEqual(["open", "signed"]);

    // The payment the shop received: our operator and escrow, the price, salted with the agreement's hash.
    const [payment] = shop.payments;
    const accepted = payment.accepted as unknown as { payTo: string; amount: string; extra: { captureAuthorizer: string } };
    expect(accepted.payTo).toBe(X402.merchant);
    expect(accepted.amount).toBe("10000");
    expect(accepted.extra.captureAuthorizer).toBe(X402.operator);
    const inner = payment.payload as { salt: Hex; signature: Hex; authorization: Record<string, string> };

    const record = await store.get(result.paymentHash);
    expect(record?.agreement).toBeDefined();
    expect(keccak256(record!.agreement!)).toBe(inner.salt);
    expect(record?.receipt?.salt).toBe(inner.salt);
    expect(record?.receipt?.status).toBe(200);
    expect(record?.receipt?.paymentInfo.payer).toBe(wallet.account.address);
    expect(record?.offerSha256).toBe(await sha256Hex(LIT));
    expect(result.authorizeTx).toBe(AUTHORIZE_TX);

    // The wallet's signature is the buyer's ERC-3009 ReceiveWithAuthorization for exactly the price, to the collector.
    const a = inner.authorization;
    expect(a.to.toLowerCase()).toBe(X402.tokenCollector.toLowerCase());
    expect(a.value).toBe("10000");
    const valid = await verifyTypedData({
      address: wallet.account.address,
      domain: { name: "USDC", version: "2", chainId: X402.arcChainId, verifyingContract: X402.usdc },
      types: { ReceiveWithAuthorization: authorizationTypes.TransferWithAuthorization },
      primaryType: "ReceiveWithAuthorization",
      message: {
        from: a.from as Address,
        to: a.to as Address,
        value: BigInt(a.value),
        validAfter: BigInt(a.validAfter),
        validBefore: BigInt(a.validBefore),
        nonce: a.nonce as Hex,
      },
      signature: inner.signature,
    });
    expect(valid).toBe(true);

    // The file kept for a dispute, and the buyer's check against the agreement's own hash.
    expect(result.delivered?.name).toBe("picture.png");
    expect(record?.delivered?.file).toEqual(LIT);
    expect(checkFile(result.delivered!.sha256, record!.agreement).verdict).toBe("right");
  });

  it("finds the wrong file when the shop cheats", async () => {
    const { store, signer, shop } = await setup({ status: 200, file: CRACKED });
    const result = await buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch });
    const record = await store.get(result.paymentHash);
    const check = checkFile(result.delivered!.sha256, record!.agreement);
    expect(check).toMatchObject({ verdict: "wrong", source: "agreement", offered: await sha256Hex(LIT), received: await sha256Hex(CRACKED) });
  });

  it("keeps the payment hash when the paid request is refused after the signature, and stores no file", async () => {
    const { store, signer, shop } = await setup({ status: 402, body: "settle failed" });
    const result = await buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch });
    expect(result.status).toBe(402);
    expect(result.delivered).toBeUndefined();
    const record = await store.get(result.paymentHash);
    expect(record?.agreement).toBeDefined();
    expect(record?.receipt?.status).toBe(402);
    expect(record?.delivered).toBeUndefined();
  });

  it("keeps the payment hash when the connection drops after the signature", async () => {
    const wallet = fakeWallet();
    const shop = fakeShop({ required: paymentRequired(await sha256Hex(LIT)), deliver: { status: 200, file: LIT }, dropPaid: true });
    const store = memoryStore();
    const result = await buyPicture({ signer: x402Signer(wallet.walletClient), store, url: PICTURE_URL, fetch: shop.fetch });
    expect(result.status).toBe(0);
    expect((await store.get(result.paymentHash))?.receipt?.status).toBe(0);
  });
});

describe("buyPicture: the 402 must be the offer shown", () => {
  const shown = async (overrides: Partial<ShownOffer> = {}): Promise<ShownOffer> => ({
    sha256: await sha256Hex(LIT),
    priceUnits: 10_000n,
    payTo: X402.merchant,
    ...overrides,
  });

  it("pays a 402 that matches the offer shown", async () => {
    const { store, signer, shop } = await setup({ status: 200, file: LIT });
    const result = await buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch, offer: await shown() });
    expect(result.status).toBe(200);
  });

  it.each([
    ["a higher price than shown", { priceUnits: 9_000n }, /not the offer shown/],
    ["another merchant than shown", { payTo: "0x0000000000000000000000000000000000000009" as Address }, /not the offer shown/],
    ["another picture than shown", { sha256: "00".repeat(32) }, /does not name the picture shown/],
  ])("refuses %s and asks the wallet nothing", async (_name, overrides, reason) => {
    const { wallet, store, signer, shop } = await setup({ status: 200, file: LIT });
    await expect(buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch, offer: await shown(overrides) })).rejects.toThrow(reason);
    expect(wallet.count("eth_signTypedData_v4")).toBe(0);
    expect(shop.requests).toHaveLength(1);
  });
});

describe("buyPicture: after the paid answer, the payment hash is never lost", () => {
  it("returns the hash with the reason when this browser cannot keep the file", async () => {
    const { store, signer, shop } = await setup({ status: 200, file: LIT });
    const failing = { ...store, saveDelivered: async () => Promise.reject(new Error("QuotaExceededError")) };
    const result = await buyPicture({ signer, store: failing, url: PICTURE_URL, fetch: shop.fetch });
    expect(result.status).toBe(200);
    expect(result.paymentHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(result.deliveryError).toMatch(/could not keep the file: QuotaExceededError/);
  });

  it("returns the hash when the store cannot be read back after paying", async () => {
    const { store, signer, shop } = await setup({ status: 200, file: LIT });
    const failing = { ...store, get: async () => Promise.reject(new Error("store gone")) };
    const result = await buyPicture({ signer, store: failing, url: PICTURE_URL, fetch: shop.fetch });
    expect(result.paymentHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(result.receipt).toBeUndefined();
  });
});

describe("buyPicture: refusals before any signature", () => {
  it.each([
    ["a price above 0.01 USDC", { amount: "10001" }, {}],
    ["another operator", {}, { captureAuthorizer: "0x0000000000000000000000000000000000000001" }],
    ["another escrow", {}, { authCaptureEscrow: "0x0000000000000000000000000000000000000002" }],
    ["another token", { asset: "0x0000000000000000000000000000000000000003" }, {}],
    ["a window over 300 s", { maxTimeoutSeconds: 301 }, {}],
    ["no payee", { payTo: "0x0000000000000000000000000000000000000000" }, {}],
  ])("refuses %s and asks the wallet nothing", async (_name, accept, extra) => {
    const wallet = fakeWallet();
    const shop = fakeShop({ required: paymentRequired(await sha256Hex(LIT), accept, extra), deliver: { status: 200, file: LIT } });
    const store = memoryStore();
    await expect(buyPicture({ signer: x402Signer(wallet.walletClient), store, url: PICTURE_URL, fetch: shop.fetch })).rejects.toThrow(
      /no auth-capture payment/,
    );
    expect(wallet.count("eth_signTypedData_v4")).toBe(0);
    expect(shop.requests).toHaveLength(1);
    expect(await store.list()).toEqual([]);
  });

  it("stops when the visitor refuses the signature: nothing is kept, nothing is paid, the prompt is asked once", async () => {
    const { wallet, store, signer, shop } = await setup({ status: 200, file: LIT }, { refuse: ["eth_signTypedData_v4"] });
    const error = await buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch }).catch((e: unknown) => e);
    expect(isWalletRefusal(error)).toBe(true);
    expect(wallet.count("eth_signTypedData_v4")).toBe(1);
    expect(shop.requests).toHaveLength(1);
    expect(await store.list()).toEqual([]);
  });

  it("asks a failing wallet once (-32603 is not retried)", async () => {
    const { wallet, store, signer, shop } = await setup(
      { status: 200, file: LIT },
      { fail: { eth_signTypedData_v4: { code: -32603, message: "Internal JSON-RPC error." } } },
    );
    await expect(buyPicture({ signer, store, url: PICTURE_URL, fetch: shop.fetch })).rejects.toThrow();
    expect(wallet.count("eth_signTypedData_v4")).toBe(1);
  });

  it("refuses a shop that answers without asking for a payment", async () => {
    const wallet = fakeWallet();
    const fetchFn = (async () => new Response("free", { status: 200 })) as typeof fetch;
    await expect(
      buyPicture({ signer: x402Signer(wallet.walletClient), store: memoryStore(), url: PICTURE_URL, fetch: fetchFn }),
    ).rejects.toThrow(/without asking for a payment/);
    expect(wallet.calls).toEqual([]);
  });
});

describe("deliveredName", () => {
  it("names the file by its type, so the jurors' folder gets delivered.<ext>", () => {
    expect(deliveredName("image/png")).toBe("picture.png");
    expect(deliveredName("image/jpeg; charset=binary")).toBe("picture.jpg");
    expect(deliveredName("application/octet-stream")).toBe("picture");
    expect(deliveredName(null)).toBe("picture");
  });
});
