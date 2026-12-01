// One FollowRead for every state the SDK reader can return, for the model tests and the development preview
// (`/x402/payment/preview-<state>` on `yarn dev` only; never in a build). Shaped after the live dispute of 1 Dec 2026
// (payment 0x085a…9c2e, dispute 2, court case 221), with the later steps filled in as the reader would give them.
import type { Hex } from "viem";
import type { KlerosX402DisputeProgress, KlerosX402GatewayPayment, KlerosX402PaymentStatus } from "kleros-x402-sdk";
import type { CourtRead, DisputeTxs, FollowRead, PaymentTxs, TxRef } from "./model";

const tx = (n: number, block: bigint): TxRef => ({ hash: `0x${n.toString(16).padStart(64, "0")}` as Hex, block });

export const NOW = 1_796_069_275n;
const WINDOW_END = 1_796_069_875; // ten minutes after NOW
const DISPUTE_HASH = "0x84635ddfaa169b8c7f10dd2e666c02eabb59578f837e5ad1ed842692fa7bb8c2" as Hex;

export const PAYER = "0x4b077478F25649783598390c6e8F1989AF4ef36c" as const;
export const MERCHANT = "0x03331aA9E23BD3e8E703c0D872E011f5BFB0F86F" as const;

function payment(over: Partial<KlerosX402GatewayPayment> = {}): KlerosX402GatewayPayment {
  return {
    status: "Authorized",
    disputeWindowEnd: WINDOW_END,
    authorizedAmount: 10_000n,
    disputedAmount: 0n,
    lockedRefundAmount: 0n,
    disputeID: 0n,
    ruling: 0n,
    agreementURI: "",
    capturedAmount: 0n,
    paymentInfo: {
      operator: "0x9b724cb029F098a62f64F0163c35D708F0fb2aC4",
      payer: PAYER,
      receiver: MERCHANT,
      token: "0x3600000000000000000000000000000000000000",
      maxAmount: 10_000n,
      preApprovalExpiry: 1_796_067_731,
      authorizationExpiry: 281_474_976_710_655,
      refundExpiry: 281_474_976_710_655,
      minFeeBps: 0,
      maxFeeBps: 0,
      feeReceiver: "0x0000000000000000000000000000000000000000",
      salt: 47_856_155_758_300_190_650_258_385_958_410_370_374_607_347_227_080_084_875_024_660_861_376_419_208_154n,
    },
    ...over,
  };
}

const disputed = (over: Partial<KlerosX402GatewayPayment> = {}) =>
  payment({
    status: "Disputed",
    disputedAmount: 10_000n,
    disputeID: 2n,
    agreementURI: "/ipfs/bafybeigpnxz6iszrqsbppzovesqagbgzukjafta3m5zkh6djeeowvvzs64",
    disputeWindowEnd: 1_796_068_036,
    ...over,
  });

const progress = (step: KlerosX402DisputeProgress["step"], over: Partial<KlerosX402DisputeProgress> = {}): KlerosX402DisputeProgress => ({
  disputeID: 2n,
  disputeHash: DISPUTE_HASH,
  step,
  ...over,
});
const courtCase = { caseNumber: 221n, courtUrl: "https://v2-testnet.kleros.builders/#/cases/221/overview" };

/** The transactions of dispute 2 up to a point, in the order they happen. */
// (The bridges each carried a leg are drawn from dev/circuitFixtures.ts, so they are left out here.)
const ALL: Required<Omit<DisputeTxs, "disputeID" | "creationFailed" | "refundClaimed" | "deferred" | "openedAt" | "sentBackAt" | "bridges">> = {
  opened: tx(2, 74_936_698n),
  fee: 2_545_000_000_000_000_000n,
  carried: tx(3, 333_977_564n),
  delivered: tx(4, 333_979_938n),
  caseOpened: tx(5, 333_980_038n),
  rulingSent: tx(6, 334_100_000n),
  carriedBack: tx(7, 74_990_000n),
  arrived: tx(8, 74_991_000n),
  applied: tx(9, 74_991_100n),
};
const ORDER = ["opened", "fee", "carried", "delivered", "caseOpened", "rulingSent", "carriedBack", "arrived", "applied"] as const;

function disputeTxs(upTo: (typeof ORDER)[number], extra: Partial<DisputeTxs> = {}): DisputeTxs {
  const out: DisputeTxs = { disputeID: 2n };
  for (const k of ORDER.slice(0, ORDER.indexOf(upTo) + 1)) Object.assign(out, { [k]: ALL[k] });
  return { ...out, ...extra };
}

/** The failure path's transactions: delivered, then the failure sent back, carried, arrived, applied. */
function failureTxs(upTo: "creationFailed" | "carriedBack" | "arrived" | "applied", extra: Partial<DisputeTxs> = {}): DisputeTxs {
  const steps = ["creationFailed", "carriedBack", "arrived", "applied"] as const;
  const out: DisputeTxs = disputeTxs("delivered");
  const values = { creationFailed: tx(10, 334_000_000n), carriedBack: tx(11, 74_980_000n), arrived: tx(12, 74_981_000n), applied: tx(13, 74_981_100n) };
  for (const k of steps.slice(0, steps.indexOf(upTo) + 1)) Object.assign(out, { [k]: values[k] });
  return { ...out, ...extra };
}

const AUTHORIZED = tx(1, 74_936_676n);

function read(status: Omit<KlerosX402PaymentStatus, "now" | "failedDisputes"> & Partial<KlerosX402PaymentStatus>, txs: Partial<PaymentTxs> = {}): FollowRead {
  return {
    status: { now: NOW, failedDisputes: [], ...status },
    txs: { refunds: [], disputes: [], authorized: AUTHORIZED, ...txs },
    readAt: 0,
  };
}

