// The demo's prices as the home shows them: the picture's (fixed in the config) and a dispute's (read live from Arc).
import { formatAmount } from "../../components/format";
import { X402 } from "../config";
import type { DemoParams } from "./hooks";

/** The picture's price in USDC, as text: "0.01". */
export const price = () => formatAmount(X402.priceUnits, X402.usdcDecimals);

/** A dispute's fee in USDC (native, 18 decimals), as text; null until the demo's parameters are read. */
export const disputePrice = (p?: DemoParams) => (p ? formatAmount(p.disputeCost, 18) : null);
