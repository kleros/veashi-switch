// The buyer's two moves while the dispute window is open, through the SDK's gateway client: release the payment to
// the shop (`payerAccept`), or dispute it (`dispute`: pin the agreement with the received file, pay the arbitration
// cost in native USDC, open the case). Both report phases, so the page always says what the wallet is about to do.
import type { Hex, TransactionReceipt } from "viem";
import { klerosX402GatewayClient, type FolderPinner, type GatewayDisputeArgs } from "kleros-x402-sdk";
import { arcClient, homeClient, x402Deployments } from "../clients";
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
  waitForTransactionReceipt(args: { hash: Hex }): Promise<Pick<TransactionReceipt, "status">>;
}

/** payerAccept: the escrow pays the shop now. Resolves once mined; a reverted transaction throws. */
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
  return hash;
}
