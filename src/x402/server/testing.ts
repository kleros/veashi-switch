// Test fakes for the server: Arc as the facilitator sees it (one USDC payment authorized into our operator's escrow),
// and a buyer that pays through the SDK's fetch wrapper. No network: every chain call is answered here.
import type { FacilitatorEvmSigner } from "@x402/evm";
import { AUTH_CAPTURE_ESCROW_V1_1_ADDRESS } from "@x402/evm";
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  keccak256,
  parseAbi,
  parseAbiParameters,
  toBytes,
  getAbiItem,
  verifyTypedData,
  type Address,
  type Hex,
  type Log,
} from "viem";
import { X402 } from "../config";

export const FAKE_TX_HASH = `0x${"ab".repeat(32)}` as Hex;
const CONTRACT_CODE = "0x6080604052" as Hex;

const PAYMENT_INFO =
  "struct PaymentInfo { address operator; address payer; address receiver; address token; uint120 maxAmount; uint48 preApprovalExpiry; uint48 authorizationExpiry; uint48 refundExpiry; uint16 minFeeBps; uint16 maxFeeBps; address feeReceiver; uint256 salt; }";
const escrowAbi = parseAbi([
  PAYMENT_INFO,
  "function authorize(PaymentInfo paymentInfo, uint256 amount, address tokenCollector, bytes collectorData)",
  "event PaymentAuthorized(bytes32 indexed paymentInfoHash, PaymentInfo paymentInfo, uint256 amount, address tokenCollector)",
]);

interface PaymentInfo {
  operator: Address;
  payer: Address;
  receiver: Address;
  token: Address;
  maxAmount: bigint;
  preApprovalExpiry: number;
  authorizationExpiry: number;
  refundExpiry: number;
  minFeeBps: number;
  maxFeeBps: number;
  feeReceiver: Address;
  salt: bigint;
}

const PAYMENT_INFO_TYPEHASH = keccak256(
  toBytes(
    "PaymentInfo(address operator,address payer,address receiver,address token,uint120 maxAmount,uint48 preApprovalExpiry,uint48 authorizationExpiry,uint48 refundExpiry,uint16 minFeeBps,uint16 maxFeeBps,address feeReceiver,uint256 salt)",
  ),
);

/** AuthCaptureEscrow.getHash (the SDK's paymentInfo.ts): the escrow's key of a payment. */
export function escrowPaymentHash(chainId: number, info: PaymentInfo, escrow: Address): Hex {
  const structHash = keccak256(
    encodeAbiParameters(
      parseAbiParameters("bytes32, address, address, address, address, uint120, uint48, uint48, uint48, uint16, uint16, address, uint256"),
      [
        PAYMENT_INFO_TYPEHASH,
        info.operator,
        info.payer,
        info.receiver,
        info.token,
        BigInt(info.maxAmount),
        Number(info.preApprovalExpiry),
        Number(info.authorizationExpiry),
        Number(info.refundExpiry),
        Number(info.minFeeBps),
        Number(info.maxFeeBps),
        info.feeReceiver,
        BigInt(info.salt),
      ],
    ),
  );
  return keccak256(encodeAbiParameters(parseAbiParameters("uint256, address, bytes32"), [BigInt(chainId), escrow, structHash]));
}

