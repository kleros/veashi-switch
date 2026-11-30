// One Arc reader and one Arbitrum Sepolia reader for every x402 page: the SDK's gateway reader keeps its log pagers
// (the chunk size each RPC answers, and what it read) for the reader's life, so pages share it.
import { createPublicClient, defineChain, http } from "viem";
import { arbitrumSepolia } from "viem/chains";
import { klerosX402GatewayReader, withOperator } from "kleros-x402-sdk";
import { X402 } from "./config";

export const arcTestnet = defineChain({
  id: X402.arcChainId,
  name: "Arc Testnet",
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  rpcUrls: { default: { http: [X402.arcRpcUrl] } },
  blockExplorers: { default: { name: "Arc Testnet Explorer", url: X402.arcExplorerUrl } },
  testnet: true,
});

export const arcClient = createPublicClient({ chain: arcTestnet, transport: http(X402.arcRpcUrl) });
export const homeClient = createPublicClient({ chain: arbitrumSepolia, transport: http(X402.homeRpcUrl) });

export const x402Deployments = withOperator(X402.network, X402.operator, X402.operatorFromBlock);

/** Reads payments and follows their cases: Arc for the payment, Arbitrum Sepolia for the Court. */
export const x402Reader = klerosX402GatewayReader({
  publicClient: arcClient,
  homePublicClient: homeClient,
  deployments: x402Deployments,
  logPaging: { maxRange: 9_999n },
  // publicnode (Arbitrum Sepolia) refuses getLogs over 50,000 blocks.
  homeLogPaging: { maxRange: 49_999n },
});
