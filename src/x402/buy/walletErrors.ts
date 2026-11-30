// Wallet errors arrive wrapped (viem's TransactionExecutionError, the SDK's own Error around it): the wallet's code
// sits somewhere down the `.cause` chain, or in `data.originalError`. 4001 = the visitor refused, 4902 = unknown chain.
import { isRejection } from "../../components/errors";

type Node = { code?: unknown; name?: unknown; message?: unknown; cause?: unknown; data?: { originalError?: unknown } };

/** Every error in the chain, outermost first, each once. */
function chain(e: unknown): Node[] {
  const out: Node[] = [];
  const seen = new Set<unknown>();
  const queue: unknown[] = [e];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const n = current as Node;
    out.push(n);
    queue.push(n.cause, n.data?.originalError);
  }
  return out;
}

/** The first numeric wallet or JSON-RPC code down the chain. */
export function walletErrorCode(e: unknown): number | undefined {
  for (const n of chain(e)) if (typeof n.code === "number") return n.code;
  return undefined;
}

/** The visitor refused in the wallet: code 4001, viem's UserRejectedRequestError, or a wallet's own words. */
export function isWalletRefusal(e: unknown): boolean {
  return chain(e).some(
    (n) =>
      n.code === 4001 ||
      n.name === "UserRejectedRequestError" ||
      (typeof n.message === "string" && isRejection(n.message)),
  );
}

/** The wallet does not know the chain asked for (it can add it). */
export const isUnknownChain = (e: unknown) => chain(e).some((n) => n.code === 4902);

/** The innermost message: the wallet's or the node's own words, without viem's wrapping. */
export function rootMessage(e: unknown): string {
  const nodes = chain(e).filter((n) => typeof n.message === "string" && n.message !== "");
  const last = nodes.at(-1);
  return last ? String(last.message) : e instanceof Error ? e.message : String(e);
}

/** The first line of an error's message, short enough for a sentence. */
export const firstLine = (e: unknown) => {
  const raw = e instanceof Error ? e.message : String(e);
  const line = raw.split("\n")[0].trim();
  return line.length > 240 ? `${line.slice(0, 240)}…` : line;
};
