// The buyer's two moves while the dispute window is open, through the SDK's gateway client: release the payment to
// the merchant (`payerAccept`), or dispute it (`dispute`: pin the agreement with the received file, pay the arbitration
// cost in native USDC, open the case). Both report phases, so the page always says what the wallet is about to do.
import { isAddressEqual, parseAbi, parseEventLogs, type Hex, type TransactionReceipt } from "viem";
import { klerosX402GatewayClient, type FolderPinner, type GatewayDisputeArgs } from "kleros-x402-sdk";
import { arcClient, homeClient, x402Deployments } from "../clients";
import { X402 } from "../config";
import type { ArcWalletClient } from "./signer";
import { ShopError } from "./shop";
import type { PaymentRecord } from "./store";

/** The part of the SDK's gateway client these moves use: a test passes a fake. */
export interface BuyerClient {
  payerAccept(paymentHash: Hex): Promise<Hex>;
  dispute(args: GatewayDisputeArgs): Promise<{
    hash: Hex;
    disputeID: bigint;
    disputedAmount: bigint;
    agreementURI: string;
    arbitrationCost: bigint;
  }>;
}

export function buyerClient(walletClient: ArcWalletClient): BuyerClient {
  return klerosX402GatewayClient({
    publicClient: arcClient,
    homePublicClient: homeClient,
    walletClient,
    deployments: x402Deployments,
    logPaging: { maxRange: 9_999n },
  });
}

/** Phases of a dispute, in order: the pin signature, the pin, the read-back as jurors will, the wallet, the block. */
export type DisputePhase = "sign" | "pin" | "check" | "confirm" | "mining";
export type ReleasePhase = "confirm" | "mining";

/**
 * The wallet client with a hook around its one transaction: the SDK sends `writeContract` itself, so this is where the
 * page learns the wallet is open and, after, the hash to link while the block is awaited.
 */
export function withSendHooks(wallet: ArcWalletClient, before: () => void, after: (hash: Hex) => void): ArcWalletClient {
  return {
    ...wallet,
    writeContract: (async (args: Parameters<ArcWalletClient["writeContract"]>[0]) => {
      before();
      const hash = await wallet.writeContract(args);
      after(hash);
      return hash;
    }) as ArcWalletClient["writeContract"],
  };
}

/** The SDK's dispute arguments for a payment this browser bought: its agreement bytes and the file it received. */
export function disputeArgs(record: PaymentRecord, disputedAmount: bigint, pinFolder: FolderPinner): GatewayDisputeArgs {
  if (!record.agreement || !record.delivered)
    throw new ShopError("This browser does not hold the files of this payment, so it cannot open the dispute.");
  return {
    paymentHash: record.paymentHash,
    disputedAmount,
    pinFolder,
    agreement: record.agreement,
    delivered: { name: record.delivered.name, file: record.delivered.file },
  } as GatewayDisputeArgs;
}

export interface Mined {
  waitForTransactionReceipt(args: { hash: Hex }): Promise<Pick<TransactionReceipt, "status" | "logs" | "transactionHash">>;
}

const payerAcceptedAbi = parseAbi(["event PayerAccepted(bytes32 indexed _paymentHash, uint120 _amount)"]);

/**
 * payerAccept: the escrow pays the merchant now. Resolves with the mined transaction once the operator logged the release
 * of this payment. A reverted transaction throws, and so does one that released nothing: viem's wait follows a
 * replaced transaction, and a wallet's "speed up" or "cancel" can mine another one in its place.
 */
export async function releasePayment(
  client: BuyerClient,
  paymentHash: Hex,
  onPhase: (phase: ReleasePhase, hash?: Hex) => void,
  chain: Mined = arcClient,
): Promise<Hex> {
  onPhase("confirm");
  const hash = await client.payerAccept(paymentHash);
  onPhase("mining", hash);
  const receipt = await chain.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success")
    throw new ShopError(`The release transaction failed on Arc.\nTransaction ${hash} reverted.`);
  const released = parseEventLogs({ abi: payerAcceptedAbi, logs: receipt.logs, eventName: "PayerAccepted", strict: true }).some(
    (log) => isAddressEqual(log.address, X402.operator) && log.args._paymentHash.toLowerCase() === paymentHash.toLowerCase(),
  );
  if (!released)
    throw new ShopError(
      "The transaction mined on Arc did not release this payment: the wallet may have replaced or cancelled it.\n" +
        `Transaction ${receipt.transactionHash ?? hash}.`,
    );
  return receipt.transactionHash ?? hash;
}
