// The x402 demo on Arc testnet: Kleros-arbitrated x402 payments (kleros-x402, KlerosGatewayCaptureAuthorizer), the
// Court on Arbitrum Sepolia reached over Veashi (Axelar). Every value here is public and was read from the chains or the
// deploy records (agent-workflow runs/2026-11-28/x402-crosschain-escrow, decisions 32-34).
import type { Address, Hex } from "viem";

export const X402 = {
  network: "eip155:5042002",
  arcChainId: 5042002,
  /** Browser reads. getLogs spans must stay under 10,000 blocks (about 85 min at ~0.51 s a block). */
  arcRpcUrl: "https://rpc.testnet.arc.io",
  /** The only Arc RPC with eth_simulateV1, which the facilitator's preflight needs; getLogs spans of at most 100 blocks. */
  arcSimulateRpcUrl: "https://arc-testnet.drpc.org",
  arcExplorerUrl: "https://explorer.testnet.arc.io",
  homeChainId: 421614,
  homeRpcUrl: "https://arbitrum-sepolia-rpc.publicnode.com",
  homeExplorerUrl: "https://sepolia.arbiscan.io",
  courtUrl: "https://v2-testnet.kleros.builders",
  /** The IPFS gateway the Court opens `/ipfs/<cid>` through; jurors read the agreement folder there. */
  ipfsGateway: "https://cdn.kleros.link",
  /** Circle's testnet faucet: Arc testnet USDC, which is also Arc's gas token. */
  faucetUrl: "https://faucet.circle.com",
  /** USDC on Arc: the ERC-20 reads the native balance in 6 decimals; native (gas, arbitration fee) uses 18. */
  usdc: "0x3600000000000000000000000000000000000000" as Address,
  usdcDecimals: 6,
  /** KlerosGatewayCaptureAuthorizer, deployed 1 Dec 2026 (decision 32); governor = the x402 deployer. */
  operator: "0x9b724cb029F098a62f64F0163c35D708F0fb2aC4" as Address,
  operatorFromBlock: 74933790n,
  /** Coinbase AuthCaptureEscrow v1.1 (canonical) and the ERC-3009 collector. */
  escrow: "0xf96815976523E00e65Be8f34cA5e64b4f41EB19c" as Address,
  tokenCollector: "0x8612dfdc421f80336cd14E8EF9cb1E765dB5ab88" as Address,
  /** The escrow's token store for our operator: authorized funds sit here until captured or refunded. */
  tokenStore: "0xeF666fFEb46BB3152ffE2120884aA2c6dbff7abb" as Address,
  foreignGateway: "0x9b2F1d258F7ded62874807c6DD15247b5C6Cff37" as Address,
  homeGateway: "0x4c36FFA35Ce17CbDEeEB3582288828B933faCbA5" as Address,
  /** The demo merchant (receiver) and the facilitator's relayer, the only payer of authorize gas. */
  merchant: "0x03331aA9E23BD3e8E703c0D872E011f5BFB0F86F" as Address,
  facilitator: "0x00F89b5C19F8817827838C7cDf51C111CA5ED9f8" as Address,
  /** The picture on offer and the SHA-256 the offer names; a cheating merchant sends another file. */
  offeredSha256: "0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e",
  /** Price of one picture: 0.01 USDC. */
  priceUnits: 10_000n,
  /**
   * Payments made before the page existed, shown in the feed even after they leave its block window:
   * the script runs of 1 Dec 2026 (decisions 33-34).
   */
  seedPayments: [
    "0x085aa0d4832aaddef586093f766f733d1bbb53ecf5df749f5e6be0f102d39c2e", // disputed: dispute 2, court case 221
    "0xced8be8682a2fc0373ad6008cda574e9a066ea201d1f0f5aed746609183d3e3d", // released by the payer
    "0xd14ccc4f2e000195efcd940f2befe7554cd4f1ad98f00b2fca28e26ab494a31e", // authorized, no file delivered
  ] as Hex[],
} as const;
