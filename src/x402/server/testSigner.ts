// The browser reviewers' test wallet (scripts/x402-test-signer.ts runs it): a JSON-RPC endpoint on 127.0.0.1 holding
// one key, which signs only what the x402 demo needs on Arc testnet and refuses everything else. Never part of a
// site build: the dev wagmi connector (src/data/wagmi.ts) talks to it only in `vite` dev with VITE_X402_TEST_SIGNER_URL.
//
// It answers eth_accounts, eth_requestAccounts and eth_chainId itself, accepts a switch to Arc and nothing else,
// forwards a fixed list of reads to Arc, and signs only:
// - eth_signTypedData_v4: USDC's ERC-3009 ReceiveWithAuthorization on Arc, under USDC's own EIP-712 domain, from this
//   account to the escrow's token collector, for at most 3 USDC (an x402 payment into the escrow);
// - personal_sign: the pin text of pinMessage.ts, byte for byte, nothing else;
// - eth_sendTransaction: on Arc, to our operator only, calling payerAccept, dispute (with at most 3 USDC of native
//   value, the court fee) or claimRefund.
// Over HTTP it answers only the demo's own page (one origin, given at start) and requests addressed to its own host.
import {
  getAddress,
  hexToString,
  isAddress,
  isAddressEqual,
  isHex,
  parseAbi,
  stringToHex,
  toFunctionSelector,
  type Address,
  type Hex,
  type LocalAccount,
} from "viem";
import { X402 } from "../config";
import { parsePinMessage, pinMessage } from "./pinMessage";

export const TEST_SIGNER_CHAIN_ID = X402.arcChainId;
const CHAIN_ID_HEX = `0x${TEST_SIGNER_CHAIN_ID.toString(16)}`;
/** Native value cap of a transaction: 3 USDC (Arc's native USDC has 18 decimals). */
export const MAX_NATIVE_VALUE = 3n * 10n ** 18n;
/** Cap of a signed authorization: 3 USDC in the ERC-20's 6 decimals. */
export const MAX_AUTHORIZATION_UNITS = 3n * 10n ** 6n;
/** USDC's EIP-712 domain on Arc, which every ERC-3009 authorization of it is signed under (merchant.ts offers it). */
export const USDC_DOMAIN = { name: "USDC", version: "2" } as const;

/** The operator calls the buy flow makes, by selector, and whether each may carry native value. */
const OPERATOR_CALLS: ReadonlyMap<Hex, { name: string; payable: boolean }> = new Map(
  parseAbi([
    "function payerAccept(bytes32 _paymentHash)",
    "function dispute(bytes32 _paymentHash, uint120 _disputedAmount, string _agreementURI) payable returns (uint256 disputeID)",
    "function claimRefund(uint256 _disputeID)",
  ]).map((f) => [toFunctionSelector(f), { name: f.name, payable: f.stateMutability === "payable" }] as const),
);

/** The largest eth_getLogs span forwarded, inclusive: Arc's RPC answers fewer than 10,000 blocks. */
export const MAX_LOG_SPAN = 9_999n;

/** Reads passed to Arc unchanged. */
export const FORWARDED_READS: readonly string[] = [
  "eth_blockNumber",
  "eth_call",
  "eth_estimateGas",
  "eth_feeHistory",
  "eth_gasPrice",
  "eth_getBalance",
  "eth_getBlockByHash",
  "eth_getBlockByNumber",
  "eth_getCode",
  "eth_getLogs", // at most 9,999 blocks: allowedLogQuery
  "eth_getStorageAt",
  "eth_getTransactionByHash",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas",
  "net_version",
];

/** EIP-1193 / JSON-RPC error codes the signer answers with. */
export const RPC_ERRORS = { unsupported: 4200, unrecognizedChain: 4902, invalidParams: -32602, invalidRequest: -32600, internal: -32603 } as const;

export class RpcRefusal extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}
const refuse = (code: number, message: string): never => {
  throw new RpcRefusal(code, message);
};

/** A transaction the signer agreed to send, in viem's terms. */
export interface AllowedTransaction {
  to: Address;
  data?: Hex;
  value?: bigint;
  gas?: bigint;
}

export interface TestSignerConfig {
  account: LocalAccount;
  /** The pages allowed to call it, exactly ("http://127.0.0.1:5331"); a browser request from any other is refused. */
  allowedOrigins: readonly string[];
  /** The hosts requests must be addressed to ("127.0.0.1:5333"), against DNS rebinding; unchecked when absent. */
  allowedHosts?: readonly string[];
  /** A read forwarded to Arc. */
  forward(method: string, params: unknown[]): Promise<unknown>;
  /** Signs and sends an allowed transaction on Arc; resolves to its hash. */
  sendTransaction(tx: AllowedTransaction): Promise<Hex>;
  /** One line per request: the method and allowed or why refused. Never keys, signatures or params. */
  log?: (line: string) => void;
}