const one = (d: DisputeTxs): Partial<PaymentTxs> => ({ disputes: [d] });

/** Case 221 open on Kleros Court, in one of its periods (the court's read beside the status). */
const inCourt = (court: CourtRead): FollowRead => ({
  ...read({ stage: "in-court", payment: disputed(), dispute: progress("case-open", courtCase) }, one(disputeTxs("caseOpened"))),
  court,
});

export const FIXTURES = {
  "not-found": read({ stage: "not-found" }, { authorized: undefined }),
  "window-open": read({ stage: "window-open", payment: payment() }),
  "window-closed": read({ stage: "window-closed", payment: payment({ disputeWindowEnd: 1_796_066_666 }) }),
  released: read(
    { stage: "settled", outcome: "released-early", payment: payment({ status: "Captured", capturedAmount: 10_000n }) },
    { released: tx(20, 74_934_358n) },
  ),
  captured: read(
    { stage: "settled", outcome: "captured", payment: payment({ status: "Captured", capturedAmount: 10_000n }) },
    { captured: tx(21, 74_950_000n) },
  ),
  "merchant-refunded": read(
    { stage: "settled", outcome: "refunded", payment: payment({ status: "Voided", lockedRefundAmount: 10_000n }) },
    { refunds: [tx(22, 74_940_000n)] },
  ),
  sent: read({ stage: "in-court", payment: disputed(), dispute: progress("sent") }, one(disputeTxs("fee", { openedAt: Number(NOW) - 240 }))),
  "sent-carried": read({ stage: "in-court", payment: disputed(), dispute: progress("sent") }, one(disputeTxs("carried"))),
  delivered: read({ stage: "in-court", payment: disputed(), dispute: progress("delivered") }, one(disputeTxs("delivered"))),
  "case-open": read({ stage: "in-court", payment: disputed(), dispute: progress("case-open", courtCase) }, one(disputeTxs("caseOpened"))),
  "case-evidence": inCourt({ period: 0, periodEnd: Number(NOW) + 600 }),
  "case-voting": inCourt({ period: 2, periodEnd: Number(NOW) + 1_200 }),
  "case-appeal": inCourt({ period: 3, periodEnd: Number(NOW) + 1_800, ruling: 1n, tied: false }),
  "case-execution": inCourt({ period: 4, ruling: 1n, tied: false }),
  ruled: read(
    { stage: "in-court", payment: disputed(), dispute: progress("ruled", { ...courtCase, ruling: 1n }) },
    one(disputeTxs("rulingSent", { sentBackAt: Number(NOW) - 28 * 60 })),
  ),
  "ruled-carried": read(
    { stage: "in-court", payment: disputed(), dispute: progress("ruled", { ...courtCase, ruling: 1n }) },
    one(disputeTxs("carriedBack")),
  ),
  "ruling-received": read(
    { stage: "in-court", payment: disputed({ status: "Disputed" }), dispute: progress("ruling-received", { ...courtCase, ruling: 2n }) },
    one(disputeTxs("arrived")),
  ),
  "settlement-deferred": read(
    {
      stage: "in-court",
      payment: disputed({ status: "Resolved", ruling: 1n }),
      dispute: progress("settlement-deferred", { ...courtCase, ruling: 1n }),
    },
    one(disputeTxs("arrived", { deferred: tx(14, 74_991_000n) })),
  ),
  "ruled-for-buyer": read(
    {
      stage: "settled",
      outcome: "ruled",
      payment: disputed({ status: "Voided", ruling: 1n }),
      dispute: progress("executed", { ...courtCase, ruling: 1n }),
    },
    one(disputeTxs("applied")),
  ),
  "ruled-for-merchant": read(
    {
      stage: "settled",
      outcome: "ruled",
      payment: disputed({ status: "Captured", ruling: 2n, capturedAmount: 10_000n }),
      dispute: progress("executed", { ...courtCase, ruling: 2n }),
    },
    one(disputeTxs("applied")),
  ),
  "ruled-refused": read(
    {
      stage: "settled",
      outcome: "ruled",
      payment: disputed({ status: "Captured", ruling: 0n, capturedAmount: 10_000n }),
      dispute: progress("executed", { ...courtCase, ruling: 0n }),
    },
    one(disputeTxs("applied")),
  ),
  "creation-failed": read(
    { stage: "case-not-opened", payment: disputed(), dispute: progress("creation-failed") },
    one(failureTxs("creationFailed")),
  ),
  "creation-failed-carried": read(
    { stage: "case-not-opened", payment: disputed(), dispute: progress("creation-failed") },
    one(failureTxs("carriedBack")),
  ),
  "failure-received": read(
    { stage: "case-not-opened", payment: disputed(), dispute: progress("failure-received") },
    one(failureTxs("arrived")),
  ),
  reopened: read(
    {
      stage: "case-not-opened",
      payment: payment({ disputeID: 2n, agreementURI: "/ipfs/bafybeigpnxz6iszrqsbppzovesqagbgzukjafta3m5zkh6djeeowvvzs64" }),
      dispute: progress("reopened"),
      failedDisputes: [{ disputeID: 2n, refund: "claimable" }],
    },
    one(failureTxs("applied")),
  ),
  "reopened-closed": read(
    {
      stage: "window-closed",
      payment: payment({ disputeID: 2n, disputeWindowEnd: 1_796_066_666 }),
      dispute: progress("reopened"),
      failedDisputes: [{ disputeID: 2n, refund: "claimed" }],
    },
    one(failureTxs("applied", { refundClaimed: tx(15, 74_982_000n) })),
  ),
} satisfies Record<string, FollowRead>;

export type FixtureName = keyof typeof FIXTURES;
