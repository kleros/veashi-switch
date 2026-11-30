import { describe, expect, it } from "vitest";
import { hexToBigInt, keccak256, toBytes } from "viem";
import { agreementMatchesSalt, deliveredNameFromListing, gatewayUrl, ipfsPath, listingHasAgreement, offerOf, sha256Hex } from "./folder";

// The folder pinned for dispute 2 (1 Dec 2026), as cdn.kleros.link lists it.
const CID = "bafybeigpnxz6iszrqsbppzovesqagbgzukjafta3m5zkh6djeeowvvzs64";
const LISTING = `<a href="/ipfs/${CID}">${CID}</a>
<a href="/ipfs/${CID}/agreement.json">agreement.json</a>
<a class="ipfs-hash" translate="no" href="/ipfs/bafkreibjjyisn2wh73rg6yaejqk3vvyxqulongtn6bylpprbjrm5ujt5mm?filename=agreement.json">bafk…t5mm</a>
<a href="/ipfs/${CID}/delivered.png">delivered.png</a>`;
const AGREEMENT =
  '{"nonce":"0xaa3c605ad4b6c8233132052ad164568b86c8530b78d22ddf3148c3bc078a7a30","paymentRequired":{"x402Version":2,"resource":{"url":"http://localhost:4021/bulb.png","description":"bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: 0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e","mimeType":"image/png"}}}';

describe("the agreement folder", () => {
  it("takes the IPFS URI forms the Court resolves, and nothing else", () => {
    expect(ipfsPath(`/ipfs/${CID}`)).toBe(CID);
    expect(ipfsPath(`ipfs://${CID}/`)).toBe(CID);
    expect(ipfsPath(`/ipfs/${CID}/agreement.json`)).toBe(`${CID}/agreement.json`);
    expect(ipfsPath("")).toBeNull();
    expect(ipfsPath("https://evil.example/x")).toBeNull();
    expect(ipfsPath(`/ipfs/${CID}/../x`)).toBeNull();
    expect(ipfsPath('/ipfs/abc"><script>')).toBeNull();
    expect(gatewayUrl(CID)).toBe(`https://cdn.kleros.link/ipfs/${CID}`);
  });

  it("finds the delivered file's name in the gateway's listing", () => {
    expect(listingHasAgreement(LISTING)).toBe(true);
    expect(deliveredNameFromListing(LISTING)).toBe("delivered.png");
    expect(deliveredNameFromListing(LISTING.replace(/delivered\.png/g, "delivered"))).toBe("delivered");
    expect(deliveredNameFromListing("<a>other.png</a>")).toBeNull();
    expect(listingHasAgreement("<html>not a folder</html>")).toBe(false);
  });

  it("reads the offer's own words and the SHA-256 it names", () => {
    expect(offerOf(AGREEMENT)).toEqual({
      description:
        "bulb-lit.png: a PNG picture of a lit light bulb, 128 x 128 pixels. SHA-256 of the file: 0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e",
      sha256: "0b7653d20aadbf53c8a464fa9014c12f56ff2c393733334eb3ef7fb7d184f49e",
    });
    expect(offerOf("not json")).toEqual({});
  });

  it("checks the agreement against the payment's salt, as jurors do", () => {
    const bytes = toBytes(AGREEMENT);
    expect(agreementMatchesSalt(bytes, hexToBigInt(keccak256(bytes)))).toBe(true);
    expect(agreementMatchesSalt(bytes, 1n)).toBe(false);
  });

  it("hashes a file with SHA-256", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
