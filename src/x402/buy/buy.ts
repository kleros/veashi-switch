// Buy the picture: GET it through the SDK's `klerosX402Fetch`, which answers the merchant's 402 by signing an x402
// auth-capture payment into the Kleros escrow (the agreement hash as salt) and asks again with the payment attached.
// The facilitator behind the merchant authorizes it on Arc and pays the gas; the buyer only signs.
import { isAddress, isAddressEqual, type Address, type Hex } from "viem";
import type { ClientEvmSigner } from "@x402/evm";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { klerosX402Fetch, type KlerosX402Receipt } from "kleros-x402-sdk";
import { X402 } from "../config";
import { x402Deployments } from "../clients";
import { sha256Hex } from "./hash";
import { ShopError } from "./shop";
import type { BuyStore, DeliveredFile } from "./store";
import { firstLine } from "./walletErrors";

export interface BuyResult {
  paymentHash: Hex;
  /** HTTP status of the paid request: 200 delivered; anything else, the payment may still have been authorized. */
  status: number;
  delivered?: DeliveredFile;
  receipt?: KlerosX402Receipt;
  /** The facilitator's authorize transaction on Arc, from the PAYMENT-RESPONSE header. */
  authorizeTx?: Hex;
  /** Set when the paid answer came but its file could not be read or kept here: the payment stands all the same. */
  deliveryError?: string;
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

/** What the page showed the buyer before buying: the 402 must ask for exactly this, or nothing is signed. */
export interface ShownOffer {
  /** The picture's SHA-256, lower-case hex: the 402's description must name it. */
  sha256: string;
  /** USDC base units (6 decimals). */
  priceUnits: bigint;
  payTo: Address;
}

export interface BuyOptions {
  signer: ClientEvmSigner;
  store: BuyStore;
  /** Absolute URL of the paid picture. */
  url: string;
  fetch?: typeof fetch;
  /** The offer's SHA-256 read before buying, kept with the payment. */
  offerSha256?: string;
  /** The offer shown: when given, the wallet authorizes at most its price, and only a 402 that matches it is paid. */
  offer?: ShownOffer;
}

/**
 * Refuses a 402 that is not the offer the buyer saw: every auth-capture entry on Arc must ask for its price, from its
 * merchant, in USDC, and the description the agreement keeps must name its SHA-256. Throws before any signature.
 */
export function checkQuote(response: Response, offer: ShownOffer): void {
  const header = response.headers.get("PAYMENT-REQUIRED");
  if (!header) return; // the SDK refuses a 402 without it
  let required: ReturnType<typeof decodePaymentRequiredHeader>;
  try {
    required = decodePaymentRequiredHeader(header);
  } catch {
    throw new ShopError("The merchant's payment request cannot be read. Nothing was signed.");
  }
  const ours = (required.accepts ?? []).filter((r) => r.scheme === "auth-capture" && r.network === X402.network);
  const same = (r: (typeof ours)[number]) =>
    String(r.amount) === offer.priceUnits.toString() &&
    typeof r.payTo === "string" &&
    isAddress(r.payTo) &&
    isAddressEqual(r.payTo, offer.payTo) &&
    typeof r.asset === "string" &&
    r.asset.toLowerCase() === X402.usdc.toLowerCase();
  if (ours.length === 0 || !ours.every(same)) {
    throw new ShopError(
      "The merchant's payment request is not the offer shown on this page: another price, merchant or token. " +
        "Nothing was signed; reload the page to see the current offer.",
    );
  }
  const description = required.resource?.description ?? "";
  if (!description.toLowerCase().includes(offer.sha256.toLowerCase())) {
    throw new ShopError(
      "The merchant's payment request does not name the picture shown on this page. Nothing was signed; reload the page.",
    );
  }
}

/** The store's record of a payment, or undefined when the store fails: never lose the payment hash to it. */
async function receiptOf(store: BuyStore, paymentHash: Hex): Promise<KlerosX402Receipt | undefined> {
  try {
    return (await store.get(paymentHash))?.receipt;
  } catch {
    return undefined;
  }
}

/**
 * Pays for and receives the picture. Throws before any signature for an offer this page does not pay (wrong token,
 * operator or escrow, a price above 0.01 USDC, a window over 300 s). After the signature it never throws away the
 * payment hash: a refused or failed paid request returns its status, and the caller reads the chain.
 */
export async function buyPicture({ signer, store, url, fetch: fetchFn = fetch, offerSha256, offer }: BuyOptions): Promise<BuyResult> {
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
    // Never more than the price shown (and never more than this page pays for a picture).
    maxAmount: offer && offer.priceUnits < X402.priceUnits ? offer.priceUnits : X402.priceUnits,
    deployments: x402Deployments,
    // The SDK calls it unbound; a browser's fetch must be called on window. The 402 is checked against the offer
    // shown before the SDK signs anything.
    fetch: async (input, init) => {
      const response = await fetchFn(input, init);
      if (offer && response.status === 402) checkQuote(response, offer);
      return response;
    },
  });
  let response: Response;
  try {
    response = await paidFetch(url);
  } catch (e) {
    if (paymentHash) {
      // Signed and sent, but the answer never came (network): the merchant may still have taken the payment.
      return { paymentHash, status: 0, receipt: await receiptOf(store, paymentHash) };
    }
    throw e;
  }
  if (!paymentHash) {
    throw new ShopError(`The merchant answered without asking for a payment.\nStatus ${response.status} from ${url}.`);
  }
  const receipt = await receiptOf(store, paymentHash);
  const tx = receipt?.settlement?.transaction;
  const authorizeTx = typeof tx === "string" && /^0x[0-9a-fA-F]{64}$/.test(tx) ? (tx as Hex) : undefined;
  if (response.status !== 200) return { paymentHash, status: response.status, receipt, authorizeTx };
  // From here the payment stands: a failure to read, hash or keep the file is reported, never thrown.
  let delivered: DeliveredFile | undefined;
  try {
    const file = new Uint8Array(await response.arrayBuffer());
    const type = response.headers.get("Content-Type") ?? "";
    delivered = { name: deliveredName(type), type, file, sha256: await sha256Hex(file) };
  } catch (e) {
    return { paymentHash, status: 200, receipt, authorizeTx, deliveryError: `The file did not arrive whole: ${firstLine(e)}` };
  }
  try {
    await store.saveDelivered(paymentHash, delivered);
  } catch (e) {
    return { paymentHash, status: 200, delivered, receipt, authorizeTx, deliveryError: `This browser could not keep the file: ${firstLine(e)}` };
  }
  return { paymentHash, status: 200, delivered, receipt, authorizeTx };
}
