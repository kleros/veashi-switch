import { HttpRequestError, LimitExceededRpcError, RpcRequestError } from "viem";
import { describe, expect, it } from "vitest";
import { plainError } from "./errors";

describe("plainError", () => {
  it("says a rate-limited public RPC is busy, in plain words", () => {
    const busy = /^The test network is busy and asked us to slow down\./;
    const limited = new RpcRequestError({ body: {}, error: { code: -32005, message: "rate limit exceeded" }, url: "https://rpc.test" });
    expect(plainError(new LimitExceededRpcError(limited))).toMatch(busy);
    expect(plainError(new HttpRequestError({ url: "https://rpc.test", status: 429 }))).toMatch(busy);
  });

  it("keeps other messages as they are", () => {
    expect(plainError(new Error("Something else happened."))).toBe("Something else happened.");
  });
});
