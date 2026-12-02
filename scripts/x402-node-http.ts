// Serves a fetch-style handler (Request -> Response) from Node's http server on 127.0.0.1, for the x402 dev scripts.
import { createServer, type IncomingMessage, type Server } from "node:http";

type Handler = (req: Request) => Promise<Response>;

async function toRequest(req: IncomingMessage, port: number): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((v) => headers.append(name, v));
    else if (value !== undefined) headers.set(name, value);
  }
  // The Host the browser used (Vite's proxy keeps it), so x402's resource URL is the page's own.
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `127.0.0.1:${port}`}`);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
  return new Request(url, { method: req.method, headers, body });
}

/** Listens on 127.0.0.1:port and answers every request with `handler`. */
export function serve(port: number, handler: Handler, name: string): Server {
  const server = createServer(async (req, res) => {
    try {
      const response = await handler(await toRequest(req, port));
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(`[${name}]`, error);
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Internal error" }));
    }
  });
  server.listen(port, "127.0.0.1", () => console.log(`[${name}] listening on http://127.0.0.1:${port}`));
  return server;
}

/** A TCP port from the environment, or exit with a plain message. */
export function portFromEnv(name: string): number {
  const port = Number(process.env[name]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`${name} must be a TCP port number`);
    process.exit(1);
  }
  return port;
}
