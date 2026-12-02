import { createConfig, http, injected } from "wagmi";
import { describe, expect, it, vi } from "vitest";
import { arcTestnet } from "../x402/clients";
import { DEV_ACCOUNT } from "./chain";
import { sampleDevnetEnv } from "./testing";
import { createSwitchData, createWagmiConfig } from "./index";
import {
  testSignerProvider,
  x402DevConnectors,
  x402DevConnectorsFromEnv,
  X402_TEST_SIGNER_ID,
  X402_TEST_SIGNER_NAME,
} from "./wagmi";

describe("createWagmiConfig", () => {
  it("offers only the injected connector without the test wallet", () => {
    const config = createWagmiConfig({ ...sampleDevnetEnv(), testWallet: false });
    expect(config.connectors.map((c) => c.type)).toEqual(["injected"]);
  });
  it("adds the test connector (dev account) when env.testWallet", async () => {
    const config = createWagmiConfig(sampleDevnetEnv());
    expect(config.connectors.map((c) => c.type)).toEqual(["injected", "mock"]);
    const provider = (await config.connectors[1].getProvider()) as { request: (a: { method: string }) => Promise<unknown> };
    await expect(provider.request({ method: "eth_requestAccounts" })).resolves.toEqual([DEV_ACCOUNT]);
  });
  it("has the two devnet chains, foreign first, on their local RPCs", () => {
    const config = createWagmiConfig(sampleDevnetEnv());
    expect(config.chains.map((c) => [c.id, c.rpcUrls.default.http[0]])).toEqual([
      [84530001, "http://127.0.0.1:8645"],
      [421610001, "http://localhost:8646"],
    ]);
  });
  it("refuses a non-local RPC", () => {
    const env = sampleDevnetEnv();
    env.foreign.rpcUrl = "https://mainnet.base.org";
    expect(() => createWagmiConfig(env)).toThrow(/not a local URL/);
  });
});

describe("createSwitchData", () => {
  it("describes the chains without explorers and exposes devnet.rule only with the test wallet", () => {
    const env = sampleDevnetEnv();
    const data = createSwitchData(env, createWagmiConfig(env));
    expect(data.chains().foreign).toEqual({
      key: "foreign",
      network: "devnet",
      id: 84530001,
      name: "Base-like",
      rpcUrl: "http://127.0.0.1:8645",
      explorerTxUrl: null,
      scannerTxUrl: null,
      nativeCurrency: { symbol: "ETH", decimals: 18 },
    });
    expect(data.chains().home.key).toBe("home");
    expect(typeof data.devnet?.rule).toBe("function");
    const off = { ...env, testWallet: false };
    expect(createSwitchData(off, createWagmiConfig(off)).devnet).toBeUndefined();
  });
});

describe("the x402 test wallet connector (dev only)", () => {
  const url = "http://127.0.0.1:5333";

  it("exists only in a dev server given VITE_X402_TEST_SIGNER_URL", () => {
    expect(x402DevConnectors({ dev: false, testSignerUrl: url })).toEqual([]);
    expect(x402DevConnectors({ dev: true, testSignerUrl: undefined })).toEqual([]);
    expect(x402DevConnectors({ dev: true, testSignerUrl: "" })).toEqual([]);
    expect(x402DevConnectors({ dev: true, testSignerUrl: url })).toHaveLength(1);
    // This test run has no URL: what a build or a plain `yarn dev` gets.
    expect(x402DevConnectorsFromEnv()).toEqual([]);
  });

  it("comes first and is injected, so the app's usual connect reaches it", () => {
    const config = createConfig({
      chains: [arcTestnet],
      connectors: [...x402DevConnectors({ dev: true, testSignerUrl: url }), injected({ shimDisconnect: true })],
      transports: { [arcTestnet.id]: http() },
    });
    expect(config.connectors.map((c) => [c.type, c.id, c.name])).toEqual([
      ["injected", X402_TEST_SIGNER_ID, X402_TEST_SIGNER_NAME],
      ["injected", "injected", "Injected"],
    ]);
    expect(config.connectors.find((c) => c.type === "injected")?.id).toBe(X402_TEST_SIGNER_ID);
  });

  it("sends each request as one JSON-RPC POST and passes the signer's refusals on with their code", async () => {
    const calls: unknown[] = [];
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const call = JSON.parse(String(init?.body));
      calls.push(call);
      const body =
        call.method === "eth_chainId"
          ? { jsonrpc: "2.0", id: call.id, result: "0x4cef52" }
          : { jsonrpc: "2.0", id: call.id, error: { code: 4200, message: "This test wallet does not answer eth_sign" } };
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    });
    const provider = testSignerProvider(url, fetchFn as typeof fetch);
    await expect(provider.request({ method: "eth_chainId" })).resolves.toBe("0x4cef52");
    await expect(provider.request({ method: "eth_sign", params: ["0x00", "0x00"] })).rejects.toMatchObject({ code: 4200 });
    expect(calls).toEqual([
      { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
      { jsonrpc: "2.0", id: 2, method: "eth_sign", params: ["0x00", "0x00"] },
    ]);
    expect(fetchFn.mock.calls[0][0]).toBe(url);
  });

  it("says plainly when the test wallet is not running", async () => {
    const provider = testSignerProvider(url, (async () => Promise.reject(new TypeError("fetch failed"))) as typeof fetch);
    await expect(provider.request({ method: "eth_chainId" })).rejects.toMatchObject({ code: 4900, message: /not running/ });
  });
});
