import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, keccak256, parseAbi, verifyMessage, type Hex, type Log } from "viem";
import { AGREEMENT_FILE_NAME, deliveredFileName, type GatewayDisputeArgs } from "kleros-x402-sdk";
import { disputeArgs, releasePayment, withSendHooks, type BuyerClient } from "./actions";
import { sha256Hex } from "./hash";
import { pinMessage, shopFolderPinner, type PinBody } from "./pin";
import { memoryStore } from "./store";
import { fakeWallet } from "./testing";
import { X402 } from "../config";

const PAYMENT = `0x${"12".repeat(32)}` as Hex;
const AGREEMENT = new TextEncoder().encode('{"nonce":"0x02","paymentRequired":{"x402Version":2}}');
const FILE = new TextEncoder().encode("cracked bulb");

async function boughtRecord() {
  const store = memoryStore();
  await store.saveAgreement(PAYMENT, AGREEMENT);
  await store.saveDelivered(PAYMENT, { name: "picture.png", type: "image/png", file: FILE, sha256: await sha256Hex(FILE) });
  return (await store.get(PAYMENT))!;
}

/** The SDK's gateway client as far as the page uses it: `dispute` pins through `pinFolder` the way the SDK does. */
function fakeClient(sent: GatewayDisputeArgs[] = []) {
  const client: BuyerClient = {
    payerAccept: async () => `0x${"aa".repeat(32)}` as Hex,
    dispute: async (args) => {
      sent.push(args);
      if (!("pinFolder" in args) || !("delivered" in args)) throw new Error("not a delivery dispute");
      const agreementURI = await args.pinFolder([
        { name: AGREEMENT_FILE_NAME, file: args.agreement },
        { name: deliveredFileName(args.delivered.name), file: args.delivered.file },
      ]);
      return { hash: `0x${"dd".repeat(32)}` as Hex, disputeID: 3n, disputedAmount: args.disputedAmount, agreementURI, arbitrationCost: 2545n };
    },
  };
  return { client, sent };
}

describe("disputeArgs", () => {
  it("disputes with the kept agreement bytes and the received file, pinned together through the site", async () => {
    const record = await boughtRecord();
    const wallet = fakeWallet();
    const bodies: PinBody[] = [];
    const pinFolder = shopFolderPinner({
      paymentHash: PAYMENT,
      signMessage: (message) => wallet.walletClient.signMessage({ message }),
      url: "https://shop.test/.netlify/functions/x402-pin",
      fetch: (async (_u: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json({ uri: "/ipfs/bafyfolder" });
      }) as typeof fetch,
    });
    const { client, sent } = fakeClient();
    const opened = await client.dispute(disputeArgs(record, 10_000n, pinFolder));

    expect(opened.agreementURI).toBe("/ipfs/bafyfolder");
    const [args] = sent as (GatewayDisputeArgs & { agreement: Uint8Array; delivered: { name: string; file: Uint8Array } })[];
    expect(args.paymentHash).toBe(PAYMENT);
    expect(args.disputedAmount).toBe(10_000n);
    expect(args.agreement).toEqual(AGREEMENT);
    expect(args.delivered).toEqual({ name: "picture.png", file: FILE });
    // The SDK names the file delivered.png in the folder; the payer signed exactly these two files.
    expect(bodies[0].delivered.name).toBe("delivered.png");
    const message = pinMessage(PAYMENT, keccak256(AGREEMENT), await sha256Hex(FILE));
    expect(await verifyMessage({ address: wallet.account.address, message, signature: bodies[0].signature })).toBe(true);
  });

  it("refuses when this browser lacks the agreement or the file", async () => {
    const pin = async () => "/ipfs/x";
    expect(() => disputeArgs({ paymentHash: PAYMENT, savedAt: 0 }, 1n, pin)).toThrow(/does not hold the files/);
    expect(() => disputeArgs({ paymentHash: PAYMENT, agreement: AGREEMENT, savedAt: 0 }, 1n, pin)).toThrow(/does not hold the files/);
  });
});

/** The operator's PayerAccepted log for a payment, as a receipt carries it. */
function payerAccepted(paymentHash: Hex, address = X402.operator): Log<bigint, number, false> {
  const abi = parseAbi(["event PayerAccepted(bytes32 indexed _paymentHash, uint120 _amount)"]);
  return {
    address,
    topics: encodeEventTopics({ abi, eventName: "PayerAccepted", args: { _paymentHash: paymentHash } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "uint120" }], [10_000n]),
    blockHash: `0x${"bb".repeat(32)}`,
    blockNumber: 1n,
    logIndex: 0,
    transactionHash: `0x${"aa".repeat(32)}`,
    transactionIndex: 0,
    removed: false,
  };
}
const TX = `0x${"aa".repeat(32)}` as Hex;

describe("releasePayment", () => {
  it("says the wallet is open, then links the hash while it is mined", async () => {
    const phases: string[] = [];
    const hash = await releasePayment(fakeClient().client, PAYMENT, (p, h) => phases.push(h ? `${p} ${h.slice(0, 4)}` : p), {
      waitForTransactionReceipt: async () => ({ status: "success", logs: [payerAccepted(PAYMENT)], transactionHash: TX }),
    });
    expect(hash).toBe(TX);
    expect(phases).toEqual(["confirm", "mining 0xaa"]);
  });

  it("fails plainly on a reverted release", async () => {
    await expect(
      releasePayment(fakeClient().client, PAYMENT, () => {}, {
        waitForTransactionReceipt: async () => ({ status: "reverted", logs: [], transactionHash: TX }),
      }),
    ).rejects.toThrow(/release transaction failed/);
  });

  it.each([
    ["a replacement that logged nothing (a cancelled release)", []],
    ["a release of another payment", [payerAccepted(`0x${"34".repeat(32)}`)]],
    ["the event from another contract", [payerAccepted(PAYMENT, "0x0000000000000000000000000000000000000001")]],
  ])("does not call %s a release", async (_name, logs) => {
    await expect(
      releasePayment(fakeClient().client, PAYMENT, () => {}, {
        waitForTransactionReceipt: async () => ({ status: "success", logs: logs as Log<bigint, number, false>[], transactionHash: `0x${"cc".repeat(32)}` }),
      }),
    ).rejects.toThrow(/did not release this payment/);
  });
});

describe("withSendHooks", () => {
  it("reports the wallet opening and the hash around the SDK's own writeContract, once, with the wallet's refusal passed on", async () => {
    const wallet = fakeWallet({ refuse: ["eth_sendTransaction"] });
    const events: string[] = [];
    const hooked = withSendHooks(
      wallet.walletClient,
      () => events.push("open"),
      (h) => events.push(h),
    );
    expect(hooked.account.address).toBe(wallet.account.address);
    expect(hooked.chain.id).toBe(wallet.walletClient.chain.id);
    await expect(
      hooked.writeContract({
        address: "0x0000000000000000000000000000000000000001",
        abi: parseAbi(["function payerAccept(bytes32)"]),
        functionName: "payerAccept",
        args: [PAYMENT],
        gas: 100_000n,
        maxFeePerGas: 1n,
        maxPriorityFeePerGas: 1n,
        nonce: 0,
      }),
    ).rejects.toThrow();
    expect(events).toEqual(["open"]);
    expect(wallet.count("eth_sendTransaction")).toBe(1);
  });
});
