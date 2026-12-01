// The bridges that carry one dispute: what the links read (read.ts) finds about them, their names and where each one's
// message can be looked up. Pure.
import { isAddressEqual, type Address, type Hex } from "viem";
import { oracleDisplayName } from "../../data/chain";
import { arbTxUrl, arcTxUrl, axelarUrl, type TxRef } from "./model";

/** What the links read found about one dispute's bridges: its oracles and, on each leg, which one delivered. */
export interface BridgeFacts {
  /** Deliveries needed on each leg (the ForeignGateway's getDisputeOracles). */
  threshold: number;
  /**
   * The dispute's oracles in the gateway's order, each with what its reporter calls itself: `name()`, else `PROVIDER()`,
   * as the lightbulb pages read it (src/data/chain.ts); "" when neither could be read.
   */
  oracles: { id: number; provider: string }[];
  /** By oracle ID: its adapter stored the dispute's message on Arbitrum (HashStored). */
  out: Record<number, TxRef>;
  /** By oracle ID: its adapter stored the ruling's (or the failure's) message on Arc. */
  back: Record<number, TxRef>;
}

/**
 * By oracle ID, the first report of a message from that oracle's adapter: `adapters[i]` is the adapter of `oracleIds[i]`
 * (the gateway's order). Reports from any other address are not the dispute's bridges and count for none.
 */
export function storedBy(logs: { address: Address; ref?: TxRef }[], adapters: Address[], oracleIds: number[]): Record<number, TxRef> {
  const out: Record<number, TxRef> = {};
  oracleIds.forEach((id, i) => {
    const log = logs.find((l) => l.ref && adapters[i] !== undefined && isAddressEqual(l.address, adapters[i]));
    if (log?.ref) out[id] = log.ref;
  });
  return out;
}

export type BridgeKind = "axelar" | "layerzero" | "ccip" | "cctp" | "other";

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which bridge a reporter's name stands for. The SDK's LayerZero reporter calls itself "layer-zero". */
export function bridgeKind(provider: string): BridgeKind {
  const p = plain(provider);
  if (p === "axelar") return "axelar";
  if (p === "layerzero" || p === "lz") return "layerzero";
  if (p === "ccip") return "ccip";
  if (p.includes("cctp")) return "cctp";
  return "other";
}

/**
 * How long a crossing usually takes, for the status card. CCTP v2 waits until the sending chain's blocks are final (15
 * to 22 minutes each way on these testnets), so a dispute whose threshold cannot be met without its CCTP bridges takes
 * about 20 minutes; any other dispute, or one whose bridges are not read yet, a few minutes.
 */
export function usualCrossing(facts: BridgeFacts | undefined): string {
  if (!facts) return "a few minutes";
  const others = facts.oracles.filter((o) => bridgeKind(o.provider) !== "cctp").length;
  return others >= facts.threshold ? "a few minutes" : "about 20 minutes";
}

const KIND_NAME: Record<Exclude<BridgeKind, "other">, string> = {
  axelar: "Axelar",
  layerzero: "LayerZero",
  ccip: "CCIP",
  cctp: "CCTP v2",
};

/** A bridge's name on the page: the lightbulb's display name, or "Bridge #id" for a reporter that gave none. */
export function bridgeName(provider: string, id: number): string {
  const kind = bridgeKind(provider);
  if (kind !== "other") return KIND_NAME[kind];
  const shown = oracleDisplayName(provider.trim());
  return shown || `Bridge #${id}`;
}

/**
 * Where a bridge's message is followed, by the transaction that sent it on the chain it left: the bridge's own
 * explorer, or the chain's explorer for a bridge with no public one (CCTP v2) or one the page does not know.
 */
export function messageLink(kind: BridgeKind, srcTx: Hex, from: "arc" | "arbitrum"): { href: string; site: string } {
  switch (kind) {
    case "axelar":
      return { href: axelarUrl(srcTx), site: "Axelarscan" };
    case "layerzero":
      return { href: `https://testnet.layerzeroscan.com/tx/${srcTx}`, site: "LayerZero Scan" };
    case "ccip":
      return { href: `https://ccip.chain.link/tx/${srcTx}`, site: "the CCIP explorer" };
  }
  return from === "arc" ? { href: arcTxUrl(srcTx), site: "the Arc explorer" } : { href: arbTxUrl(srcTx), site: "Arbiscan" };
}