/** The escrow's PaymentAuthorized log for an authorize call's arguments. */
function authorizedLog(args: readonly unknown[]): Log {
  const [paymentInfo, amount, tokenCollector] = args as [PaymentInfo, bigint, Address];
  const paymentInfoHash = escrowPaymentHash(X402.arcChainId, paymentInfo, AUTH_CAPTURE_ESCROW_V1_1_ADDRESS);
  return {
    address: AUTH_CAPTURE_ESCROW_V1_1_ADDRESS,
    topics: encodeEventTopics({ abi: escrowAbi, eventName: "PaymentAuthorized", args: { paymentInfoHash } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters(getAbiItem({ abi: escrowAbi, name: "PaymentAuthorized" }).inputs.slice(1), [paymentInfo, amount, tokenCollector]),
    blockHash: `0x${"11".repeat(32)}`,
    blockNumber: 1n,
    transactionHash: FAKE_TX_HASH,
    transactionIndex: 0,
    logIndex: 0,
    removed: false,
  };
}

export interface FakeArcOptions {
  /** The facilitator relayer's address. */
  facilitator: Address;
  /** Gas used by the mined `authorize`, and its price in native units (18 decimals). */
  gasUsed: bigint;
  effectiveGasPrice: bigint;
  /** How much the facilitator's USDC balance (6 decimals) falls when `authorize` is mined. */
  facilitatorDrop: bigint;
  /** Whether the mined receipt reports gasUsed and effectiveGasPrice (a signer that drops them gets no allowance). */
  receiptHasGas?: boolean;
}

/** Gas in Arc USDC units (6 decimals), rounded up, as the patched check computes it. */
export const gasInUsdcUnits = (gasUsed: bigint, price: bigint) => (gasUsed * price + 10n ** 12n - 1n) / 10n ** 12n;

/**
 * Arc for the facilitator: our operator's `authorize` moves the payment from the payer to the escrow's token store,
 * in the simulation and once mined; the mined transaction also costs the facilitator `facilitatorDrop` of USDC.
 */
export function fakeArcSigner(options: FakeArcOptions) {
  const { facilitator, gasUsed, effectiveGasPrice, facilitatorDrop, receiptHasGas = true } = options;
  const START = 1_000_000_000n;
  const balances = new Map<string, bigint>();
  const balanceOf = (account: string) => balances.get(account.toLowerCase()) ?? (account.toLowerCase() === X402.tokenStore.toLowerCase() ? 0n : START);
  let settled: { amount: bigint; args: readonly unknown[] } | undefined;
  const writes: { address: Address; functionName: string; args: readonly unknown[]; gas?: bigint }[] = [];
  const contracts = [X402.operator, X402.usdc, AUTH_CAPTURE_ESCROW_V1_1_ADDRESS, X402.tokenCollector].map((a) => a.toLowerCase());

  const paymentState = (amount: bigint | undefined) => ({
    hasCollectedPayment: amount !== undefined,
    capturableAmount: amount ?? 0n,
    refundableAmount: 0n,
  });

  const signer: FacilitatorEvmSigner = {
    getAddresses: () => [facilitator],
    getCode: async ({ address }) => (contracts.includes(address.toLowerCase()) ? CONTRACT_CODE : "0x"),
    verifyTypedData: async (args) => verifyTypedData(args as Parameters<typeof verifyTypedData>[0]),
    readContract: async ({ functionName, args }) => {
      if (functionName === "getTokenStore") return X402.tokenStore;
      if (functionName === "paymentState") return paymentState(settled?.amount);
      if (functionName === "balanceOf") return balanceOf(args![0] as string);
      throw new Error(`fake Arc: no ${functionName}`);
    },
    simulateCalls: async ({ calls }) => {
      const forwardedIndex = calls.findIndex((call) => call.data && !call.functionName);
      const forwarded = decodeFunctionData({ abi: escrowAbi, data: calls[forwardedIndex].data! });
      const [paymentInfo, amount] = forwarded.args as unknown as [PaymentInfo, bigint];
      // The simulation charges no gas: only the payment moves.
      const after = (account: string) => {
        const lower = account.toLowerCase();
        if (lower === paymentInfo.payer.toLowerCase()) return balanceOf(account) - amount;
        if (lower === X402.tokenStore.toLowerCase()) return balanceOf(account) + amount;
        return balanceOf(account);
      };
      return {
        results: calls.map((call, i) => {
          if (i === forwardedIndex) return { status: "success" as const, logs: [authorizedLog(forwarded.args)], gasUsed };
          const pre = i < forwardedIndex;
          if (call.functionName === "paymentState") return { status: "success" as const, result: paymentState(pre ? undefined : amount) };
          if (call.functionName === "balanceOf") {
            const account = call.args![0] as string;
            return { status: "success" as const, result: pre ? balanceOf(account) : after(account) };
          }
          return { status: "failure" as const };
        }),
      };
    },
    writeContract: async ({ address, functionName, args, gas }) => {
      writes.push({ address, functionName, args, gas });
      const [paymentInfo, amount] = args as [PaymentInfo, bigint];
      balances.set(paymentInfo.payer.toLowerCase(), balanceOf(paymentInfo.payer) - amount);
      balances.set(X402.tokenStore.toLowerCase(), balanceOf(X402.tokenStore) + amount);
      balances.set(facilitator.toLowerCase(), balanceOf(facilitator) - facilitatorDrop);
      settled = { amount, args };
      return FAKE_TX_HASH;
    },
    sendTransaction: async () => {
      throw new Error("fake Arc: no sendTransaction");
    },
    waitForTransactionReceipt: async () => ({
      status: "success",
      logs: settled ? [authorizedLog(settled.args)] : [],
      ...(receiptHasGas && { gasUsed, effectiveGasPrice }),
    }),
  };
  return { signer, writes };
}

/** A buyer's in-memory payment store, as the buy page keeps one in IndexedDB. */
export function memoryStore() {
  const agreements = new Map<Hex, Uint8Array>();
  const receipts = new Map<Hex, unknown>();
  return {
    agreements,
    receipts,
    saveAgreement: (hash: Hex, agreement: Uint8Array) => void agreements.set(hash, agreement),
    saveReceipt: (hash: Hex, receipt: unknown) => void receipts.set(hash, structuredClone(receipt)),
  };
}

