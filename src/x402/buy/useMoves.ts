// The buyer's moves on one payment, as a small state machine the Check panel shows: idle, then each phase of a
// release or a dispute, then done (kept on screen while the page re-reads the chain) or failed (with what happened to
// the money in a sentence, and a way back).
import { useCallback, useRef, useState } from "react";
import type { Hex } from "viem";
import { buyerClient, disputeArgs, releasePayment, withSendHooks, type DisputePhase, type ReleasePhase } from "./actions";
import { shopFolderPinner } from "./pin";
import { SHOP_PATHS, shopUrl } from "./shop";
import type { PaymentRecord } from "./store";
import type { ArcWallet } from "./useArcWallet";
import type { LocalMove } from "./model";
import { firstLine, isWalletRefusal } from "./walletErrors";

export type MoveState =
  | { kind: "idle" }
  | { kind: "release"; phase: ReleasePhase; hash?: Hex; done?: boolean; error?: string }
  | {
      kind: "dispute";
      phase: DisputePhase;
      hash?: Hex;
      disputeID?: bigint;
      agreementURI?: string;
      done?: boolean;
      error?: string;
    };

/** What a failed move did, in a sentence: nothing sent, or a transaction that may have run. */
export function moveFailure(e: unknown, kind: "release" | "dispute", phase: ReleasePhase | DisputePhase, hash?: Hex): string {
  if (isWalletRefusal(e)) {
    if (kind === "dispute" && phase === "sign")
      return "You declined the signature in your wallet. Nothing was pinned and nothing was paid.";
    return "You declined it in your wallet. Nothing was sent.";
  }
  if (hash) {
    const what = kind === "release" ? "The release" : "The dispute";
    return `${what} transaction did not go through on Arc: ${firstLine(e)} Check it on the explorer before you try again.`;
  }
  if (kind === "dispute" && (phase === "pin" || phase === "check" || phase === "sign")) return `${firstLine(e)}`;
  return `Nothing was sent: ${firstLine(e)}`;
}

export function useMoves(paymentHash: Hex, wallet: ArcWallet, onMoved: (move: LocalMove) => void) {
  const [state, setState] = useState<MoveState>({ kind: "idle" });
  const running = useRef(false);

  const release = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    let phase: ReleasePhase = "confirm";
    let hash: Hex | undefined;
    setState({ kind: "release", phase });
    try {
      const client = buyerClient(await wallet.client());
      const done = await releasePayment(client, paymentHash, (p, h) => {
        phase = p;
        hash = h ?? hash;
        setState({ kind: "release", phase: p, hash });
      });
      setState({ kind: "release", phase: "mining", hash: done, done: true });
      onMoved({ kind: "released", hash: done });
    } catch (e) {
      setState({ kind: "release", phase, hash, error: moveFailure(e, "release", phase, hash) });
    } finally {
      running.current = false;
    }
  }, [paymentHash, wallet, onMoved]);

  const dispute = useCallback(
    async (record: PaymentRecord, disputedAmount: bigint) => {
      if (running.current) return;
      running.current = true;
      let phase: DisputePhase = "sign";
      let hash: Hex | undefined;
      const go = (p: DisputePhase) => {
        phase = p;
        setState({ kind: "dispute", phase: p, hash });
      };
      go("sign");
      try {
        const wc = await wallet.client();
        const pinFolder = shopFolderPinner({
          paymentHash,
          signMessage: (message) => wc.signMessage({ account: wc.account, message }),
          url: shopUrl(SHOP_PATHS.pin),
          onPhase: go,
        });
        const hooked = withSendHooks(
          wc,
          () => go("confirm"),
          (h) => {
            hash = h;
            go("mining");
          },
        );
        const opened = await buyerClient(hooked).dispute(disputeArgs(record, disputedAmount, pinFolder));
        const { disputeID, agreementURI } = opened;
        setState({ kind: "dispute", phase: "mining", hash: opened.hash, disputeID, agreementURI, done: true });
        onMoved({ kind: "disputed", hash: opened.hash, disputeID: opened.disputeID, fee: opened.arbitrationCost });
      } catch (e) {
        setState({ kind: "dispute", phase, hash, error: moveFailure(e, "dispute", phase, hash) });
      } finally {
        running.current = false;
      }
    },
    [paymentHash, wallet, onMoved],
  );

  const reset = useCallback(() => setState({ kind: "idle" }), []);
  return { state, release, dispute, reset };
}
