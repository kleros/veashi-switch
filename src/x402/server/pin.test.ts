import { pinataFolderPinner, type FolderPinner } from "kleros-x402-sdk";
import { hexToBigInt, keccak256, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_AGREEMENT_BYTES, MAX_BODY_CHARS, MAX_DELIVERED_BYTES, pinHandler, type PinConfig, type PinPayment } from "./pin";
import { pinMessageFor } from "./pinMessage";
import { CRACKED_BULB, LIT_BULB } from "./shop";

const URL_ = "https://veashi-switch.test/.netlify/functions/x402-pin";
const paymentHash = "0x085aa0d4832aaddef586093f766f733d1bbb53ecf5df749f5e6be0f102d39c2e" as Hex;
const payer = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());
const agreement = new TextEncoder().encode('{"nonce":"0x01","paymentRequired":{"x402Version":2}}');
const delivered = CRACKED_BULB;
const NOW = 1_800_000_000n;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const payment = (overrides: Partial<PinPayment> = {}): PinPayment => ({
  status: "Authorized",
  disputeWindowEnd: NOW + 3600n,
  payer: payer.address,
  salt: hexToBigInt(keccak256(agreement)),
  ...overrides,
});

async function body(overrides: Record<string, unknown> = {}, files = { agreement, delivered }, signer = payer) {
  const signature = await signer.signMessage({ message: pinMessageFor(paymentHash, files.agreement, files.delivered) });
  return { paymentHash, agreement: b64(files.agreement), delivered: { name: "delivered.png", file: b64(files.delivered) }, signature, ...overrides };
}
const post = (json: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  new Request(URL_, { method: "POST", headers, body: typeof json === "string" ? json : JSON.stringify(json) });

function handler(overrides: Partial<PinConfig> = {}, read: PinPayment = payment()) {
  const pinFolder = vi.fn<FolderPinner>(async () => "/ipfs/bafyfolder");
  const config: PinConfig = { readPayment: async () => read, chainTime: async () => NOW, pinFolder, log: () => {}, ...overrides };
  return { pin: pinHandler(config), pinFolder };
}
async function refusal(response: Response) {
  return { status: response.status, error: ((await response.json()) as { error: string }).error };
}

afterEach(() => vi.restoreAllMocks());

describe("the pin function", () => {
  it("pins the agreement and the delivered file as one Pinata folder for the payer, and answers its /ipfs URI", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      expect(String(input)).toBe("https://api.pinata.cloud/pinning/pinFileToIPFS");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-jwt");
      const form = init?.body as FormData;
      const files = form.getAll("file") as File[];
      expect(files.map((f) => f.name)).toEqual(["kleros-x402-arc-dispute/agreement.json", "kleros-x402-arc-dispute/delivered.png"]);
      expect(new Uint8Array(await files[0].arrayBuffer())).toEqual(agreement);
      expect(new Uint8Array(await files[1].arrayBuffer())).toEqual(delivered);
      return new Response(JSON.stringify({ IpfsHash: "bafybeigpnxz6iszrqsbppzovesqagbgzukjafta3m5zkh6djeeowvvzs64" }));
    });
    const { pin } = handler({ pinFolder: pinataFolderPinner("test-jwt", "kleros-x402-arc-dispute") });
    const response = await pin(post(await body()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ uri: "/ipfs/bafybeigpnxz6iszrqsbppzovesqagbgzukjafta3m5zkh6djeeowvvzs64" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("names the delivered file `delivered` plus its own extension, whatever the payer called it", async () => {
    const { pin, pinFolder } = handler();
    expect((await pin(post(await body({ delivered: { name: "Photo.PNG", file: b64(delivered) } })))).status).toBe(200);
    expect(pinFolder.mock.calls[0][0].map((f) => f.name)).toEqual(["agreement.json", "delivered.png"]);
  });

  describe("refuses, with a plain reason and nothing pinned,", () => {
    const cases: [string, () => Promise<{ request: Request; config?: Partial<PinConfig>; read?: PinPayment }>, number, RegExp][] = [
      ["a GET", async () => ({ request: new Request(URL_) }), 405, /Use POST/],
      ["a body that is not JSON", async () => ({ request: post("{not json") }), 400, /not valid JSON/],
      ["a request not sent as JSON", async () => ({ request: post(await body(), { "Content-Type": "text/plain" }) }), 415, /as JSON/],
      ["a bad payment hash", async () => ({ request: post(await body({ paymentHash: "0x1234" })) }), 400, /paymentHash/],
      ["an agreement not in base64", async () => ({ request: post(await body({ agreement: "not base64!" })) }), 400, /agreement must be/],
      ["no delivered file", async () => ({ request: post(await body({ delivered: { name: "a.png" } })) }), 400, /delivered.file/],
      ["a signature of the wrong length", async () => ({ request: post(await body({ signature: "0x1234" })) }), 400, /65-byte/],
      [
        "a delivered file over 2 MB",
        async () => {
          const big = new Uint8Array(MAX_DELIVERED_BYTES + 1);
          return { request: post(await body({}, { agreement, delivered: big })) };
        },
        413,
        /larger than 2 MB/,
      ],
      [
        "a name that gives no valid deliveredFileName",
        async () => ({ request: post(await body({ delivered: { name: "bulb.png?x=1", file: b64(delivered) } })) }),
        400,
        /cannot be pinned with the extension/,
      ],
      ["any request when the site has no Pinata key", async () => ({ request: post(await body()), config: { pinFolder: undefined } }), 503, /not set up/],
      [
        "when Arc cannot be read",
        async () => ({ request: post(await body()), config: { readPayment: async () => Promise.reject(new Error("rpc down")) } }),
        502,
        /could not be read on Arc/,
      ],
      ["an unknown payment", async () => ({ request: post(await body()), read: payment({ status: "None" }) }), 404, /no payment with this hash/],
      [
        "a signature that recovers no address",
        async () => ({ request: post(await body({ signature: `0x${"00".repeat(65)}` })) }),
        400,
        /signature is not valid/,
      ],
      ["a signer who is not the payer", async () => ({ request: post(await body({}, undefined, stranger)) }), 403, /Only the payer/],
      [
        "the payer's signature over other files",
        async () => ({ request: post({ ...(await body()), delivered: { name: "delivered.png", file: b64(LIT_BULB) } }) }),
        403,
        /Only the payer/,
      ],
      [
        "a delivered file the shop never sends",
        async () => ({ request: post(await body({}, { agreement, delivered: new Uint8Array([9]) })) }),
        422,
        /not one this shop sends/,
      ],
      [
        "the shop's picture under another extension",
        async () => ({ request: post(await body({ delivered: { name: "page.html", file: b64(delivered) } })) }),
        422,
        /pinned as delivered.png/,
      ],
      [
        "an agreement over 64,000 bytes",
        async () => {
          const big = new Uint8Array(MAX_AGREEMENT_BYTES + 1).fill(32);
          return { request: post(await body({}, { agreement: big, delivered })) };
        },
        413,
        /agreement file is larger/,
      ],
      [
        "a body over the limit that does not state its length",
        async () => ({ request: post(`{"pad":"${"a".repeat(MAX_BODY_CHARS)}"}`, { "Content-Type": "application/json" }) }),
        413,
        /too large/,
      ],
      [
        "a payment whose window closed by Arc's clock",
        async () => ({ request: post(await body()), config: { chainTime: async () => NOW + 3600n } }),
        409,
        /dispute window closed at 2027-01-15T09:00:00.000Z/,
      ],
      ["a payment already in dispute", async () => ({ request: post(await body()), read: payment({ status: "Disputed" }) }), 409, /already in dispute/],
      ["a payment with a ruling", async () => ({ request: post(await body()), read: payment({ status: "Resolved" }) }), 409, /already in dispute/],
      ["a captured payment", async () => ({ request: post(await body()), read: payment({ status: "Captured" }) }), 409, /paid to the merchant/],
      ["a refunded payment", async () => ({ request: post(await body()), read: payment({ status: "Voided" }) }), 409, /already refunded/],
      [
        "an agreement that is not the payment's salt",
        async () => {
          const other = new TextEncoder().encode('{"nonce":"0x02"}');
          return { request: post(await body({}, { agreement: other, delivered })) };
        },
        422,
        /not the offer this payment was signed with/,
      ],
    ];

    it.each(cases)("%s", async (_name, make, status, reason) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { request, config, read } = await make();
      const { pin, pinFolder } = handler(config, read);
      const answer = await refusal(await pin(request));
      expect(answer.status).toBe(status);
      expect(answer.error).toMatch(reason);
      expect(pinFolder).not.toHaveBeenCalled();
    });
  });

  it("answers 502 when Pinata fails, without the key in the answer", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { pin } = handler({ pinFolder: pinataFolderPinner("test-jwt") });
    const response = await pin(post(await body()));
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).toMatch(/Pinning failed/);
    expect(text).not.toContain("test-jwt");
  });

  it("pins a payment's files once: a repeat answers the folder pinned before", async () => {
    const { pin, pinFolder } = handler();
    const request = await body();
    expect(await (await pin(post(request))).json()).toEqual({ uri: "/ipfs/bafyfolder" });
    expect(await (await pin(post(request))).json()).toEqual({ uri: "/ipfs/bafyfolder" });
    expect(pinFolder).toHaveBeenCalledTimes(1);
  });

  it("tries again after a failed pin", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pinFolder = vi.fn<FolderPinner>().mockRejectedValueOnce(new Error("pinata down")).mockResolvedValue("/ipfs/bafyagain");
    const { pin } = handler({ pinFolder });
    const request = await body();
    expect((await pin(post(request))).status).toBe(502);
    expect(await (await pin(post(request))).json()).toEqual({ uri: "/ipfs/bafyagain" });
    expect(pinFolder).toHaveBeenCalledTimes(2);
  });

  it("checks the window against Arc's clock, not the server's", async () => {
    const end = BigInt(Math.floor(Date.now() / 1000)) - 60n; // closed by the server's clock
    const { pin } = handler({ chainTime: async () => end - 1n }, payment({ disputeWindowEnd: end }));
    expect((await pin(post(await body()))).status).toBe(200);
  });

  it("recomputes the hashes it checks from the bytes, whatever else the body carries", async () => {
    const { pin } = handler();
    const extra = { agreementKeccak256: keccak256(toHex("other")), deliveredSha256: "00".repeat(32) };
    expect((await pin(post({ ...(await body()), ...extra }))).status).toBe(200);
  });
});
