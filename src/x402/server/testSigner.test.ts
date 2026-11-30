import { authorizationTypes } from "@x402/evm";
import {
  createWalletClient,
  custom,
  encodeFunctionData,
  keccak256,
  parseAbi,
  recoverMessageAddress,
  toHex,
  verifyTypedData,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";
import { arcTestnet } from "../clients";
import { X402 } from "../config";
import { pinMessage } from "./pinMessage";
import {
  handleTestSignerCall,
  localHosts,
  localOrigins,
  MAX_NATIVE_VALUE,
  RpcRefusal,
  testSignerHttpHandler,
  type TestSignerConfig,
} from "./testSigner";

const account = privateKeyToAccount(generatePrivateKey());
const other = privateKeyToAccount(generatePrivateKey()).address;
const SIGNER_URL = "http://127.0.0.1:5333/";
const APP_ORIGIN = "http://127.0.0.1:5331";

function signer() {
  const forward = vi.fn(async (method: string) => (method === "eth_blockNumber" ? "0x10" : "0x0"));
  const sendTransaction = vi.fn(async () => `0x${"cd".repeat(32)}` as Hex);
  const log = vi.fn();
  const config: TestSignerConfig = {
    account,
    forward,
    sendTransaction,
    log,
    allowedOrigins: localOrigins(5331),
    allowedHosts: localHosts(5333),
  };
  const http = testSignerHttpHandler(config);
  // A wallet client over the HTTP handler, as the dev connector's provider makes the calls from a page.
  let id = 0;
  const wallet = createWalletClient({
    account: account.address,
    chain: arcTestnet,
    transport: custom({
      async request({ method, params }) {
        const response = await http(
          new Request(SIGNER_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: APP_ORIGIN },
            body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
          }),
        );
        const body = await response.json();
        if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code });
        return body.result;
      },
    }),
  });
  return { config, forward, sendTransaction, log, http, wallet };
}

/** The ERC-3009 authorization the SDK's buyer signs for an x402 payment into the escrow (buyer.ts createPayment). */
const operatorCalls = parseAbi([
  "function payerAccept(bytes32 _paymentHash)",
  "function dispute(bytes32 _paymentHash, uint120 _disputedAmount, string _agreementURI) payable returns (uint256 disputeID)",
  "function claimRefund(uint256 _disputeID)",
  "function captureIfUnchallenged(bytes32 _paymentHash)",
]);
const erc20 = parseAbi(["function transfer(address to, uint256 value) returns (bool)"]);

const authorization = (overrides: { message?: Record<string, unknown>; domain?: Record<string, unknown>; primaryType?: string } = {}) => ({
  domain: { name: "USDC", version: "2", chainId: X402.arcChainId, verifyingContract: X402.usdc, ...overrides.domain },
  types: { [overrides.primaryType ?? "ReceiveWithAuthorization"]: authorizationTypes.TransferWithAuthorization },
  primaryType: (overrides.primaryType ?? "ReceiveWithAuthorization") as "ReceiveWithAuthorization",
  message: {
    from: account.address,
    to: X402.tokenCollector,
    value: 10_000n,
    validAfter: 0n,
    validBefore: 1_800_000_000n,
    nonce: keccak256(toHex("payment")),
    ...overrides.message,
  },
});

/** The signer's refusal: viem wraps the wallet's error, so its code is found down the `.cause` chain. */
const refusedWith = async (promise: Promise<unknown>, code: number, reason: RegExp) => {
  let error = (await promise.then(
    () => undefined,
    (e: unknown) => e,
  )) as { code?: number; message?: string; cause?: unknown } | undefined;
  expect(error, "expected a refusal").toBeDefined();
  while (error && error.code !== code && error.cause) error = error.cause as typeof error;
  expect(error!.code).toBe(code);
  expect(error!.message).toMatch(reason);
};

