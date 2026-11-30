// GET /.netlify/functions/x402-picture: the x402 merchant (src/x402/server/merchant.ts). Without PAYMENT-SIGNATURE it
// answers 402 with the offer; with one, the facilitator verifies and authorizes the payment on Arc, then the picture.
import { pictureShopFromEnv } from "../../src/x402/server/env";

let handler: ((req: Request) => Promise<Response>) | undefined;

export default async (req: Request): Promise<Response> => (handler ??= pictureShopFromEnv(process.env))(req);
