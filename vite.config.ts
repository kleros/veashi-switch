import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// scripts/x402-dev.sh runs the x402 demo's Netlify functions locally on X402_FUNCTIONS_PORT: the dev server proxies
// /.netlify/functions to them, as Netlify serves them next to the site. Unset, the dev server proxies nothing.
const functionsPort = process.env.X402_FUNCTIONS_PORT;

export default defineConfig({
  plugins: [react()],
  // The kleros-v2 submodule under contracts/ has HTML entries and sources of its own: the dev server crawls only this
  // app's entry for dependencies and does not watch contracts/.
  optimizeDeps: { entries: ["index.html"] },
  server: {
    host: "127.0.0.1",
    watch: { ignored: ["**/contracts/**"] },
    ...(functionsPort && { proxy: { "/.netlify/functions": { target: `http://127.0.0.1:${functionsPort}` } } }),
  },
  preview: { host: "127.0.0.1" },
  build: { chunkSizeWarningLimit: 2000 },
  // Unit tests only (the src/data tests run in node); the Playwright e2e lives in e2e/ and is never collected.
  test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"], environment: "node" },
});
