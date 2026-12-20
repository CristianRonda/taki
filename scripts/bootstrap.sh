#!/usr/bin/env bash
# Prepara una compu nueva para desarrollar Taki (macOS o Linux).
# Instala lo que falte: Rust, Bun y las dependencias del proyecto. Luego
# corre el Doctor, que instala yt-dlp y ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."

have() { command -v "$1" >/dev/null 2>&1; }

if ! have cargo; then
  echo "→ Instalando Rust (rustup)…"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi
echo "✓ Rust $(rustc --version | cut -d' ' -f2)"

if ! have bun; then
  echo "→ Instalando Bun…"
  curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
fi
echo "✓ Bun $(bun --version)"

echo "→ Dependencias JS…"
bun install
echo "→ Compilando la web…"
bun run build
echo "→ Compilando el servidor…"
cargo build -p taki-server

echo "→ Doctor (instala yt-dlp y ffmpeg si faltan)…"
TAKI_DATA_DIR="$PWD/.data" cargo run -q -p taki-server -- doctor --fix-all || true

cat <<MSG

Listo. Para probar:
  bash scripts/dev.sh --demo     # sin internet, canciones de prueba
  bash scripts/dev.sh            # con YouTube de verdad
  bash scripts/check.sh          # revisa que todo esté bien
MSG
