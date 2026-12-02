// The x402 facilitator, run inside the merchant function instead of as a server of its own: kleros-x402
// demo/facilitator.ts (x402's auth-capture facilitator example) on Arc, with our operator admitted as a custom
// operator. Its relayer key comes from X402_FACILITATOR_KEY only; it pays the gas of `authorize`, in USDC on Arc,
// which the patched @x402/evm (.yarn/patches) allows for in its balance check.
import { x402Facilitator } from "@x402/core/facilitator";
import type { FacilitatorClient } from "@x402/core/server";
import type { SupportedResponse } from "@x402/core/types";
import { toFacilitatorEvmSigner, type FacilitatorEvmSigner } from "@x402/evm";
import { AuthCaptureEvmScheme } from "@x402/evm/auth-capture/facilitator";
import { createWalletClient, getAddress, http, nonceManager, publicActions, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "../clients";
import { X402 } from "../config";

/**
 * The demo facilitator's settings: our operator admitted as a custom operator (it simulates `authorize` with
 * eth_simulateV1 before sending it), the example's gas cap, no refund funding, no fees, no receiver authorizer.
 */
export const facilitatorConfig = {
  operators: [{ address: getAddress(X402.operator), operatorType: "custom" as const }],
  customOperatorAuthorizeGasLimit: 1_000_000n,
  refundFunding: false,
};

/**
 * How long the facilitator waits for the `authorize` receipt. Arc makes a block about every half second; a Netlify
 * function that runs longer than its limit (10 s by default) is cut off, so the wait stays short.
 */
export const RECEIPT_TIMEOUT_MS = 8_000;

/** The facilitator with `signer` as its relayer, on Arc only. */
export function createX402Facilitator(signer: FacilitatorEvmSigner): x402Facilitator {
  return new x402Facilitator().register(X402.network, new AuthCaptureEvmScheme(signer, facilitatorConfig));
}

/** The relayer: the key's account on Arc, reading and simulating through the only Arc RPC with eth_simulateV1. */
export function facilitatorSignerFromKey(key: Hex): FacilitatorEvmSigner {
  const account = privateKeyToAccount(key, { nonceManager });
  const client = createWalletClient({ account, chain: arcTestnet, transport: http(X402.arcSimulateRpcUrl) }).extend(publicActions);
  return toFacilitatorEvmSigner(
    {
      address: account.address,
      getCode: (args) => client.getCode(args),
      readContract: (args) =>
        client.readContract({ ...args, args: args.args ?? [] } as Parameters<typeof client.readContract>[0]),
      simulateCalls: (args) => client.simulateCalls(args as Parameters<typeof client.simulateCalls>[0]),
      verifyTypedData: (args) => client.verifyTypedData(args as Parameters<typeof client.verifyTypedData>[0]),
      writeContract: (args) => client.writeContract(args as Parameters<typeof client.writeContract>[0]),
      sendTransaction: (args) => client.sendTransaction(args as Parameters<typeof client.sendTransaction>[0]),
      waitForTransactionReceipt: (args) => client.waitForTransactionReceipt(args),
    },
    { confirmationTimeoutMs: RECEIPT_TIMEOUT_MS },
  );
}

const noKey = async (): Promise<never> => {
  throw new Error("X402_FACILITATOR_KEY is not set: this shop can show its offer but not take a payment");
};

/**
 * A facilitator that can only describe itself, for a shop with no relayer key: the same address (the live relayer)
 * and the same capabilities, so its 402 is the live shop's, but every chain call refuses.
 */
export function offerOnlySigner(address: Address = X402.facilitator): FacilitatorEvmSigner {
  return toFacilitatorEvmSigner({
    address,
    getCode: noKey,
    readContract: noKey,
    simulateCalls: noKey,
    verifyTypedData: noKey,
    writeContract: noKey,
    sendTransaction: noKey,
    waitForTransactionReceipt: noKey,
  });
}

/** The resource server's view of a facilitator running in the same process. */
export function localFacilitatorClient(facilitator: x402Facilitator): FacilitatorClient {
  return {
    verify: (payload, requirements) => facilitator.verify(payload, requirements),
    settle: (payload, requirements) => facilitator.settle(payload, requirements),
    // x402Facilitator types its networks as plain strings; they are the CAIP-2 ids it was registered with.
    getSupported: async () => facilitator.getSupported() as SupportedResponse,
  };
}

/** A 32-byte hex private key, as viem takes it. */
export const isPrivateKey = (value: string): value is Hex => /^0x[0-9a-fA-F]{64}$/.test(value);
