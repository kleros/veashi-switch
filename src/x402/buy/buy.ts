// Buy the picture: GET it through the SDK's `klerosX402Fetch`, which answers the shop's 402 by signing an x402
// auth-capture payment into the Kleros escrow (the agreement hash as salt) and asks again with the payment attached.
// The facilitator behind the shop authorizes it on Arc and pays the gas; the buyer only signs.
import type { Hex } from "viem";
import type { ClientEvmSigner } from "@x402/evm";
import { klerosX402Fetch, type KlerosX402Receipt } from "kleros-x402-sdk";
import { X402 } from "../config";
import { x402Deployments } from "../clients";
import { sha256Hex } from "./hash";
import { ShopError } from "./shop";
import type { BuyStore, DeliveredFile } from "./store";

export interface BuyResult {
  paymentHash: Hex;
  /** HTTP status of the paid request: 200 delivered; anything else, the payment may still have been authorized. */
  status: number;
  delivered?: DeliveredFile;
  receipt?: KlerosX402Receipt;
  /** The facilitator's authorize transaction on Arc, from the PAYMENT-RESPONSE header. */
  authorizeTx?: Hex;
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
};

/** The local name of the received file: its extension is all the jurors' folder keeps (`delivered.png`). */
export function deliveredName(contentType: string | null): string {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  return `picture${EXTENSIONS[type] ?? ""}`;
}

export interface BuyOptions {
  signer: ClientEvmSigner;
  store: BuyStore;
  /** Absolute URL of the paid picture. */
  url: string;
  fetch?: typeof fetch;
  /** The offer's SHA-256 read before buying, kept with the payment. */
  offerSha256?: string;
}

/**
 * Pays for and receives the picture. Throws before any signature for an offer this page does not pay (wrong token,
 * operator or escrow, a price above 0.01 USDC, a window over 300 s). After the signature it never throws away the
 * payment hash: a refused or failed paid request returns its status, and the caller reads the chain.
 */
export async function buyPicture({ signer, store, url, fetch: fetchFn = fetch, offerSha256 }: BuyOptions): Promise<BuyResult> {
  let paymentHash: Hex | undefined;
  const capturing: BuyStore = {
    ...store,
    saveAgreement: async (hash, agreement) => {
      paymentHash = hash;
      await store.saveAgreement(hash, agreement);
      if (offerSha256) await store.saveOffer(hash, offerSha256);
    },
  };
  const paidFetch = klerosX402Fetch({
    account: signer,
    store: capturing,
    asset: X402.usdc,
    maxAmount: X402.priceUnits,
    deployments: x402Deployments,
    // The SDK calls it unbound; a browser's fetch must be called on window.
    fetch: (input, init) => fetchFn(input, init),
  });
  let response: Response;
  try {
    response = await paidFetch(url);
  } catch (e) {
    if (paymentHash) {
      // Signed and sent, but the answer never came (network): the shop may still have taken the payment.
      return { paymentHash, status: 0, receipt: (await store.get(paymentHash))?.receipt };
    }
    throw e;
  }
  if (!paymentHash) {
    throw new ShopError(`The shop answered without asking for a payment.\nStatus ${response.status} from ${url}.`);
  }
  const receipt = (await store.get(paymentHash))?.receipt;
  const tx = receipt?.settlement?.transaction;
  const authorizeTx = typeof tx === "string" && /^0x[0-9a-fA-F]{64}$/.test(tx) ? (tx as Hex) : undefined;
  if (response.status !== 200) return { paymentHash, status: response.status, receipt, authorizeTx };
  const file = new Uint8Array(await response.arrayBuffer());
  const type = response.headers.get("Content-Type") ?? "";
  const delivered: DeliveredFile = { name: deliveredName(type), type, file, sha256: await sha256Hex(file) };
  await store.saveDelivered(paymentHash, delivered);
  return { paymentHash, status: 200, delivered, receipt, authorizeTx };
}
