// What buying and disputing cost, read live: the operator's dispute window and arbitrator extra data, and the
// ForeignGateway's arbitration cost for it (paid in native USDC with the dispute, 18 decimals), plus the visitor's
// balance. Nothing here is a sample: every number on the buy page comes from these reads or the merchant's offer.
import { decodeAbiParameters, parseAbi, type Address } from "viem";
import { arcClient } from "../clients";
import { X402 } from "../config";

const operatorAbi = parseAbi([
  "function disputeWindow() view returns (uint256)",
  "function arbitratorExtraData() view returns (bytes)",
]);
const gatewayAbi = parseAbi(["function arbitrationCost(bytes _extraData) view returns (uint256 cost)"]);

export interface DisputeTerms {
  /** Seconds the buyer has to check the file and dispute, for payments made now. */
  disputeWindow: bigint;
  /** Native USDC (18 decimals) paid with the dispute; not returned, even to a winner. */
  arbitrationCost: bigint;
  /** From the extra data: the Court's court id and its minimum jurors; null when the data does not decode. */
  court: bigint | null;
  jurors: bigint | null;
}

type Reader = Pick<typeof arcClient, "readContract">;

/** The court and juror count in Kleros extra data: the first two 32-byte words. */
export function decodeExtraData(extraData: `0x${string}`): { court: bigint | null; jurors: bigint | null } {
  try {
    const [court, jurors] = decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], extraData);
    return { court, jurors };
  } catch {
    return { court: null, jurors: null };
  }
}

export async function readDisputeTerms(client: Reader = arcClient): Promise<DisputeTerms> {
  const [disputeWindow, extraData] = await Promise.all([
    client.readContract({ address: X402.operator, abi: operatorAbi, functionName: "disputeWindow" }),
    client.readContract({ address: X402.operator, abi: operatorAbi, functionName: "arbitratorExtraData" }),
  ]);
  const arbitrationCost = await client.readContract({
    address: X402.foreignGateway,
    abi: gatewayAbi,
    functionName: "arbitrationCost",
    args: [extraData],
  });
  return { disputeWindow, arbitrationCost, ...decodeExtraData(extraData) };
}

/** The visitor's USDC on Arc, as the chain counts it natively (18 decimals): what pays gas and the dispute fee. */
export const readBalance = (address: Address, client: Pick<typeof arcClient, "getBalance"> = arcClient) =>
  client.getBalance({ address });

/** USDC base units (6 decimals, the ERC-20 view) in native units (18 decimals). */
export const unitsToWei = (units: bigint) => units * 10n ** BigInt(18 - X402.usdcDecimals);

/**
 * An allowance for the dispute transaction's own gas, paid in USDC on Arc. The dispute of 1 Dec 2026 used 618,716 gas
 * at 25 gwei, 0.0155 USDC; this leaves room for a dearer block.
 */
export const DISPUTE_GAS_ALLOWANCE = 3n * 10n ** 16n; // 0.03 USDC

export type Funds = "unknown" | "empty" | "picture-only" | "enough";

/** Before buying: whether a balance pays one picture, and a dispute on top, compared in wei, the unit the chain pays in. */
export function fundsFor(balanceWei: bigint | null, priceUnits: bigint, arbitrationCost: bigint | null): Funds {
  if (balanceWei === null) return "unknown";
  const price = unitsToWei(priceUnits);
  if (balanceWei < price) return "empty";
  if (arbitrationCost === null) return "picture-only";
  return balanceWei >= price + arbitrationCost + DISPUTE_GAS_ALLOWANCE ? "enough" : "picture-only";
}

/** How much more a wallet needs for one picture and a dispute, in wei; 0 when it has enough. */
export function shortfallFor(balanceWei: bigint, priceUnits: bigint, arbitrationCost: bigint): bigint {
  const need = unitsToWei(priceUnits) + arbitrationCost + DISPUTE_GAS_ALLOWANCE - balanceWei;
  return need > 0n ? need : 0n;
}

/**
 * After buying (the price already left the wallet): whether the balance pays the court fee and the dispute's gas.
 * Unknown while the balance or the fee is unread, which never blocks the dispute: the wallet checks again on sending.
 */
export function disputeFundsFor(balanceWei: bigint | null, arbitrationCost: bigint | null): Funds {
  if (balanceWei === null || arbitrationCost === null) return "unknown";
  return balanceWei >= arbitrationCost + DISPUTE_GAS_ALLOWANCE ? "enough" : "picture-only";
}
