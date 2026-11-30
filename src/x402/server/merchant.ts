// The merchant: GET /.netlify/functions/x402-picture sells the lit bulb for 0.01 USDC through x402, the payment held in
// escrow by our operator on Arc (kleros-x402 demo/merchant.ts with demo/shop.ts). The request steps are x402's Hono
// middleware (@x402/hono 2.32.0) on a fetch Request: 402 with the offer, or verify and settle (`authorize`, before
// the picture), then the picture with the PAYMENT-RESPONSE header.
import {
  FacilitatorResponseError,
  getFacilitatorResponseError,
  withPrivateCacheControl,
  x402HTTPResourceServer,
  x402ResourceServer,
  type FacilitatorClient,
  type HTTPRequestContext,
  type HTTPResponseInstructions,
  type RouteConfig,
} from "@x402/core/server";
import { AuthCaptureEvmScheme } from "@x402/evm/auth-capture/server";
import { klerosX402PaymentOption, withOperator } from "kleros-x402-sdk";
import { getAddress } from "viem";
import { X402 } from "../config";
import { json, refuse, requestAdapter } from "./http";
import { cheats, CRACKED_BULB, LIT_BULB, OFFERED_SHA256, offerDescription, type CheatMode } from "./shop";

/** Where Netlify serves the merchant function; the x402 route is matched on this path. */
export const PICTURE_PATH = "/.netlify/functions/x402-picture";

/** The price as the offer states it; x402 turns it into 10000 units of Arc's USDC (6 decimals). */
export const PRICE = "$0.01";

/** The route's payment option: auth-capture into our operator's escrow, deferred capture, no fees, paid to the merchant. */
export function pictureOption(): RouteConfig["accepts"] {
  const option = klerosX402PaymentOption({
    network: X402.network,
    // Arc's USDC signs ERC-3009 authorizations under this EIP-712 domain.
    token: { name: "USDC", version: "2" },
    deployments: withOperator(X402.network, X402.operator, X402.operatorFromBlock),
  });
  return { ...option, price: PRICE, payTo: getAddress(X402.merchant) };
}

/** The offer as JSON, for a page to show before buying (GET /.netlify/functions/x402-offer). */
export function offer() {
  return {
    sha256: OFFERED_SHA256,
    priceUnits: X402.priceUnits.toString(),
    payTo: getAddress(X402.merchant),
    operator: getAddress(X402.operator),
    network: X402.network,
  };
}

export interface PictureShopConfig {
  /** The facilitator, usually in this process (facilitator.ts). */
  facilitator: FacilitatorClient;
  /** False when the shop has no relayer key: it still answers with its offer, and refuses paid requests. */
  canSettle: boolean;
  cheat: CheatMode;
  random?: () => number;
  log?: (line: string) => void;
}

/** The facilitator failed or refused: the page gets a fixed sentence, the server log gets x402's own message. */
function facilitatorFailed(error: FacilitatorResponseError, sentence: string): Response {
  console.error("x402-picture: the facilitator failed:", error.message);
  return refuse(502, sentence);
}

/** x402's response instructions as a fetch Response. */
function toResponse(instructions: HTTPResponseInstructions): Response {
  const { status, headers, body, isHtml } = instructions;
  return new Response(isHtml ? String(body ?? "") : JSON.stringify(body ?? {}), { status, headers });
}