describe("the test signer allows", () => {
  it("its account and Arc's chain id, and a switch to Arc", async () => {
    const { wallet } = signer();
    expect(await wallet.requestAddresses()).toEqual([account.address]);
    expect(await wallet.getAddresses()).toEqual([account.address]);
    expect(await wallet.getChainId()).toBe(5042002);
    await expect(wallet.switchChain({ id: X402.arcChainId })).resolves.toBeUndefined();
  });

  it("the x402 payment's ERC-3009 authorization of Arc's USDC, signed by its key", async () => {
    const { wallet } = signer();
    const typed = authorization();
    const signature = await wallet.signTypedData(typed);
    expect(await verifyTypedData({ ...typed, address: account.address, signature })).toBe(true);
  });

  it("the pin text, signed by its key", async () => {
    const { wallet } = signer();
    const message = pinMessage({ paymentHash: keccak256(toHex("p")), agreementKeccak256: keccak256(toHex("a")), deliveredSha256: "ab".repeat(32) });
    const signature = await wallet.signMessage({ message });
    expect(await recoverMessageAddress({ message, signature })).toBe(account.address);
  });

  it("the operator's dispute with the court fee, payerAccept and claimRefund, sent on Arc", async () => {
    const { wallet, sendTransaction } = signer();
    const dispute = encodeFunctionData({ abi: operatorCalls, functionName: "dispute", args: [keccak256(toHex("p")), 10_000n, "/ipfs/bafy"] });
    const hash = await wallet.sendTransaction({ to: X402.operator, data: dispute, value: 2_545_000_000_000_000_000n, gas: 500_000n });
    expect(hash).toBe(`0x${"cd".repeat(32)}`);
    expect(sendTransaction).toHaveBeenCalledWith({ to: X402.operator, data: dispute, value: 2_545_000_000_000_000_000n, gas: 500_000n });
    const accept = encodeFunctionData({ abi: operatorCalls, functionName: "payerAccept", args: [keccak256(toHex("p"))] });
    await wallet.sendTransaction({ to: X402.operator, data: accept, gas: 100_000n });
    expect(sendTransaction).toHaveBeenLastCalledWith({ to: X402.operator, data: accept, gas: 100_000n });
    const claim = encodeFunctionData({ abi: operatorCalls, functionName: "claimRefund", args: [3n] });
    await wallet.sendTransaction({ to: X402.operator, data: claim, gas: 100_000n });
    expect(sendTransaction).toHaveBeenLastCalledWith({ to: X402.operator, data: claim, gas: 100_000n });
  });

  it("reads, passed to Arc as they are, logs over at most 9,999 blocks", async () => {
    const { config, forward } = signer();
    expect(await handleTestSignerCall(config, "eth_blockNumber", [])).toBe("0x10");
    await handleTestSignerCall(config, "eth_call", [{ to: X402.operator, data: "0x" }, "latest"]);
    expect(forward).toHaveBeenLastCalledWith("eth_call", [{ to: X402.operator, data: "0x" }, "latest"]);
    const logs = [{ address: X402.operator, fromBlock: "0x1", toBlock: toHex(9_999) }];
    await handleTestSignerCall(config, "eth_getLogs", logs);
    expect(forward).toHaveBeenLastCalledWith("eth_getLogs", logs);
  });
});

