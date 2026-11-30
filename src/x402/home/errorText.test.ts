import { describe, expect, it } from "vitest";
import { isWalletRefusal, readErrorText, walletErrorText } from "./errorText";

describe("error text", () => {
  it("a refusal is found down the cause chain (viem wraps the wallet's 4001)", () => {
    const inner = Object.assign(new Error("User rejected the request."), { code: 4001 });
    const wrapped = Object.assign(new Error("Connection request failed"), { code: -32603, cause: new Error("x", { cause: inner }) });
    expect(isWalletRefusal(wrapped)).toBe(true);
    expect(walletErrorText(wrapped)).toBe("You closed the wallet request. Nothing changed.");
    expect(isWalletRefusal(new Error("nope"))).toBe(false);
  });

  it("no wallet in the browser", () => {
    expect(walletErrorText(new Error("Provider not found."))).toMatch(/No browser wallet found/);
  });

  it("a network that does not answer or refuses the read says so, without the RPC's words", () => {
    for (const m of ["HTTP request failed.\\n\\nStatus: 503", "Failed to fetch", "The request took too long to respond.", "query exceeds max block range 10000"])
      expect(readErrorText(new Error(m))).toBe("The Arc test network did not answer. Check your connection and try again.");
    expect(readErrorText(Object.assign(new Error("boom"), { name: "TimeoutError" }))).toMatch(/did not answer/);
  });
});
