#!/usr/bin/env bash
# The x402 demo locally: the Netlify functions (scripts/x402-functions.ts) on X402_FUNCTIONS_PORT, and the Vite dev
# server on X402_APP_PORT against the testnets, proxying /.netlify/functions to the functions (vite.config.ts).
# With X402_TEST_SIGNER_PORT and X402_TEST_SIGNER_KEY both set it also starts the browser reviewers' test wallet
# (scripts/x402-test-signer.ts) and points the app's dev connector at it (VITE_X402_TEST_SIGNER_URL).
#
#   X402_FUNCTIONS_PORT=5332 X402_APP_PORT=5331 bash scripts/x402-dev.sh
#
# This file holds no secret. The functions read X402_FACILITATOR_KEY (without it the shop shows its offer but takes no
# payment), PINATA_JWT (without it the pin function refuses) and X402_CHEAT from the environment it is given.
# Everything listens on 127.0.0.1 only. Ctrl-C (or the end of any one process) stops all of them.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$HERE/.." && pwd)"
VITE_NODE="$APP/node_modules/vite-node/vite-node.mjs"
cd "$APP"

log() { echo "[x402-dev] $*" >&2; }
port_ok() { [[ "$1" =~ ^[0-9]+$ ]] && ((1 <= $1 && $1 <= 65535)); }

: "${X402_FUNCTIONS_PORT:?set X402_FUNCTIONS_PORT, the port of the local functions}"
: "${X402_APP_PORT:?set X402_APP_PORT, the port of the Vite dev server}"
port_ok "$X402_FUNCTIONS_PORT" || { log "X402_FUNCTIONS_PORT is not a port"; exit 1; }
port_ok "$X402_APP_PORT" || { log "X402_APP_PORT is not a port"; exit 1; }

pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# Each process gets only the secrets it uses.
env -u X402_TEST_SIGNER_KEY node "$VITE_NODE" scripts/x402-functions.ts &
pids+=("$!")

if [[ -n "${X402_TEST_SIGNER_PORT:-}" && -n "${X402_TEST_SIGNER_KEY:-}" ]]; then
  port_ok "$X402_TEST_SIGNER_PORT" || { log "X402_TEST_SIGNER_PORT is not a port"; exit 1; }
  # It answers the app on X402_APP_PORT only.
  X402_APP_PORT="$X402_APP_PORT" env -u X402_FACILITATOR_KEY -u PINATA_JWT node "$VITE_NODE" scripts/x402-test-signer.ts &
  pids+=("$!")
  export VITE_X402_TEST_SIGNER_URL="http://127.0.0.1:$X402_TEST_SIGNER_PORT"
  log "test wallet on $VITE_X402_TEST_SIGNER_URL (dev build only)"
fi
env -u X402_FACILITATOR_KEY -u PINATA_JWT -u X402_TEST_SIGNER_KEY VITE_VEASHI_NETWORK=testnet \
  node node_modules/vite/bin/vite.js --port "$X402_APP_PORT" --strictPort &
pids+=("$!")
log "app on http://127.0.0.1:$X402_APP_PORT/x402, functions on http://127.0.0.1:$X402_FUNCTIONS_PORT"

# The first process to stop ends the demo; the trap stops the others.
wait -n "${pids[@]}"
