// GET /.netlify/functions/x402-offer: the offer as JSON, for the page to show before buying. Needs no secret.
import { refuse } from "../../src/x402/server/http";
import { offer } from "../../src/x402/server/merchant";

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") return refuse(405, "Use GET to read the offer.", { Allow: "GET" });
  return new Response(JSON.stringify(offer()), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });
};