const sameAddress = (value: unknown, address: Address) => typeof value === "string" && isAddress(value) && isAddressEqual(value, address);

const toBigInt = (value: unknown, what: string): bigint => {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^(0x[0-9a-fA-F]+|\d+)$/.test(value)) return BigInt(value);
  return refuse(RPC_ERRORS.invalidParams, `${what} is not a number`);
};

/** The chain id a signing request names: a number, a decimal string or hex. */
const chainIdOf = (value: unknown) => (value === undefined ? undefined : Number(toBigInt(value, "chainId")));

interface TypedData {
  domain: Record<string, unknown>;
  types: Record<string, { name: string; type: string }[]>;
  primaryType: string;
  message: Record<string, unknown>;
}

/** The ERC-3009 authorization fields, in order; ReceiveWithAuthorization has exactly these. */
const AUTHORIZATION_FIELDS = [
  { name: "from", type: "address" },
  { name: "to", type: "address" },
  { name: "value", type: "uint256" },
  { name: "validAfter", type: "uint256" },
  { name: "validBefore", type: "uint256" },
  { name: "nonce", type: "bytes32" },
] as const;

/** Checks an eth_signTypedData_v4 request against the one kind the signer signs; returns it ready for viem. */
export function allowedTypedData(account: Address, params: unknown[]): TypedData {
  const [address, raw] = params;
  if (!sameAddress(address, account)) refuse(RPC_ERRORS.unsupported, "This test wallet signs only for its own account");
  let data: TypedData;
  try {
    data = (typeof raw === "string" ? JSON.parse(raw) : raw) as TypedData;
  } catch {
    return refuse(RPC_ERRORS.invalidParams, "The typed data is not valid JSON");
  }
  if (typeof data !== "object" || data === null || typeof data.domain !== "object" || typeof data.message !== "object") {
    refuse(RPC_ERRORS.invalidParams, "The typed data has no domain or message");
  }
  if (data.primaryType !== "ReceiveWithAuthorization") refuse(RPC_ERRORS.unsupported, "This test wallet signs only ERC-3009 ReceiveWithAuthorization");
  if (chainIdOf(data.domain.chainId) !== TEST_SIGNER_CHAIN_ID) refuse(RPC_ERRORS.unsupported, "This test wallet signs only on Arc testnet");
  if (!sameAddress(data.domain.verifyingContract, X402.usdc)) refuse(RPC_ERRORS.unsupported, "This test wallet signs authorizations of Arc's USDC only");
  const domainKeys = Object.keys(data.domain).filter((k) => data.domain[k] !== undefined);
  const sameDomain =
    data.domain.name === USDC_DOMAIN.name &&
    data.domain.version === USDC_DOMAIN.version &&
    domainKeys.every((k) => ["name", "version", "chainId", "verifyingContract"].includes(k));
  if (!sameDomain) refuse(RPC_ERRORS.unsupported, "This test wallet signs only under USDC's own EIP-712 domain (USDC, version 2)");
  const fields = data.types?.ReceiveWithAuthorization;
  const sameFields =
    Array.isArray(fields) &&
    fields.length === AUTHORIZATION_FIELDS.length &&
    fields.every((f, i) => f?.name === AUTHORIZATION_FIELDS[i].name && f?.type === AUTHORIZATION_FIELDS[i].type);
  if (!sameFields) refuse(RPC_ERRORS.unsupported, "ReceiveWithAuthorization does not have the ERC-3009 fields");
  const { message } = data;
  if (!sameAddress(message.from, account)) refuse(RPC_ERRORS.unsupported, "The authorization is not from this account");
  if (!sameAddress(message.to, X402.tokenCollector)) refuse(RPC_ERRORS.unsupported, "The authorization is not to the escrow's token collector");
  const value = toBigInt(message.value, "value");
  if (value > MAX_AUTHORIZATION_UNITS) refuse(RPC_ERRORS.unsupported, "The authorization is for more than 3 USDC");
  if (typeof message.nonce !== "string" || !isHex(message.nonce) || message.nonce.length !== 66) {
    refuse(RPC_ERRORS.invalidParams, "The authorization nonce is not 32 bytes");
  }
  return {
    domain: { ...USDC_DOMAIN, chainId: TEST_SIGNER_CHAIN_ID, verifyingContract: getAddress(X402.usdc) },
    types: { ReceiveWithAuthorization: [...AUTHORIZATION_FIELDS] },
    primaryType: "ReceiveWithAuthorization",
    message: {
      from: getAddress(message.from as string),
      to: getAddress(message.to as string),
      value,
      validAfter: toBigInt(message.validAfter, "validAfter"),
      validBefore: toBigInt(message.validBefore, "validBefore"),
      nonce: message.nonce,
    },
  };
}

