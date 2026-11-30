import {
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
  decodePaymentSignatureHeader,
  encodePaymentSignatureHeader,
} from "@x402/core/http";
import type { FacilitatorClient } from "@x402/core/server";
import { klerosX402Fetch, withOperator } from "kleros-x402-sdk";
import { keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";
import offerFunction from "../../../netlify/functions/x402-offer";
import { X402 } from "../config";
import { pictureShopFromEnv } from "./env";
import { createX402Facilitator, localFacilitatorClient, offerOnlySigner } from "./facilitator";
import { offer, pictureShop, PICTURE_PATH } from "./merchant";
import { CRACKED_BULB, LIT_BULB } from "./shop";
import { fakeArcSigner, FAKE_TX_HASH, gasInUsdcUnits, memoryStore } from "./testing";

const URL_ = `https://veashi-switch.test${PICTURE_PATH}`;

/** The 402 of the live run of 1 Dec (payment 0x085aa0d4…9c2e's agreement.json), but for its resource URL. */
const LIVE_OFFER = {
  x402Version: 2,
  error: "Payment required",
  resource: {
    description:
      "bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: 0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e",
    mimeType: "image/png",
  },
  accepts: [
    {
      scheme: "auth-capture",
      network: "eip155:5042002",
      amount: "10000",
      asset: "0x3600000000000000000000000000000000000000",
      payTo: "0x03331aA9E23BD3e8E703c0D872E011f5BFB0F86F",
      maxTimeoutSeconds: 300,
      extra: {
        captureAuthorizer: "0x9b724cb029F098a62f64F0163c35D708F0fb2aC4",
        name: "USDC",
        version: "2",
        authCaptureEscrow: "0xf96815976523E00e65Be8f34cA5e64b4f41EB19c",
        operatorType: "custom",
        paymentFlow: "escrow",
        captureMode: "deferred",
        assetTransferMethod: "eip3009",
        receiverAuthorizer: "0x0000000000000000000000000000000000000000",
        captureDeadline: 281474976710655,
        refundDeadline: 281474976710655,
        feeRecipient: "0x0000000000000000000000000000000000000000",
        minFeeBps: 0,
        maxFeeBps: 0,
      },
    },
  ],
};

/** A facilitator that answers without a chain: settle as given, the rest as the real one on Arc. */
function fakeFacilitator(answers: { settled?: boolean } = {}) {
  const real = localFacilitatorClient(createX402Facilitator(offerOnlySigner()));
  const payerOf = (payload: { payload: Record<string, unknown> }) => (payload.payload.authorization as { from: Address }).from;
  const client: FacilitatorClient = {
    getSupported: () => real.getSupported(),
    verify: vi.fn(async (payload) => ({ isValid: true, payer: payerOf(payload) })),
    settle: vi.fn(async (payload, requirements) =>
      answers.settled === false
        ? { success: false, errorReason: "invalid_transaction_state", transaction: "", network: requirements.network, payer: payerOf(payload) }
        : { success: true, transaction: FAKE_TX_HASH, network: requirements.network, payer: payerOf(payload), amount: requirements.amount },
    ),
  };
  return client;
}

/** A buyer paying through the SDK's fetch wrapper, its requests answered by `shop` in-process. */
function buyer(shop: (req: Request) => Promise<Response>) {
  const account = privateKeyToAccount(generatePrivateKey());
  const store = memoryStore();
  const pay = klerosX402Fetch({
    account,
    store,
    asset: X402.usdc,
    maxAmount: X402.priceUnits,
    deployments: withOperator(X402.network, X402.operator, X402.operatorFromBlock),
    fetch: (input, init) => shop(new Request(input, init)),
  });
  return { account, store, buy: () => pay(URL_) };
}

describe("the 402 offer", () => {
  const shop = pictureShop({ facilitator: fakeFacilitator(), canSettle: true, cheat: "never" });

  it("answers an unpaid GET with 402 and the live shop's PAYMENT-REQUIRED offer, for this URL", async () => {
    const response = await shop(new Request(URL_));
    expect(response.status).toBe(402);
    expect(response.headers.get("Cache-Control")).toMatch(/no-store/);
    const header = response.headers.get("PAYMENT-REQUIRED");
    expect(header).toBeTruthy();
    const decoded = decodePaymentRequiredHeader(header!);
    expect(decoded).toEqual({ ...LIVE_OFFER, resource: { ...LIVE_OFFER.resource, url: URL_ } });
    expect(decoded.accepts[0].amount).toBe(X402.priceUnits.toString());
  });

  it("gives the same offer with no relayer key", async () => {
    const keyless = pictureShopFromEnv({});
    const response = await keyless(new Request(URL_));
    expect(response.status).toBe(402);
    expect(decodePaymentRequiredHeader(response.headers.get("PAYMENT-REQUIRED")!)).toEqual({
      ...LIVE_OFFER,
      resource: { ...LIVE_OFFER.resource, url: URL_ },
    });
  });

  it("serves the offer as JSON for the page", async () => {
    expect(offer()).toEqual({
      sha256: X402.offeredSha256,
      priceUnits: "10000",
      payTo: X402.merchant,
      operator: X402.operator,
      network: "eip155:5042002",
    });
    const response = await offerFunction(new Request("https://veashi-switch.test/.netlify/functions/x402-offer"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(offer());
    expect((await offerFunction(new Request("https://x.test/.netlify/functions/x402-offer", { method: "POST" }))).status).toBe(405);
  });

  it("refuses other methods and paths", async () => {
    expect((await shop(new Request(URL_, { method: "POST" }))).status).toBe(405);
    expect((await shop(new Request("https://veashi-switch.test/.netlify/functions/other"))).status).toBe(404);
  });
});

describe("a paid request", () => {
  it("is verified and settled once, then answered with the offered picture and PAYMENT-RESPONSE", async () => {
    const facilitator = fakeFacilitator();
    const log = vi.fn();
    const { account, store, buy } = buyer(pictureShop({ facilitator, canSettle: true, cheat: "never", log }));
    const response = await buy();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toMatch(/private/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(LIT_BULB);
    expect(decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE")!)).toMatchObject({
      success: true,
      transaction: FAKE_TX_HASH,
      network: X402.network,
      payer: account.address,
    });
    // The escrow flow settles (authorize) before the picture; the facilitator verifies inside its settle.
    expect(facilitator.settle).toHaveBeenCalledTimes(1);
    expect(facilitator.verify).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("sale: sending the lit bulb");
    // The buyer kept the agreement (the 402 header verbatim with a nonce) whose keccak256 is the payment's salt.
    const [[paymentHash, agreement]] = [...store.agreements];
    const receipt = store.receipts.get(paymentHash) as { salt: Hex; status: number; paymentInfo: { payer: Address } };
    expect(keccak256(agreement)).toBe(receipt.salt);
    expect(receipt.status).toBe(200);
    expect(receipt.paymentInfo.payer).toBe(account.address);
    expect(new TextDecoder().decode(agreement)).toMatch(/^\{"nonce":"0x[0-9a-f]{64}","paymentRequired":\{"x402Version":2,/);
  });

  it("sends the cracked bulb when the merchant cheats", async () => {
    const { buy } = buyer(pictureShop({ facilitator: fakeFacilitator(), canSettle: true, cheat: "always", log: () => {} }));
    expect(new Uint8Array(await (await buy()).arrayBuffer())).toEqual(CRACKED_BULB);
  });

  it("never hands out the picture when the payment does not settle", async () => {
    const { buy } = buyer(pictureShop({ facilitator: fakeFacilitator({ settled: false }), canSettle: true, cheat: "never", log: () => {} }));
    const response = await buy();
    expect(response.status).toBe(402);
    expect(response.headers.get("Content-Type")).not.toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).not.toEqual(LIT_BULB);
  });

  it("settles paid requests one at a time, so one relayer's balance check never sees another's gas", async () => {
    const facilitator = fakeFacilitator();
    const settle = facilitator.settle;
    let inFlight = 0;
    let most = 0;
    facilitator.settle = async (...args) => {
      most = Math.max(most, ++inFlight);
      await new Promise((r) => setTimeout(r, 20));
      try {
        return await settle(...args);
      } finally {
        inFlight--;
      }
    };
    const shop = pictureShop({ facilitator, canSettle: true, cheat: "never", log: () => {} });
    const answers = await Promise.all([buyer(shop).buy(), buyer(shop).buy(), buyer(shop).buy()]);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(most).toBe(1);
  });

  it("is refused before any chain call when the shop has no relayer key", async () => {
    const facilitator = fakeFacilitator();
    const { buy } = buyer(pictureShop({ facilitator, canSettle: false, cheat: "never" }));
    const response = await buy();
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/Nothing was charged/);
    expect(facilitator.verify).not.toHaveBeenCalled();
    expect(facilitator.settle).not.toHaveBeenCalled();
  });
});

describe("a paid request through the real facilitator, on a fake Arc", () => {
  const RELAYER = "0x00F89b5C19F8817827838C7cDf51C111CA5ED9f8" as Address;
  const gas = { gasUsed: 113_690n, effectiveGasPrice: 200_000_000_000n };
  const shopOn = (facilitatorDrop: bigint) => {
    const arc = fakeArcSigner({ facilitator: RELAYER, ...gas, facilitatorDrop });
    const shop = pictureShop({ facilitator: localFacilitatorClient(createX402Facilitator(arc.signer)), canSettle: true, cheat: "never", log: () => {} });
    return { arc, shop };
  };

  it("authorizes the payment on our operator and sells the picture when the relayer paid only the gas", async () => {
    const { arc, shop } = shopOn(gasInUsdcUnits(gas.gasUsed, gas.effectiveGasPrice));
    const response = await buyer(shop).buy();
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(LIT_BULB);
    expect(arc.writes.map((w) => [w.address, w.functionName])).toEqual([[X402.operator, "authorize"]]);
  });

  it("answers 402 without the picture, and sends nothing, when the buyer's signature does not verify", async () => {
    const { arc, shop } = shopOn(0n);
    // The buyer's ERC-3009 signature with one byte of r changed: it no longer recovers to the payer.
    const tampered = async (req: Request) => {
      const header = req.headers.get("PAYMENT-SIGNATURE");
      if (!header) return shop(req);
      const payment = decodePaymentSignatureHeader(header);
      const signature = (payment.payload as { signature: Hex }).signature;
      (payment.payload as { signature: Hex }).signature = `0x${signature[2] === "0" ? "1" : "0"}${signature.slice(3)}` as Hex;
      const headers = new Headers(req.headers);
      headers.set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payment));
      return shop(new Request(req, { headers }));
    };
    const response = await buyer(tampered).buy();
    expect(response.status).toBe(402);
    expect(decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE")!)).toMatchObject({
      success: false,
      errorReason: "invalid_auth_capture_evm_signature",
    });
    expect(new Uint8Array(await response.arrayBuffer())).not.toEqual(LIT_BULB);
    expect(arc.writes).toEqual([]);
  });

  it("answers 402 without the picture when the relayer lost more than the gas", async () => {
    const { shop } = shopOn(gasInUsdcUnits(gas.gasUsed, gas.effectiveGasPrice) + 1n);
    const response = await buyer(shop).buy();
    expect(response.status).toBe(402);
    expect(decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE")!)).toMatchObject({
      success: false,
      errorReason: "invalid_auth_capture_evm_simulation_failed",
    });
    expect(new Uint8Array(await response.arrayBuffer())).not.toEqual(LIT_BULB);
  });
});

describe("the merchant's environment", () => {
  it("refuses to run with a bad X402_CHEAT or a malformed key, and never echoes the key", async () => {
    const cheat = await pictureShopFromEnv({ X402_CHEAT: "sometimes" })(new Request(URL_));
    expect(cheat.status).toBe(500);
    expect((await cheat.json()).error).toMatch(/X402_CHEAT takes random, always or never/);
    const secret = "0xnot-a-key-but-a-secret";
    const key = await pictureShopFromEnv({ X402_FACILITATOR_KEY: secret })(new Request(URL_));
    expect(key.status).toBe(500);
    const text = await key.text();
    expect(text).toMatch(/X402_FACILITATOR_KEY is not a 32-byte hex key/);
    expect(text).not.toContain("secret");
  });
});
