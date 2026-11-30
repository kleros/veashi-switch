// The x402 demo's dev-only wallet: a wagmi connector over the browser reviewers' test signer
// (scripts/x402-test-signer.ts), a JSON-RPC endpoint on 127.0.0.1 that signs only the demo's Arc payments, pin texts
// and transactions. It exists only in `vite` dev with VITE_X402_TEST_SIGNER_URL set: never in a site build, where
// import.meta.env.DEV is false and the bundler drops this code. (src/data/index.ts reads the whole import.meta.env, so
// a build run with the variable set would still carry the URL string, unused; scripts/x402-dev.sh never builds.)
import { injected, type CreateConnectorFn } from "wagmi";
import type { EIP1193Provider } from "viem";

/** The connector's id and the name a wallet menu shows. */
export const X402_TEST_SIGNER_ID = "x402TestSigner";
export const X402_TEST_SIGNER_NAME = "x402 test wallet (local)";

interface RpcError extends Error {
  code: number;
  data?: unknown;
}

/**
 * An EIP-1193 provider whose every request is one JSON-RPC POST to `url`. The signer's refusals come back as errors
 * with its code (4200: the wallet does not do this; 4902: not Arc), as a browser wallet's would.
 */
export function testSignerProvider(url: string, fetchFn: typeof fetch = (...args) => fetch(...args)): EIP1193Provider {
  let id = 0;
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const provider = {
    async request({ method, params }: { method: string; params?: unknown }) {
      let response: Response;
      try {
        response = await fetchFn(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: params ?? [] }),
        });
      } catch {
        throw Object.assign(new Error(`The local test wallet at ${url} is not running`), { code: 4900 }) as RpcError;
      }
      const body = (await response.json().catch(() => ({}))) as { result?: unknown; error?: { code: number; message: string; data?: unknown } };
      if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code, data: body.error.data }) as RpcError;
      if (!response.ok) throw Object.assign(new Error(`The local test wallet answered ${response.status}`), { code: -32603 }) as RpcError;
      return body.result;
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    },
    removeListener(event: string, listener: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(listener);
    },
  };
  return provider as unknown as EIP1193Provider;
}

/**
 * The test wallet as an injected connector, so the app's usual "connect" (the first injected connector) reaches it
 * with no other change; it stays on Arc testnet, the only chain the signer takes.
 */
export function x402TestSignerConnector(url: string): CreateConnectorFn {
  const provider = testSignerProvider(url);
  return injected({ target: { id: X402_TEST_SIGNER_ID, name: X402_TEST_SIGNER_NAME, provider: provider as never } });
}

/** The rule: the test wallet only in a dev server, and only with its URL. */
export function x402DevConnectors(vars: { dev: boolean; testSignerUrl?: string | undefined }): CreateConnectorFn[] {
  return vars.dev && vars.testSignerUrl ? [x402TestSignerConnector(vars.testSignerUrl)] : [];
}

/**
 * This build's dev connectors, to put before the injected one (src/data/index.ts createWagmiConfig). In a site build
 * DEV is the constant false, so the bundler drops the connector.
 */
export function x402DevConnectorsFromEnv(): CreateConnectorFn[] {
  if (!import.meta.env.DEV) return [];
  return x402DevConnectors({ dev: true, testSignerUrl: import.meta.env.VITE_X402_TEST_SIGNER_URL });
}