/** Checks a personal_sign request: the pin text only, byte for byte. Returns the message's hex bytes. */
export function allowedPersonalMessage(account: Address, params: unknown[]): Hex {
  const [raw, address] = params;
  if (!sameAddress(address, account)) refuse(RPC_ERRORS.unsupported, "This test wallet signs only for its own account");
  if (typeof raw !== "string") return refuse(RPC_ERRORS.invalidParams, "The message is not a string");
  // Wallets take the message as hex bytes (viem sends it so); plain text is accepted too.
  const parts = parsePinMessage(isHex(raw) ? hexToString(raw) : raw);
  if (!parts) return refuse(RPC_ERRORS.unsupported, "This test wallet signs only the x402 pin text");
  // Decoding can change bytes (a byte-order mark, invalid UTF-8): sign only what rebuilds to the same bytes.
  const canonical = stringToHex(pinMessage(parts));
  const given = isHex(raw) ? raw.toLowerCase() : stringToHex(raw);
  if (given !== canonical) refuse(RPC_ERRORS.unsupported, "This test wallet signs only the x402 pin text");
  return canonical;
}

/** Checks an eth_getLogs request: one block hash, or numbered blocks at most 9,999 apart (Arc's limit). */
export function allowedLogQuery(params: unknown[]): unknown[] {
  const [filter] = params as [Record<string, unknown> | undefined];
  if (typeof filter !== "object" || filter === null) return refuse(RPC_ERRORS.invalidParams, "No log filter given");
  if (typeof filter.blockHash === "string") return params;
  const block = (value: unknown, what: string) =>
    typeof value === "string" && /^0x[0-9a-fA-F]+$/.test(value)
      ? BigInt(value)
      : refuse(RPC_ERRORS.invalidParams, `${what} must be a block number: this test wallet reads at most 9,999 blocks of logs`);
  const from = block(filter.fromBlock, "fromBlock");
  const to = block(filter.toBlock, "toBlock");
  if (to < from || to - from + 1n > MAX_LOG_SPAN) refuse(RPC_ERRORS.invalidParams, "This test wallet reads at most 9,999 blocks of logs at a time");
  return params;
}

/** Checks an eth_sendTransaction request: Arc, to the operator, one of the buy flow's calls, at most 3 USDC of value. */
export function allowedTransaction(account: Address, params: unknown[]): AllowedTransaction {
  const [tx] = params as [Record<string, unknown> | undefined];
  if (typeof tx !== "object" || tx === null) return refuse(RPC_ERRORS.invalidParams, "No transaction given");
  if (tx.from !== undefined && !sameAddress(tx.from, account)) refuse(RPC_ERRORS.unsupported, "The transaction is not from this account");
  if (tx.chainId !== undefined && chainIdOf(tx.chainId) !== TEST_SIGNER_CHAIN_ID) refuse(RPC_ERRORS.unsupported, "This test wallet sends only on Arc testnet");
  if (typeof tx.to !== "string" || !sameAddress(tx.to, X402.operator)) {
    refuse(RPC_ERRORS.unsupported, "This test wallet sends only to the x402 operator");
  }
  const value = tx.value === undefined ? 0n : toBigInt(tx.value, "value");
  if (value > MAX_NATIVE_VALUE) refuse(RPC_ERRORS.unsupported, "The transaction sends more than 3 USDC");
  const data = tx.data ?? tx.input;
  if (data !== undefined && (typeof data !== "string" || !isHex(data))) refuse(RPC_ERRORS.invalidParams, "The transaction data is not hex");
  const call = typeof data === "string" ? OPERATOR_CALLS.get(data.slice(0, 10).toLowerCase() as Hex) : undefined;
  if (!call) refuse(RPC_ERRORS.unsupported, "This test wallet calls only the operator's payerAccept, dispute and claimRefund");
  if (value > 0n && !call!.payable) refuse(RPC_ERRORS.unsupported, `${call!.name} takes no value`);
  return {
    to: getAddress(tx.to as string),
    ...(data !== undefined && { data: data as Hex }),
    ...(value > 0n && { value }),
    ...(tx.gas !== undefined && { gas: toBigInt(tx.gas, "gas") }),
  };
}

