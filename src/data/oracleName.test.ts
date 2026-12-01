import { describe, expect, it } from "vitest";
import { oracleDisplayName } from "./chain";

describe("oracle display names", () => {
  it("names each SDK reporter, whatever its case or punctuation", () => {
    expect(oracleDisplayName("layer-zero")).toBe("LayerZero"); // The Arc route's LayerZero reporters (1 Dec 2026).
    expect(oracleDisplayName("LayerZero")).toBe("LayerZero");
    expect(oracleDisplayName("cctp")).toBe("CCTP");
    expect(oracleDisplayName("axelar")).toBe("Axelar");
    expect(oracleDisplayName("Some Bridge")).toBe("Some Bridge");
  });
});