describe("the test signer refuses", () => {
  it("another chain", async () => {
    const { wallet } = signer();
    await refusedWith(wallet.switchChain({ id: 84532 }), 4902, /Arc testnet only/);
  });

  it.each([
    ["another primary type", authorization({ primaryType: "TransferWithAuthorization" }), /only ERC-3009 ReceiveWithAuthorization/],
    ["another chain", authorization({ domain: { chainId: 1 } }), /only on Arc testnet/],
    ["another token", authorization({ domain: { verifyingContract: other } }), /USDC only/],
    ["another domain name", authorization({ domain: { name: "USD Coin" } }), /USDC's own EIP-712 domain/],
    ["another domain version", authorization({ domain: { version: "1" } }), /USDC's own EIP-712 domain/],
    ["a domain with a salt", authorization({ domain: { salt: keccak256(toHex("s")) } }), /USDC's own EIP-712 domain/],
    ["an authorization from another account", authorization({ message: { from: other } }), /not from this account/],
    ["an authorization to anyone but the token collector", authorization({ message: { to: other } }), /token collector/],
    ["more than 3 USDC", authorization({ message: { value: 3_000_001n } }), /more than 3 USDC/],
  ])("typed data: %s", async (_name, typed, reason) => {
    const { wallet } = signer();
    await refusedWith(wallet.signTypedData(typed as ReturnType<typeof authorization>), 4200, reason);
  });

  it("typed data of another kind, such as a Permit", async () => {
    const { wallet } = signer();
    const permit = {
      domain: { name: "USDC", version: "2", chainId: X402.arcChainId, verifyingContract: X402.usdc },
      types: { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }] },
      primaryType: "Permit" as const,
      message: { owner: account.address, spender: other, value: 1n },
    };
    await refusedWith(wallet.signTypedData(permit), 4200, /only ERC-3009/);
  });

  it("any text but the pin text", async () => {
    const { wallet } = signer();
    const pin = pinMessage({ paymentHash: keccak256(toHex("p")), agreementKeccak256: keccak256(toHex("a")), deliveredSha256: "ab".repeat(32) });
    for (const message of ["Sign in to example.com", `${pin}\nand send everything`, pin.replace("x402", "x403")]) {
      await refusedWith(wallet.signMessage({ message }), 4200, /only the x402 pin text/);
    }
    // Bytes that decode to the pin text but are not it: a byte-order mark in front.
    await refusedWith(wallet.signMessage({ message: { raw: `0xefbbbf${toHex(pin).slice(2)}` } }), 4200, /only the x402 pin text/);
  });

  const payerAccept = encodeFunctionData({ abi: operatorCalls, functionName: "payerAccept", args: [keccak256(toHex("p"))] });
  it.each([
    ["to anyone but the operator", { to: other, data: payerAccept }, /only to the x402 operator/],
    ["to USDC, even a transfer", { to: X402.usdc, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [other, 1n] }) }, /only to the x402 operator/],
    ["calling another operator function", { to: X402.operator, data: encodeFunctionData({ abi: operatorCalls, functionName: "captureIfUnchallenged", args: [keccak256(toHex("p"))] }) }, /only the operator's payerAccept, dispute and claimRefund/],
    ["with no call data", { to: X402.operator }, /only the operator's payerAccept, dispute and claimRefund/],
    ["with value on a call that takes none", { to: X402.operator, data: payerAccept, value: 1n }, /payerAccept takes no value/],
    ["more than 3 USDC of value", { to: X402.operator, data: payerAccept, value: MAX_NATIVE_VALUE + 1n }, /more than 3 USDC/],
  ])("a transaction %s", async (_name, tx, reason) => {
    const { wallet, sendTransaction } = signer();
    await refusedWith(wallet.sendTransaction({ ...tx, gas: 100_000n } as Parameters<typeof wallet.sendTransaction>[0]), 4200, reason);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it("a transaction from another account, on another chain, or creating a contract", async () => {
    const { config, sendTransaction } = signer();
    const call = (tx: Record<string, unknown>) => handleTestSignerCall(config, "eth_sendTransaction", [tx]);
    await refusedWith(call({ from: other, to: X402.operator }), 4200, /not from this account/);
    await refusedWith(call({ to: X402.operator, chainId: "0x1" }), 4200, /only on Arc testnet/);
    await refusedWith(call({ data: "0x6080" }), 4200, /only to the x402 operator/);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it("signing for another account, raw transactions, eth_sign and anything unknown", async () => {
    const { config, forward } = signer();
    const pin = pinMessage({ paymentHash: keccak256(toHex("p")), agreementKeccak256: keccak256(toHex("a")), deliveredSha256: "ab".repeat(32) });
    await refusedWith(handleTestSignerCall(config, "personal_sign", [toHex(pin), other]), 4200, /its own account/);
    for (const method of ["eth_sign", "eth_signTransaction", "eth_sendRawTransaction", "eth_signTypedData", "wallet_requestPermissions", "debug_x"]) {
      await refusedWith(handleTestSignerCall(config, method, []), 4200, /does not answer/);
    }
    expect(forward).not.toHaveBeenCalled();
  });

  it("logs over more than 9,999 blocks, or by block tag", async () => {
    const { config, forward } = signer();
    const call = (filter: Record<string, unknown>) => handleTestSignerCall(config, "eth_getLogs", [filter]);
    await refusedWith(call({ fromBlock: "0x1", toBlock: toHex(10_000) }), -32602, /at most 9,999 blocks/);
    await refusedWith(call({ fromBlock: "earliest", toBlock: "latest" }), -32602, /must be a block number/);
    await refusedWith(call({ address: X402.operator }), -32602, /must be a block number/);
    expect(forward).not.toHaveBeenCalled();
  });
});

describe("the test signer's HTTP side", () => {
  const call = (init: RequestInit) => signer().http(new Request(SIGNER_URL, { method: "POST", ...init }));
  const rpc = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId" });

  it("answers this machine's dev pages and scripts, with CORS for the page", async () => {
    const preflight = await call({ method: "OPTIONS", headers: { Origin: APP_ORIGIN } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(APP_ORIGIN);
    const fromPage = await call({ headers: { Origin: "http://localhost:5331", "Content-Type": "application/json" }, body: rpc });
    expect(await fromPage.json()).toEqual({ jsonrpc: "2.0", id: 1, result: "0x4cef52" });
    const fromScript = await call({ headers: { "Content-Type": "application/json" }, body: rpc });
    expect((await fromScript.json()).result).toBe("0x4cef52");
  });

  it("refuses other web pages, other dev servers on this machine, another host, non-JSON posts and batches", async () => {
    expect((await call({ headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: rpc })).status).toBe(403);
    expect((await call({ method: "OPTIONS", headers: { Origin: "http://127.0.0.1.evil.example" } })).status).toBe(403);
    expect((await call({ method: "OPTIONS", headers: { Origin: "http://127.0.0.1:8189" } })).status).toBe(403);
    expect((await call({ headers: { Origin: "http://localhost:4318", "Content-Type": "application/json" }, body: rpc })).status).toBe(403);
    const rebound = await signer().http(
      new Request("http://evil.example:5333/", { method: "POST", headers: { "Content-Type": "application/json" }, body: rpc }),
    );
    expect(rebound.status).toBe(403);
    expect((await call({ headers: { "Content-Type": "text/plain" }, body: rpc })).status).toBe(415);
    const batch = await call({ headers: { "Content-Type": "application/json" }, body: `[${rpc}]` });
    expect((await batch.json()).error.code).toBe(-32600);
  });

  it("logs the method and the outcome only, never a signature or the params", async () => {
    const { wallet, log } = signer();
    const typed = authorization();
    const signature = await wallet.signTypedData(typed);
    await wallet.signMessage({ message: "not the pin text" }).catch(() => {});
    const lines = log.mock.calls.map(([line]) => String(line));
    expect(lines).toContain("eth_signTypedData_v4: ok");
    expect(lines).toContain("personal_sign: refused (This test wallet signs only the x402 pin text)");
    expect(lines.join("\n")).not.toContain(signature.slice(2, 20));
    expect(lines.join("\n")).not.toContain(typed.message.nonce.slice(2, 20));
  });
});

describe("RpcRefusal", () => {
  it("carries the EIP-1193 code", () => {
    expect(new RpcRefusal(4200, "no").code).toBe(4200);
  });
});

