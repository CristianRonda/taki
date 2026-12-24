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

echo "→ Navegador para las pruebas de punta a punta (Playwright)…"
(cd apps/web && ./node_modules/.bin/playwright install chromium) || echo "⚠ No se pudo instalar el navegador de pruebas; check.sh --quick igual funciona."

echo "→ Doctor (instala yt-dlp y ffmpeg si faltan)…"
echo "  Para instalar hay que aceptar los términos de Taki y su política de privacidad"
echo "  (docs/legal/terminos.md y docs/legal/privacidad.md), con el registro de uso en PostHog."
ACCEPT=""
read -r -p "  ¿Los aceptas? [s/N] " yes || true
case "$yes" in s|S|si|sí|Sí|SI) ACCEPT="--accept-terms" ;; esac
if ! TAKI_DATA_DIR="$PWD/.data" cargo run -q -p taki-server -- doctor $ACCEPT --fix-all; then
  echo
  echo "⚠ El Doctor no pudo dejar todo listo (mira arriba). Sin yt-dlp, «dev.sh» sin --demo no baja canciones."
fi

cat <<MSG

Listo. Para probar:
  bash scripts/dev.sh --demo     # sin internet, canciones de prueba
  bash scripts/dev.sh            # con YouTube de verdad
  bash scripts/check.sh          # revisa que todo esté bien
MSG
