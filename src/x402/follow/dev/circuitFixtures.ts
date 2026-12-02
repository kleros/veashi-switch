// The case circuit with one to four bridges, before a route with more than Axelar exists: the payment page's fixtures
// (../fixtures.ts) with the bridges the links read would attach. For the model tests and the development preview
// (CircuitPreview.tsx); never in a build.
import type { Hex } from "viem";
import type { BridgeFacts, GatewayBridges } from "../bridges";
import { FIXTURES } from "../fixtures";
import type { DisputeTxs, FollowRead, TxRef } from "../model";

const tx = (n: number): TxRef => ({ hash: `0x${n.toString(16).padStart(64, "0")}` as Hex, block: BigInt(n) });

/** Oracle IDs as a multi-bridge route would number them; 4 is a reporter that gave no name. */
const AXELAR = { id: 0, provider: "axelar" };
const LAYERZERO = { id: 1, provider: "layer-zero" };
const CCTP = { id: 2, provider: "cctp" };
const CCIP = { id: 3, provider: "ccip" };
const NAMELESS = { id: 4, provider: "" };

const stored = (ids: number[], base: number): Record<number, TxRef> => Object.fromEntries(ids.map((id, i) => [id, tx(base + i)]));

function withBridges(read: FollowRead, bridges: BridgeFacts): FollowRead {
  return {
    ...read,
    txs: { ...read.txs, disputes: read.txs.disputes.map((d): DisputeTxs => ({ ...d, bridges })) },
  };
}

export const CIRCUIT_FIXTURES = {
  /** Today's route: one bridge, the case on its way. */
  "one-waiting": {
    title: "1 bridge · on its way",
    read: withBridges(FIXTURES.sent, { threshold: 1, oracles: [AXELAR], out: {}, back: {} }),
  },
  /** Two bridges, one must agree: LayerZero delivered, Axelar still on its way. */
  "two-one-met": {
    title: "2 bridges · 1 of 2 met",
    read: withBridges(FIXTURES["sent-carried"], { threshold: 1, oracles: [AXELAR, LAYERZERO], out: stored([1], 300), back: {} }),
  },
  /** Three bridges, two must agree: the ruling's way back with Axelar stuck and the other two delivered. */
  "three-two-met": {
    title: "3 bridges · 2 of 3 met, Axelar stuck",
    read: withBridges(FIXTURES["ruled-carried"], {
      threshold: 2,
      oracles: [AXELAR, LAYERZERO, CCTP],
      out: stored([0, 1, 2], 310),
      back: stored([1, 2], 320),
    }),
  },
  /** Refunded to the buyer after the ruling, over two bridges. */
  refunded: {
    title: "Refunded · 2 bridges",
    read: withBridges(FIXTURES["ruled-for-buyer"], {
      threshold: 2,
      oracles: [AXELAR, LAYERZERO],
      out: stored([0, 1], 330),
      back: stored([0, 1], 340),
    }),
  },
  /** Paid to the merchant after the ruling, over four bridges; CCIP's ruling never arrived and was not needed. */
  "merchant-paid": {
    title: "Paid to the merchant · 4 bridges",
    read: withBridges(FIXTURES["ruled-for-merchant"], {
      threshold: 3,
      oracles: [AXELAR, LAYERZERO, CCTP, CCIP],
      out: stored([0, 1, 2, 3], 350),
      back: stored([0, 1, 2], 360),
    }),
  },
  /** The Arc route since 2 Dec 2026: CCTP v2 alone (oracle 1 on that gateway), the case before the jurors. */
  "cctp-in-court": {
    title: "1 bridge · CCTP v2, case open",
    read: withBridges(FIXTURES["case-voting"], { threshold: 1, oracles: [{ id: 1, provider: "cctp" }], out: stored([1], 390), back: {} }),
  },
  /** The court could not open the case; a reporter without a name shows as "Bridge #4". */
  "not-opened": {
    title: "Case not opened · a nameless bridge",
    read: withBridges(FIXTURES.reopened, { threshold: 1, oracles: [AXELAR, NAMELESS], out: stored([0], 370), back: stored([4], 380) }),
  },
} satisfies Record<string, { title: string; read: FollowRead }>;

export type CircuitFixtureName = keyof typeof CIRCUIT_FIXTURES;

/**
 * The ForeignGateway's bridges, as the buy page's preview reads them before any dispute. "arc-today" is the Arc
 * gateway as read on 2 Dec 2026 (its own numbering): Axelar enabled but not in the default, CCTP v2 the default,
 * LayerZero disabled.
 */
export const GATEWAY_FIXTURES = {
  "arc-today": {
    title: "Preview · CCTP v2 is the default, 1 of 1",
    gateway: {
      oracles: [
        { id: 0, provider: "axelar", enabled: true },
        { id: 1, provider: "cctp", enabled: true },
        { id: 2, provider: "layer-zero", enabled: false },
      ],
      defaults: { ids: [1], threshold: 1 },
    },
  },
  "two-of-three": {
    title: "Preview · 2 of 3 must agree",
    gateway: {
      oracles: [
        { ...AXELAR, enabled: true },
        { ...LAYERZERO, enabled: true },
        { ...CCTP, enabled: true },
        { ...CCIP, enabled: false },
      ],
      defaults: { ids: [0, 1, 2], threshold: 2 },
    },
  },
} satisfies Record<string, { title: string; gateway: GatewayBridges }>;

export type GatewayFixtureName = keyof typeof GATEWAY_FIXTURES;
