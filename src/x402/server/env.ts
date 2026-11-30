// The functions' handlers built from the environment Netlify gives them. Secrets are read from it here and nowhere
// else, and never printed: X402_FACILITATOR_KEY (the facilitator's relayer key), PINATA_JWT (the pin function's
// Pinata key). X402_CHEAT (random, always, never) sets how often the merchant cheats.
import { pinataFolderPinner } from "kleros-x402-sdk";
import { arcClient, x402Reader } from "../clients";
import { createX402Facilitator, facilitatorSignerFromKey, isPrivateKey, localFacilitatorClient, offerOnlySigner } from "./facilitator";
import { refuse } from "./http";
import { pictureShop } from "./merchant";
import { pinHandler } from "./pin";
import { cheatModeFrom } from "./shop";

type Env = Record<string, string | undefined>;
type Handler = (req: Request) => Promise<Response>;

/** The merchant. Without X402_FACILITATOR_KEY it still answers with its 402 offer and refuses paid requests. */
export function pictureShopFromEnv(env: Env): Handler {
  let cheat;
  try {
    cheat = cheatModeFrom(env.X402_CHEAT);
  } catch (error) {
    // The setting's value goes to the server log only.
    console.error(error instanceof Error ? error.message : String(error));
    return async () => refuse(500, "The shop is misconfigured: X402_CHEAT takes random, always or never.");
  }
  const key = env.X402_FACILITATOR_KEY?.trim() || undefined;
  // The value is never echoed, not even in part.
  if (key !== undefined && !isPrivateKey(key)) {
    return async () => refuse(500, "The shop is misconfigured: X402_FACILITATOR_KEY is not a 32-byte hex key.");
  }
  const signer = key !== undefined && isPrivateKey(key) ? facilitatorSignerFromKey(key) : offerOnlySigner();
  return pictureShop({ facilitator: localFacilitatorClient(createX402Facilitator(signer)), canSettle: key !== undefined, cheat });
}

/** The pin function: the payment read on Arc from our operator, the folder pinned with PINATA_JWT. */
export function pinHandlerFromEnv(env: Env): Handler {
  const jwt = env.PINATA_JWT?.trim();
  return pinHandler({
    readPayment: async (paymentHash) => {
      const { status, disputeWindowEnd, paymentInfo } = await x402Reader.payment(paymentHash);
      return { status, disputeWindowEnd: BigInt(disputeWindowEnd), payer: paymentInfo.payer, salt: BigInt(paymentInfo.salt) };
    },
    chainTime: async () => (await arcClient.getBlock()).timestamp,
    ...(jwt && { pinFolder: pinataFolderPinner(jwt, "kleros-x402-arc-dispute") }),
  });
}