/** The merchant function's handler. One per function instance: x402's server initializes once, on the first request. */
export function pictureShop(config: PictureShopConfig): (req: Request) => Promise<Response> {
  const { facilitator, canSettle, cheat, random = Math.random, log = console.log } = config;
  const route: RouteConfig = { accepts: pictureOption(), description: offerDescription(OFFERED_SHA256), mimeType: "image/png" };
  // Collect-only: the facilitator relays `authorize` alone; our operator captures, refunds and rules later on chain.
  const resourceServer = new x402ResourceServer(facilitator).register(X402.network, new AuthCaptureEvmScheme({ collectOnlyRoutes: true }));
  const httpServer = new x402HTTPResourceServer(resourceServer, { [`GET ${PICTURE_PATH}`]: route });
  let initialized: Promise<void> | undefined;
  // Paid requests settle one at a time. The patched balance check reads the shared relayer's USDC before and after an
  // `authorize` and allows for that one transaction's gas: a second `authorize` from the same relayer mined in between
  // would fail a valid payment, and the buyer would pay without getting the picture. This covers one process (the
  // local server); separate function instances can still overlap.
  let settling: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(run: () => Promise<T>): Promise<T> => {
    const turn = settling.then(run, run);
    settling = turn.catch(() => undefined);
    return turn;
  };

  return async (req) => {
    const adapter = requestAdapter(req);
    const path = new URL(req.url).pathname;
    const context: HTTPRequestContext = {
      adapter,
      path,
      decodedPath: path,
      method: req.method,
      paymentHeader: adapter.getHeader("payment-signature") || adapter.getHeader("x-payment"),
    };
    if (!httpServer.requiresPayment(context)) {
      return req.method === "GET" ? refuse(404, "Nothing is sold here.") : refuse(405, "Use GET to buy the picture.", { Allow: "GET" });
    }
    if (context.paymentHeader && !canSettle) {
      return refuse(503, "The shop cannot take payments right now: its facilitator key is not set. Nothing was charged.");
    }
    try {
      await (initialized ??= httpServer.initialize());
    } catch (error) {
      initialized = undefined;
      const facilitatorError = getFacilitatorResponseError(error);
      if (facilitatorError) return facilitatorFailed(facilitatorError, "The shop's payment service could not start. Nothing was charged; try again in a moment.");
      console.error(error);
      return refuse(500, "The shop could not start. Nothing was charged.");
    }

    return context.paymentHeader ? oneAtATime(() => answer(context)) : answer(context);
  };

  /** The 402 for an unpaid request; for a paid one, verify, settle on Arc, then the picture. */
  async function answer(context: HTTPRequestContext): Promise<Response> {
    let result: Awaited<ReturnType<typeof httpServer.processHTTPRequest>>;
    try {
      // Unpaid: the 402 with the offer. Paid: verify, then `authorize` on Arc (the escrow flow settles before the handler).
      result = await httpServer.processHTTPRequest(context);
    } catch (error) {
      if (error instanceof FacilitatorResponseError) return facilitatorFailed(error, "The shop's payment service could not check the payment. Try again in a moment.");
      console.error(error);
      return refuse(500, "The payment could not be processed.");
    }
    if (result.type === "no-payment-required") return refuse(404, "Nothing is sold here.");
    if (result.type === "payment-error") return toResponse(result.response);

    // Paid and authorized: the sale. The merchant cheats on some sales and sends the cracked bulb.
    const { paymentPayload, paymentRequirements, declaredExtensions, beforeHandlerSettlement } = result;
    const cheating = cheats(cheat, random);
    log(cheating ? "sale: sending the cracked bulb (cheating)" : "sale: sending the lit bulb");
    const picture = cheating ? CRACKED_BULB : LIT_BULB;
    try {
      const settled = await httpServer.processSettlement(
        paymentPayload,
        paymentRequirements,
        declaredExtensions,
        { request: context, responseBody: Buffer.from(picture), responseHeaders: { "content-type": "image/png" } },
        undefined,
        beforeHandlerSettlement,
      );
      // A failed settlement never hands out the picture.
      if (!settled.success) return toResponse(settled.response);
      const headers = new Headers({ "Content-Type": "image/png", ...settled.headers });
      headers.set("Cache-Control", withPrivateCacheControl(headers.get("Cache-Control")));
      return new Response(new Uint8Array(picture), { status: 200, headers });
    } catch (error) {
      if (error instanceof FacilitatorResponseError) return facilitatorFailed(error, "The shop's payment service failed while putting the payment on Arc. Check the payment before you pay again.");
      console.error(error);
      return json({}, 402);
    }
  }
}
