/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "testnet" builds the static site against config/testnet.json; anything else loads /devnet.json. */
  readonly VITE_VEASHI_NETWORK?: string;
  /** Optional https RPC overrides for a testnet build. */
  readonly VITE_VEASHI_FOREIGN_RPC?: string;
  readonly VITE_VEASHI_HOME_RPC?: string;
  /** Per chain: Base Sepolia, Arbitrum Sepolia, Arc testnet (the chains of config/testnet.json). */
  readonly VITE_VEASHI_RPC_84532?: string;
  readonly VITE_VEASHI_RPC_421614?: string;
  readonly VITE_VEASHI_RPC_5042002?: string;
  /** Dev only: the x402 browser reviewers' local test wallet (scripts/x402-test-signer.ts); never set on a site build. */
  readonly VITE_X402_TEST_SIGNER_URL?: string;
}
