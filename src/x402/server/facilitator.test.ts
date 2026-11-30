import { createRequire } from "node:module";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import * as esmFacilitator from "@x402/evm/auth-capture/facilitator";
import { createPayment, selectRequirements, withOperator } from "kleros-x402-sdk";
import { keccak256, toHex, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { X402 } from "../config";
import { createX402Facilitator, facilitatorConfig, localFacilitatorClient, offerOnlySigner } from "./facilitator";
import { pictureShop, PICTURE_PATH } from "./merchant";
import { fakeArcSigner, FAKE_TX_HASH, gasInUsdcUnits } from "./testing";

// The @x402/evm patch (.yarn/patches): on Arc, where gas is paid in USDC, the facilitator's post-settle balance check
// allows its USDC balance to fall by the gas of the `authorize` it paid, rounded up, and by nothing more.
const cjsFacilitator = createRequire(import.meta.url)("@x402/evm/auth-capture/facilitator") as typeof esmFacilitator;
const builds = [
  ["ESM", esmFacilitator.AuthCaptureEvmScheme],
  ["CJS", cjsFacilitator.AuthCaptureEvmScheme],
] as const;

const RELAYER = "0x00F89b5C19F8817827838C7cDf51C111CA5ED9f8" as Address;
// Arc's figures from the live run of 1 Dec (decision 33): 22,738 token units of gas for one authorize.
const GAS_USED = 113_690n;
const GAS_PRICE = 200_000_000_000n; // 200 gwei in Arc's 18-decimal native USDC
const GAS_UNITS = gasInUsdcUnits(GAS_USED, GAS_PRICE);

/** The live shop's 402 offer, from the merchant with no relayer key. */
async function liveOffer() {
  const shop = pictureShop({
    facilitator: localFacilitatorClient(createX402Facilitator(offerOnlySigner())),
    canSettle: false,
    cheat: "never",
  });
  const response = await shop(new Request(`https://shop.test${PICTURE_PATH}`));
  return decodePaymentRequiredHeader(response.headers.get("PAYMENT-REQUIRED")!);
}

/** A buyer's signed payment for the offer, as the SDK's fetch wrapper makes it (agreement hash as salt). */
async function signedPayment(asset: Address = X402.usdc) {
  const paymentRequired = await liveOffer();
  const account = privateKeyToAccount(generatePrivateKey());
  const deployments = withOperator(X402.network, X402.operator, X402.operatorFromBlock);
  const config = { account, store: { saveAgreement() {}, saveReceipt() {} }, asset, maxAmount: X402.priceUnits, deployments };
  const offered = { ...paymentRequired, accepts: paymentRequired.accepts.map((r) => ({ ...r, asset })) };
  const requirements = selectRequirements(config, offered);
  const payment = await createPayment(config, offered, requirements, keccak256(toHex("agreement")));
  return { payload: payment.payload as PaymentPayload, requirements: requirements as PaymentRequirements, payer: account.address };
}

describe.each(builds)("the patched balance check (%s build)", (_build, AuthCaptureEvmScheme) => {
  const settle = async (facilitatorDrop: bigint, options: { asset?: Address; receiptHasGas?: boolean } = {}) => {
    const arc = fakeArcSigner({ facilitator: RELAYER, gasUsed: GAS_USED, effectiveGasPrice: GAS_PRICE, facilitatorDrop, ...options });
    const scheme = new AuthCaptureEvmScheme(arc.signer, facilitatorConfig);
    const { payload, requirements } = await signedPayment(options.asset);
    return { result: await scheme.settle(payload, requirements), writes: arc.writes };
  };

  it("settles an Arc authorize whose relayer paid exactly its gas in USDC", async () => {
    expect(GAS_UNITS).toBe(22_738n);
    const { result, writes } = await settle(GAS_UNITS);
    expect(result).toMatchObject({ success: true, transaction: FAKE_TX_HASH, network: X402.network, amount: "10000" });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ address: X402.operator, functionName: "authorize", gas: 1_000_000n });
  });

  it("refuses one whose relayer lost more than the gas", async () => {
    const { result } = await settle(GAS_UNITS + 1n);
    expect(result).toMatchObject({ success: false, errorReason: "invalid_auth_capture_evm_simulation_failed", transaction: FAKE_TX_HASH });
  });

  it("allows no drop when the receipt does not say what the gas cost", async () => {
    const { result } = await settle(GAS_UNITS, { receiptHasGas: false });
    expect(result).toMatchObject({ success: false, errorReason: "invalid_auth_capture_evm_simulation_failed" });
    expect((await settle(0n, { receiptHasGas: false })).result.success).toBe(true);
  });

  it("keeps x402's rule for any other token on Arc: the relayer's balance of it must not fall", async () => {
    const otherToken = "0x1111111111111111111111111111111111111111" as Address;
    expect((await settle(GAS_UNITS, { asset: otherToken })).result).toMatchObject({ success: false });
    expect((await settle(0n, { asset: otherToken })).result.success).toBe(true);
  });
});

describe("the facilitator", () => {
  it("admits our operator as its only custom operator, with the example's gas cap and no refund funding", () => {
    expect(facilitatorConfig).toEqual({
      operators: [{ address: X402.operator, operatorType: "custom" }],
      customOperatorAuthorizeGasLimit: 1_000_000n,
      refundFunding: false,
    });
  });
  it("supports auth-capture on Arc, with or without a relayer key, under the same terms", async () => {
    const keyless = await localFacilitatorClient(createX402Facilitator(offerOnlySigner())).getSupported();
    const keyed = await localFacilitatorClient(createX402Facilitator(fakeArcSigner({ facilitator: RELAYER, gasUsed: 0n, effectiveGasPrice: 0n, facilitatorDrop: 0n }).signer)).getSupported();
    expect(keyless.kinds.map((k) => [k.scheme, k.network])).toEqual([["auth-capture", X402.network]]);
    expect(keyed.kinds).toEqual(keyless.kinds);
  });
  it("refuses every chain call without a relayer key", async () => {
    const signer = offerOnlySigner();
    expect(signer.getAddresses()).toEqual([X402.facilitator]);
    await expect(signer.writeContract({ address: X402.operator, abi: [], functionName: "authorize", args: [] })).rejects.toThrow(
      /X402_FACILITATOR_KEY is not set/,
    );
  });
});
