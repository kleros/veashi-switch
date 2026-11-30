// The buyer's check: the received file's SHA-256 (WebCrypto) against the one the offer names. The offer is read from
// the agreement the payment was signed with, the same bytes jurors open, so the check is the one they repeat.

/** SHA-256 in lower-case hex, as `sha256sum` prints it. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the agreement file says was sold: the 402's resource and its first offer. */
export interface AgreementOffer {
  description?: string;
  mimeType?: string;
  /** The SHA-256 the description names ("SHA-256 of the file: <hex>"), lower case. */
  sha256?: string;
  /** Price in token base units, as the 402 gave it. */
  amount?: bigint;
  payTo?: string;
}

const OFFERED_HASH = /SHA-256 of the file: ([0-9a-fA-F]{64})/;

/** Reads the agreement file `klerosX402Fetch` kept: `{"nonce":…,"paymentRequired":<the 402 header JSON>}`. */
export function readAgreement(agreement: Uint8Array): AgreementOffer {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(agreement)) as {
      paymentRequired?: {
        resource?: { description?: unknown; mimeType?: unknown };
        accepts?: { amount?: unknown; payTo?: unknown }[];
      };
    };
    const resource = parsed.paymentRequired?.resource;
    const first = parsed.paymentRequired?.accepts?.[0];
    const description = typeof resource?.description === "string" ? resource.description : undefined;
    const amount = typeof first?.amount === "string" && /^\d+$/.test(first.amount) ? BigInt(first.amount) : undefined;
    return {
      description,
      mimeType: typeof resource?.mimeType === "string" ? resource.mimeType : undefined,
      sha256: description ? OFFERED_HASH.exec(description)?.[1]?.toLowerCase() : undefined,
      amount,
      payTo: typeof first?.payTo === "string" ? first.payTo : undefined,
    };
  } catch {
    return {};
  }
}

export interface FileCheck {
  /** The hash the file should have; from the agreement, else the offer read before buying. */
  offered: string | null;
  received: string;
  /** Where `offered` came from. */
  source: "agreement" | "offer" | "none";
  verdict: "right" | "wrong" | "unknown";
}

/** The received file against the offer: right, wrong, or unknown when no hash was offered. */
export function checkFile(receivedSha256: string, agreement: Uint8Array | undefined, offerSha256?: string): FileCheck {
  const fromAgreement = agreement ? readAgreement(agreement).sha256 : undefined;
  const offered = fromAgreement ?? offerSha256?.toLowerCase() ?? null;
  const received = receivedSha256.toLowerCase();
  return {
    offered,
    received,
    source: fromAgreement ? "agreement" : offerSha256 ? "offer" : "none",
    verdict: offered === null ? "unknown" : offered === received ? "right" : "wrong",
  };
}
