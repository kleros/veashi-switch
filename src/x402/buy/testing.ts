// Fakes for the buy flow's unit tests (never imported by the app): an EIP-1193 wallet that signs with a throwaway key
// made per test, and the demo merchant's 402 round trip as a fetch.
import { createWalletClient, custom, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequired } from "@x402/core/types";
import { arcTestnet } from "../clients";
import { X402 } from "../config";
import type { ArcWalletClient } from "./signer";

export interface WalletCall {
  method: string;
  params: unknown;
}

export interface FakeWalletOptions {
  /** Methods the visitor refuses (code 4001). */
  refuse?: string[];
  /** Methods that fail with this JSON-RPC error instead. */
  fail?: Record<string, { code: number; message: string }>;
}

/** A browser wallet on Arc: answers accounts and chain id, signs typed data and personal_sign, records every call. */
export function fakeWallet(options: FakeWalletOptions = {}) {
  const account = privateKeyToAccount(generatePrivateKey());
  const calls: WalletCall[] = [];
  const provider = {
    async request({ method, params }: { method: string; params?: unknown }) {
      calls.push({ method, params });
      if (options.refuse?.includes(method)) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
      const failure = options.fail?.[method];
      if (failure) throw Object.assign(new Error(failure.message), { code: failure.code });
      const p = (params ?? []) as unknown[];
      switch (method) {
        case "eth_accounts":
        case "eth_requestAccounts":
          return [account.address];
        case "eth_chainId":
          return toHex(X402.arcChainId);
        case "eth_signTypedData_v4": {
          const typed = JSON.parse(p[1] as string);
          const { EIP712Domain: _domain, ...types } = typed.types;
          return account.signTypedData({ domain: typed.domain, types, primaryType: typed.primaryType, message: typed.message });
        }
        case "personal_sign":
          return account.signMessage({ message: { raw: p[0] as Hex } });
      }
      throw Object.assign(new Error(`The fake wallet does not answer ${method}`), { code: 4200 });
    },
  };
  // As wagmi builds a connector's client: no retries, so a refused or failed prompt is asked once.
  const walletClient = createWalletClient({
    account: account.address,
    chain: arcTestnet,
    transport: custom(provider, { retryCount: 0 }),
  }) as ArcWalletClient;
  const count = (method: string) => calls.filter((c) => c.method === method).length;
  return { account, provider, calls, count, walletClient };
}

export const SHOP_ORIGIN = "https://shop.test";
export const PICTURE_URL = `${SHOP_ORIGIN}/.netlify/functions/x402-picture`;
export const AUTHORIZE_TX = `0x${"ab".repeat(32)}` as Hex;

/** The 402 the demo merchant sends, as the live run of 1 Dec sent it, for `sha256` and the given changes to its offer. */
export function paymentRequired(
  sha256: string,
  accept: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
): PaymentRequired {
  return {
    x402Version: 2,
    error: "Payment required",
    resource: {
      url: PICTURE_URL,
      description: `bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: ${sha256}`,
      mimeType: "image/png",
    },
    accepts: [
      {
        scheme: "auth-capture",
        network: X402.network,
        amount: "10000",
        asset: X402.usdc,
        payTo: X402.merchant,
        maxTimeoutSeconds: 300,
        extra: {
          captureAuthorizer: X402.operator,
          name: "USDC",
          version: "2",
          authCaptureEscrow: X402.escrow,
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
          ...extra,
        },
        ...accept,
      },
    ],
  } as PaymentRequired;
}

export interface FakeShopOptions {
  /** The 402 to send. */
  required: PaymentRequired;
  /** What a paid request gets: the file, or another status (the facilitator refused, the server failed). */
  deliver: { status: 200; file: Uint8Array; type?: string } | { status: number; body?: string };
  /** Throw on the paid request, as a dropped connection does. */
  dropPaid?: boolean;
}

/** The merchant's picture endpoint as a fetch: 402 without a payment, the answer with one. Records the paid payloads. */
export function fakeShop({ required, deliver, dropPaid }: FakeShopOptions) {
  const requests: Request[] = [];
  const payments: PaymentPayload[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    requests.push(req);
    const signature = req.headers.get("PAYMENT-SIGNATURE");
    if (!signature)
      return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(required) } });
    payments.push(decodePaymentSignatureHeader(signature));
    if (dropPaid) throw new TypeError("Failed to fetch");
    if (!("file" in deliver)) return new Response(deliver.body ?? "", { status: deliver.status });
    const response = encodePaymentResponseHeader({ success: true, transaction: AUTHORIZE_TX, network: X402.network });
    return new Response(deliver.file, {
      status: 200,
      headers: { "Content-Type": deliver.type ?? "image/png", "PAYMENT-RESPONSE": response },
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests, payments };
}
