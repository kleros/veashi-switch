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
 * What a crossing waits for, for the status card, when its threshold cannot be met without its CCTP v2 bridges;
 * undefined for any other crossing, or one whose bridges are not read yet. Circle signs a CCTP v2 message once the
 * sending chain's blocks are final (11 s from Arc, 19 minutes from Arbitrum Sepolia, measured once each on 1 Dec 2026),
 * and this testnet has no CCTP relayer, so someone then delivers it by hand. No total is given: none has been observed.
 */
export function cctpWait(facts: BridgeFacts | undefined, from: "arc" | "arbitrum"): string | undefined {
  if (!facts) return undefined;
  const others = facts.oracles.filter((o) => bridgeKind(o.provider) !== "cctp").length;
  if (others >= facts.threshold) return undefined;
  return from === "arc"
    ? "Circle signs it within a minute, then someone delivers it by hand"
    : "Circle signs it after about 20 minutes, then someone delivers it by hand";
}

const KIND_NAME: Record<Exclude<BridgeKind, "other">, string> = {
  axelar: "Axelar",
  layerzero: "LayerZero",
  ccip: "CCIP",
  cctp: "CCTP v2",
};

/**
 * The ForeignGateway's bridges for a dispute opened now: every oracle on it, enabled or not, and its default selection,
 * which the escrow's dispute takes (it calls the plain createDispute) and the dispute then keeps (getDisputeOracles).
 */
export interface GatewayBridges {
  /** By oracle ID, in the gateway's order; `provider` as BridgeFacts reads it. */
  oracles: { id: number; provider: string; enabled: boolean }[];
  /** getDefaultOracles(). */
  defaults: { ids: number[]; threshold: number };
}

/** What a gateway bridge does for a dispute opened now. */
export type GatewayBridgeUse = "default" | "standby" | "disabled";

/** In plain words: the page names neither the gateway nor its default selection. */
export const GATEWAY_BRIDGE_WORDS: Record<GatewayBridgeUse, string> = {
  default: "Used for new disputes",
  standby: "Ready, not used now",
  disabled: "Switched off",
};

/**
 * The first bridge of the default selection whose name did not come back, if any: every Veashi SDK reporter names its
 * bridge, so the read failed, and the page offers to read again rather than draw the strand as "Bridge #id". A bridge
 * outside the default carries no new dispute, so a missing name there is shown as "Bridge #id" (bridgeName) instead.
 */
export function unnamedDefault(g: GatewayBridges): number | undefined {
  return g.defaults.ids.find((id) => !g.oracles.find((o) => o.id === id)?.provider);
}

/** Each bridge on the gateway, in its order, with what it does for a dispute opened now. */
export function gatewayBridgeRows(g: GatewayBridges): { id: number; name: string; kind: BridgeKind; use: GatewayBridgeUse }[] {
  return g.oracles.map((o) => ({
    id: o.id,
    name: bridgeName(o.provider, o.id),
    kind: bridgeKind(o.provider),
    use: !o.enabled ? "disabled" : g.defaults.ids.includes(o.id) ? "default" : "standby",
  }));
}

/** The default selection as a dispute's bridges, before anything was sent: what cctpWait and the preview circuit read. */
export function defaultBridgeFacts(g: GatewayBridges): BridgeFacts {
  return {
    threshold: Math.max(1, g.defaults.threshold),
    oracles: g.defaults.ids.map((id) => ({ id, provider: g.oracles.find((o) => o.id === id)?.provider ?? "" })),
    out: {},
    back: {},
  };
}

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
