// The demo merchant the buy flow talks to: lane 4's Netlify functions on this site. The offer is read before buying, so
// the page shows the price and the file's SHA-256 first, and refuses an offer into anything but our escrow operator.
import { getAddress, isAddress, isAddressEqual, type Address } from "viem";
import { X402 } from "../config";

export const SHOP_PATHS = {
  /** 402 without a payment, the picture (and a PAYMENT-RESPONSE header) with one. */
  picture: "/.netlify/functions/x402-picture",
  /** The offer, no payment: `{ sha256, priceUnits, payTo, operator, network }`. */
  offer: "/.netlify/functions/x402-offer",
  /** Pins the agreement and the delivered file for a dispute, after the payer signs `pinMessage`. */
  pin: "/.netlify/functions/x402-pin",
} as const;

/** An absolute URL on this site: the SDK builds a `Request`, which rejects a relative URL outside a page. */
export const shopUrl = (path: string, origin: string = window.location.origin) => new URL(path, origin).toString();

/** A refusal the page shows as it is: one plain sentence, the technical detail after a newline. */
export class ShopError extends Error {
  override name = "ShopError";
}

export interface ShopOffer {
  /** Lower-case hex, as `sha256sum` prints it. */
  sha256: string;
  /** In USDC base units (6 decimals). */
  priceUnits: bigint;
  payTo: Address;
  operator: Address;
  network: string;
}

const asUnits = (v: unknown): bigint | null => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === "string" && /^\d+$/.test(v)) return BigInt(v);
  return null;
};

/** The offer JSON, checked: our network, our operator, a price within what this page pays. */
export function parseOffer(json: unknown): ShopOffer {
  const o = (json ?? {}) as Record<string, unknown>;
  const sha256 = typeof o.sha256 === "string" ? o.sha256.toLowerCase() : "";
  const priceUnits = asUnits(o.priceUnits);
  const payTo = typeof o.payTo === "string" && isAddress(o.payTo) ? getAddress(o.payTo) : null;
  const operator = typeof o.operator === "string" && isAddress(o.operator) ? getAddress(o.operator) : null;
  const network = typeof o.network === "string" ? o.network : "";
  if (!/^[0-9a-f]{64}$/.test(sha256) || priceUnits === null || !payTo || !operator)
    throw new ShopError(`The merchant's offer is incomplete.\n${JSON.stringify(json)}`);
  if (network !== X402.network || !isAddressEqual(operator, X402.operator))
    throw new ShopError(
      "The merchant's offer is not paid into the Kleros escrow this page uses.\n" +
        `Offer: ${network} ${operator}; page: ${X402.network} ${X402.operator}.`,
    );
  if (priceUnits > X402.priceUnits)
    throw new ShopError(`The merchant asks more than this page pays for one picture.\nOffer: ${priceUnits} units.`);
  return { sha256, priceUnits, payTo, operator, network };
}

/** GET the offer. A shop that does not answer is an error state, never a blank. */
export async function fetchOffer(fetchFn: typeof fetch = fetch, origin?: string): Promise<ShopOffer> {
  let response: Response;
  try {
    response = await fetchFn(shopUrl(SHOP_PATHS.offer, origin));
  } catch (e) {
    throw new ShopError(`The demo merchant does not answer. Check your connection and try again.\n${String(e)}`);
  }
  if (!response.ok)
    throw new ShopError(`The demo merchant does not answer right now.\nThe offer returned status ${response.status}.`);
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ShopError("The demo merchant sent an offer this page cannot read.");
  }
  return parseOffer(json);
}