/** The signer's answer to one JSON-RPC call: the result, or an RpcRefusal thrown. */
export async function handleTestSignerCall(config: TestSignerConfig, method: string, params: unknown[]): Promise<unknown> {
  const { account } = config;
  switch (method) {
    case "eth_accounts":
    case "eth_requestAccounts":
      return [account.address];
    case "eth_chainId":
      return CHAIN_ID_HEX;
    case "wallet_switchEthereumChain":
    case "wallet_addEthereumChain": {
      const [target] = params as [{ chainId?: unknown } | undefined];
      if (chainIdOf(target?.chainId) === TEST_SIGNER_CHAIN_ID) return null;
      return refuse(RPC_ERRORS.unrecognizedChain, "This test wallet is on Arc testnet only");
    }
    case "eth_signTypedData_v4":
      return account.signTypedData(allowedTypedData(account.address, params) as Parameters<LocalAccount["signTypedData"]>[0]);
    case "personal_sign":
      return account.signMessage({ message: { raw: allowedPersonalMessage(account.address, params) } });
    case "eth_sendTransaction":
      return config.sendTransaction(allowedTransaction(account.address, params));
    case "eth_getLogs":
      return config.forward(method, allowedLogQuery(params));
    default:
      if (FORWARDED_READS.includes(method)) return config.forward(method, params);
      return refuse(RPC_ERRORS.unsupported, `This test wallet does not answer ${method}`);
  }
}

/** The demo page's origins for a dev server on this machine's `port`: 127.0.0.1 and localhost, that port only. */
export const localOrigins = (port: number): string[] => [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
/** The signer's own address as a request names it, for `allowedHosts`. */
export const localHosts = (port: number): string[] => [`127.0.0.1:${port}`, `localhost:${port}`];

const rpcError = (id: unknown, code: number, message: string, data?: unknown) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message, ...(data !== undefined && { data }) },
});

/**
 * The HTTP side: POST with a JSON body, from no browser page (curl, scripts) or from the demo's own page
 * (`allowedOrigins`). The JSON content type makes every cross-origin browser request preflight, which only that page
 * passes; another dev server on this machine is refused.
 */
export function testSignerHttpHandler(config: TestSignerConfig): (req: Request) => Promise<Response> {
  const log = config.log ?? (() => {});
  return async (req) => {
    if (config.allowedHosts && !config.allowedHosts.includes(new URL(req.url).host)) return new Response("Forbidden host", { status: 403 });
    const origin = req.headers.get("origin");
    if (origin !== null && !config.allowedOrigins.includes(origin)) return new Response("Forbidden origin", { status: 403 });
    const cors: Record<string, string> = origin
      ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST", Vary: "Origin" }
      : {};
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return new Response("POST JSON-RPC only", { status: 405, headers: { ...cors, Allow: "POST" } });
    if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) {
      return new Response("Send JSON (content-type: application/json)", { status: 415, headers: cors });
    }
    const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, "Content-Type": "application/json" } });
    let call: { id?: unknown; method?: unknown; params?: unknown };
    try {
      call = JSON.parse(await req.text());
    } catch {
      return reply(rpcError(null, -32700, "Parse error"));
    }
    if (typeof call !== "object" || call === null || Array.isArray(call) || typeof call.method !== "string") {
      return reply(rpcError(null, RPC_ERRORS.invalidRequest, "One JSON-RPC call per request"));
    }
    const params = call.params === undefined ? [] : call.params;
    if (!Array.isArray(params)) return reply(rpcError(call.id, RPC_ERRORS.invalidParams, "params must be an array"));
    try {
      const result = await handleTestSignerCall(config, call.method, params);
      log(`${call.method}: ok`);
      return reply({ jsonrpc: "2.0", id: call.id ?? null, result: result ?? null });
    } catch (error) {
      if (error instanceof RpcRefusal) {
        log(`${call.method}: refused (${error.message})`);
        return reply(rpcError(call.id, error.code, error.message));
      }
      log(`${call.method}: failed`);
      // A forwarded read's own JSON-RPC error (a revert and its data, say) goes back as the chain gave it; any other
      // failure (a send, say) as its one-line summary only, since viem's full message lists the request.
      const upstream = error as { code?: unknown; message?: unknown; shortMessage?: unknown; data?: unknown };
      const forwarded = FORWARDED_READS.includes(call.method) && typeof upstream?.code === "number" && typeof upstream?.message === "string";
      if (forwarded) return reply(rpcError(call.id, upstream.code as number, upstream.message as string, upstream.data));
      const summary = typeof upstream?.shortMessage === "string" ? upstream.shortMessage.split("\n")[0] : "Internal error";
      return reply(rpcError(call.id, RPC_ERRORS.internal, summary));
    }
  };
}
