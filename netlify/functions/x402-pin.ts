// POST /.netlify/functions/x402-pin: pins a payment's dispute files for its payer (src/x402/server/pin.ts).
import { pinHandlerFromEnv } from "../../src/x402/server/env";

let handler: ((req: Request) => Promise<Response>) | undefined;

export default async (req: Request): Promise<Response> => (handler ??= pinHandlerFromEnv(process.env))(req);
