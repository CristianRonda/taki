#!/usr/bin/env bash
# Desarrollo: servidor Rust (7777) + Vite con recarga en caliente (5173).
#   bash scripts/dev.sh          # con YouTube de verdad
#   bash scripts/dev.sh --demo   # canciones inventadas, sin internet
# Abre http://localhost:5173/tv  (los celulares: http://<tu-ip>:5173/join)
set -euo pipefail
cd "$(dirname "$0")/.."
DEMO=""; [ "${1:-}" = "--demo" ] && DEMO="1"
export TAKI_DATA_DIR="${TAKI_DATA_DIR:-$PWD/.data}"
trap 'kill 0' EXIT
TAKI_DEMO="$DEMO" cargo run -p taki-server -- serve --port 7777 &
bun run --cwd apps/web dev &
wait
