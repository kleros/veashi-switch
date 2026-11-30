// The wallet behind x402: the SDK signs the ERC-3009 authorization through x402's `ClientEvmSigner` (an address and
// `signTypedData`). This adapts the connected wagmi/viem wallet client to it, with hooks around the wallet prompt so
// the page can say "confirm in your wallet" while it is open.
import type { ClientEvmSigner } from "@x402/evm";
import type { Account, Chain, Transport, WalletClient } from "viem";

export type ArcWalletClient = WalletClient<Transport, Chain, Account>;

export interface PromptHooks {
  /** Just before the wallet opens. */
  beforePrompt?(): void;
  /** After the wallet answered with a signature. */
  afterPrompt?(): void;
}

export function x402Signer(wallet: ArcWalletClient, hooks: PromptHooks = {}): ClientEvmSigner {
  const account = wallet.account;
  return {
    address: account.address,
    async signTypedData(m) {
      hooks.beforePrompt?.();
      const signature = await wallet.signTypedData({
        account,
        domain: m.domain,
        types: m.types,
        primaryType: m.primaryType,
        message: m.message,
      } as Parameters<ArcWalletClient["signTypedData"]>[0]);
      hooks.afterPrompt?.();
      return signature;
    },
  };
}
