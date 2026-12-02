// Errors in plain words for the x402 home: a network read that failed, a wallet that refused or is missing.
import { describeError } from "../../components/errors";

/** A failed read in plain words: a network that does not answer, or refuses, says so; anything else as describeError. */
export function readErrorText(e: unknown): string {
  const raw = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/HTTP request failed|HttpRequestError|fetch|timed? ?out|took too long|TimeoutError|429|rate limit|max block range|RpcRequestError/i.test(raw))
    return "The Arc test network did not answer. Check your connection and try again.";
  return describeError(e).text;
}

/** True when the error, or one it wraps, is the wallet's "the person said no" (EIP-1193 code 4001). */
export function isWalletRefusal(e: unknown): boolean {
  let c: unknown = e;
  for (let i = 0; c && i < 10; i++) {
    if ((c as { code?: unknown }).code === 4001) return true;
    c = (c as { cause?: unknown }).cause;
  }
  return false;
}

/** What the home says when the browser has no wallet to connect. */
export const NO_WALLET_TEXT = "No browser wallet found. Install one, such as MetaMask, to buy a test picture.";

export function walletErrorText(e: unknown): string {
  if (isWalletRefusal(e)) return "You closed the wallet request. Nothing changed.";
  const text = e instanceof Error ? e.message : String(e);
  if (/provider not found|connector not found|no injected|window\.ethereum/i.test(text))
    return NO_WALLET_TEXT;
  return describeError(e).text;
}
