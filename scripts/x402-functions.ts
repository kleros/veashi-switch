// The x402 demo's Netlify functions served locally, for `scripts/x402-dev.sh` (Vite proxies /.netlify/functions here):
// GET /.netlify/functions/x402-offer, GET /.netlify/functions/x402-picture, POST /.netlify/functions/x402-pin, each the
// file's default export as Netlify runs it. Port from X402_FUNCTIONS_PORT; the functions read their secrets
// (X402_FACILITATOR_KEY, PINATA_JWT) and X402_CHEAT from this process's environment.
// Run through vite-node: node node_modules/vite-node/vite-node.mjs scripts/x402-functions.ts
import offer from "../netlify/functions/x402-offer";
import picture from "../netlify/functions/x402-picture";
import pin from "../netlify/functions/x402-pin";
import { refuse } from "../src/x402/server/http";
import { portFromEnv, serve } from "./x402-node-http";

const functions: Record<string, (req: Request) => Promise<Response>> = {
  "x402-offer": offer,
  "x402-picture": picture,
  "x402-pin": pin,
};

const port = portFromEnv("X402_FUNCTIONS_PORT");
serve(
  port,
  async (req) => {
    const name = /^\/\.netlify\/functions\/([a-z0-9-]+)\/?$/.exec(new URL(req.url).pathname)?.[1];
    const fn = name ? functions[name] : undefined;
    if (!fn) return refuse(404, "No such function.");
    const started = Date.now();
    const response = await fn(req);
    console.log(`[x402-functions] ${req.method} ${name} -> ${response.status} in ${Date.now() - started} ms`);
    return response;
  },
  "x402-functions",
);
