// Small pieces the functions share: x402's HTTP adapter over a fetch `Request`, and plain JSON answers.
import type { HTTPAdapter } from "@x402/core/server";

/** x402's view of a request, as its Hono and Next adapters give it. */
export function requestAdapter(req: Request): HTTPAdapter {
  const url = new URL(req.url);
  return {
    getHeader: (name) => req.headers.get(name) ?? undefined,
    getMethod: () => req.method,
    getPath: () => url.pathname,
    getUrl: () => req.url,
    getAcceptHeader: () => req.headers.get("accept") ?? "",
    getUserAgent: () => req.headers.get("user-agent") ?? "",
    getQueryParams: () => {
      const params: Record<string, string | string[]> = {};
      for (const key of new Set(url.searchParams.keys())) {
        const all = url.searchParams.getAll(key);
        params[key] = all.length === 1 ? all[0] : all;
      }
      return params;
    },
    getQueryParam: (name) => {
      const all = url.searchParams.getAll(name);
      return all.length === 0 ? undefined : all.length === 1 ? all[0] : all;
    },
  };
}

/** A JSON answer that no cache keeps. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

/** A refusal in plain words: `{ error }` with the status. */
export const refuse = (status: number, error: string, headers: Record<string, string> = {}) => json({ error }, status, headers);
