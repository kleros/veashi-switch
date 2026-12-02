import { describe, expect, it } from "vitest";
import { toEventSelector } from "viem";
import { adapterAbi, CROSS_CHAIN_DISPUTE_INCOMING, foreignGatewayAbi, homeGatewayAbi } from "../../data/abi";
import { arcGatewayEventsAbi, caseIncomingAbi, foreignGatewayReadAbi, homeEventsAbi, operatorEventsAbi, topicsOf } from "./abi";

const selector = (abi: readonly { type: string; name?: string }[], name: string) => {
  const item = abi.find((i) => i.type === "event" && i.name === name);
  if (!item) throw new Error(`no event ${name}`);
  return toEventSelector(item as Parameters<typeof toEventSelector>[0]);
};

describe("the events the payment page reads", () => {
  it("match the topics the live operator on Arc emitted (payment 0x085a…9c2e, 1 Dec 2026)", () => {
    // authorize 0xa05b8c6e…fb77 and dispute 0xe18760fd…1119, read on rpc.testnet.arc.io
    expect(selector(operatorEventsAbi, "PaymentAuthorized").slice(0, 10)).toBe("0xc69abff2");
    expect(selector(operatorEventsAbi, "DisputeOpened").slice(0, 10)).toBe("0xeea8c9a5");
    expect(selector(foreignGatewayReadAbi, "DisputeRelayed").slice(0, 10)).toBe("0xbd43a3df");
  });

  it("match the HomeGateway topics read on Arbitrum Sepolia for dispute 2", () => {
    // delivery 0x78dd2e83…b0ac and case 221 0xb9a88a25…0115
    expect(selector(homeEventsAbi, "DisputeReceived").slice(0, 10)).toBe("0xfb590752");
    expect(selector(caseIncomingAbi, "CrossChainDisputeIncoming").slice(0, 10)).toBe("0x7bdd9428");
  });

  it("are the app's own gateway events, so the Track page and this page read the same contracts alike", () => {
    for (const name of ["RulingReceived", "CreationFailureReceived"]) {
      expect(selector(arcGatewayEventsAbi, name), name).toBe(selector(foreignGatewayAbi, name));
    }
    for (const name of ["DisputeReceived", "DisputeCreationFailed", "RulingDispatched"]) {
      expect(selector(homeEventsAbi, name), name).toBe(selector(homeGatewayAbi, name));
    }
    expect(selector(foreignGatewayReadAbi, "DisputeRelayed")).toBe(selector(foreignGatewayAbi, "DisputeRelayed"));
    expect(selector(homeEventsAbi, "HashStored")).toBe(selector(adapterAbi, "HashStored"));
    expect(selector(caseIncomingAbi, "CrossChainDisputeIncoming")).toBe(
      toEventSelector(CROSS_CHAIN_DISPUTE_INCOMING.v2),
    );
  });

  it("asks for every operator event of a payment", () => {
    expect(topicsOf(operatorEventsAbi)).toHaveLength(9);
    expect(new Set(topicsOf(operatorEventsAbi)).size).toBe(9);
  });
});
