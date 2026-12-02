import { describe, expect, it } from "vitest";
import { keccak256, verifyMessage, type Hex } from "viem";
import { AGREEMENT_FILE_NAME } from "kleros-x402-sdk";
import { sha256Hex } from "./hash";
import { bytesToBase64, MAX_DELIVERED_BYTES, pinMessage, shopFolderPinner, type PinBody, type PinPhase } from "./pin";
import { fakeWallet } from "./testing";

const PAYMENT = "0x085AA0D4832AADDEF586093F766F733D1BBB53ECF5DF749F5E6BE0F102D39C2E" as Hex;
const AGREEMENT = new TextEncoder().encode('{"nonce":"0x01","paymentRequired":{}}');
const DELIVERED = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const PIN_URL = "https://shop.test/.netlify/functions/x402-pin";

describe("pinMessage", () => {
  it("is the exact text the pin function checks: three lines, lower-case hex", () => {
    expect(pinMessage(PAYMENT, "0xABCDEF" as Hex, "0B7653D2")).toBe(
      "Pin the dispute files of x402 payment 0x085aa0d4832aaddef586093f766f733d1bbb53ecf5df749f5e6be0f102d39c2e\n" +
        "agreement keccak256 0xabcdef\n" +
        "delivered sha256 0b7653d2",
    );
  });
});

describe("bytesToBase64", () => {
  it("encodes like Node's Buffer, also past one chunk", () => {
    const big = new Uint8Array(0x8000 * 2 + 17).map((_, i) => i % 251);
    expect(bytesToBase64(big)).toBe(Buffer.from(big).toString("base64"));
    expect(bytesToBase64(new Uint8Array())).toBe("");
  });
});

function pinServer(answer: () => Response) {
  const bodies: PinBody[] = [];
  const fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return answer();
  }) as typeof globalThis.fetch;
  return { fetch, bodies };
}

const files = (delivered = DELIVERED) => [
  { name: AGREEMENT_FILE_NAME, file: AGREEMENT },
  { name: "delivered.png", file: delivered },
];

describe("shopFolderPinner: the dispute's pin through the site", () => {
  it("has the payer sign what is pinned, posts both files, returns the folder", async () => {
    const wallet = fakeWallet();
    const server = pinServer(() => Response.json({ uri: "/ipfs/bafyfolder" }));
    const phases: PinPhase[] = [];
    const pin = shopFolderPinner({
      paymentHash: PAYMENT,
      signMessage: (message) => wallet.walletClient.signMessage({ message }),
      url: PIN_URL,
      fetch: server.fetch,
      onPhase: (p) => phases.push(p),
    });
    expect(await pin(files() as never)).toBe("/ipfs/bafyfolder");
    expect(phases).toEqual(["sign", "pin", "check"]);
    expect(wallet.count("personal_sign")).toBe(1);

    const [body] = server.bodies;
    expect(body.paymentHash).toBe(PAYMENT.toLowerCase());
    expect(Buffer.from(body.agreement, "base64")).toEqual(Buffer.from(AGREEMENT));
    expect(body.delivered.name).toBe("delivered.png");
    expect(Buffer.from(body.delivered.file, "base64")).toEqual(Buffer.from(DELIVERED));
    const message = pinMessage(PAYMENT, keccak256(AGREEMENT), await sha256Hex(DELIVERED));
    expect(await verifyMessage({ address: wallet.account.address, message, signature: body.signature })).toBe(true);
  });

  it("passes the pin function's refusal on in plain words and says nothing reached the chain", async () => {
    const wallet = fakeWallet();
    const server = pinServer(() => Response.json({ error: "The signer is not the payment's payer" }, { status: 403 }));
    const pin = shopFolderPinner({
      paymentHash: PAYMENT,
      signMessage: (message) => wallet.walletClient.signMessage({ message }),
      url: PIN_URL,
      fetch: server.fetch,
    });
    await expect(pin(files() as never)).rejects.toThrow(
      "The pin service refused the files: The signer is not the payment's payer. Nothing was sent to the chain.",
    );
  });

  it("refuses a plain-text refusal and a missing folder address alike", async () => {
    const wallet = fakeWallet();
    const sign = (message: string) => wallet.walletClient.signMessage({ message });
    const text = shopFolderPinner({ paymentHash: PAYMENT, signMessage: sign, url: PIN_URL, fetch: pinServer(() => new Response("window closed", { status: 409 })).fetch });
    await expect(text(files() as never)).rejects.toThrow(/refused the files: window closed/);
    const noUri = shopFolderPinner({ paymentHash: PAYMENT, signMessage: sign, url: PIN_URL, fetch: pinServer(() => Response.json({ cid: "x" })).fetch });
    await expect(noUri(files() as never)).rejects.toThrow(/without a folder address/);
    const badUri = shopFolderPinner({ paymentHash: PAYMENT, signMessage: sign, url: PIN_URL, fetch: pinServer(() => Response.json({ uri: "https://evil.test/x" })).fetch });
    await expect(badUri(files() as never)).rejects.toThrow(/without a folder address/);
  });

  it("refuses a file over 2 MB before the wallet opens", async () => {
    const wallet = fakeWallet();
    const server = pinServer(() => Response.json({ uri: "/ipfs/x" }));
    const pin = shopFolderPinner({ paymentHash: PAYMENT, signMessage: (m) => wallet.walletClient.signMessage({ message: m }), url: PIN_URL, fetch: server.fetch });
    await expect(pin(files(new Uint8Array(MAX_DELIVERED_BYTES + 1)) as never)).rejects.toThrow(/larger than 2 MB/);
    expect(wallet.calls).toEqual([]);
    expect(server.bodies).toEqual([]);
  });

  it("posts nothing when the visitor refuses to sign", async () => {
    const wallet = fakeWallet({ refuse: ["personal_sign"] });
    const server = pinServer(() => Response.json({ uri: "/ipfs/x" }));
    const pin = shopFolderPinner({ paymentHash: PAYMENT, signMessage: (m) => wallet.walletClient.signMessage({ message: m }), url: PIN_URL, fetch: server.fetch });
    await expect(pin(files() as never)).rejects.toThrow();
    expect(wallet.count("personal_sign")).toBe(1);
    expect(server.bodies).toEqual([]);
  });

  it("refuses a folder that is not the agreement plus one file", async () => {
    const pin = shopFolderPinner({ paymentHash: PAYMENT, signMessage: async () => "0x" as Hex, url: PIN_URL, fetch: pinServer(() => Response.json({})).fetch });
    await expect(pin([{ name: "delivered.png", file: DELIVERED }] as never)).rejects.toThrow(/incomplete/);
  });
});
