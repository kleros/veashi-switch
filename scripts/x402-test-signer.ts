// The browser reviewers' test wallet: a JSON-RPC endpoint on 127.0.0.1:X402_TEST_SIGNER_PORT holding the key in
// X402_TEST_SIGNER_KEY, signing only what the x402 demo needs on Arc (src/x402/server/testSigner.ts has the rules).
// For local reviews only: the dev wagmi connector reaches it when Vite runs with VITE_X402_TEST_SIGNER_URL; no site
// build ever does. It never prints the key, a signature or a request's params.
// Run through vite-node: node node_modules/vite-node/vite-node.mjs scripts/x402-test-signer.ts
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "../src/x402/clients";
import { X402 } from "../src/x402/config";
import { isPrivateKey } from "../src/x402/server/facilitator";
import { localHosts, localOrigins, testSignerHttpHandler } from "../src/x402/server/testSigner";
import { portFromEnv, serve } from "./x402-node-http";

const port = portFromEnv("X402_TEST_SIGNER_PORT");
// Only the demo's own page may call it: the Vite dev server on X402_APP_PORT (scripts/x402-dev.sh sets it).
const appPort = portFromEnv("X402_APP_PORT");
const key = process.env.X402_TEST_SIGNER_KEY?.trim() ?? "";
if (!isPrivateKey(key)) {
  console.error("X402_TEST_SIGNER_KEY must be set to a 32-byte hex private key");
  process.exit(1);
}
const account = privateKeyToAccount(key);
// The key is no longer needed once the account holds it.
delete process.env.X402_TEST_SIGNER_KEY;
const wallet = createWalletClient({ account, chain: arcTestnet, transport: http(X402.arcRpcUrl) });

let nextId = 1;
/** One JSON-RPC read on Arc; its error object (code, message, data) is passed back as Arc gave it. */
async function forward(method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(X402.arcRpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const body = (await response.json()) as { result?: unknown; error?: { code: number; message: string; data?: unknown } };
  if (body.error) throw body.error;
  return body.result;
}

serve(
  port,
  testSignerHttpHandler({
    account,
    allowedOrigins: localOrigins(appPort),
    allowedHosts: localHosts(port),
    forward,
    sendTransaction: (tx): Promise<Hex> => wallet.sendTransaction(tx),
    log: (line) => console.log(`[x402-test-signer] ${line}`),
  }),
  "x402-test-signer",
);
console.log(`[x402-test-signer] account ${account.address} on Arc testnet (chain ${X402.arcChainId}), for the page on port ${appPort}`);
