#!/usr/bin/env bash
# Instala o actualiza yt-dlp en la carpeta de Taki (macOS / Linux).
# Lo corre el Doctor con el botón «Instalar», pero también funciona a mano:
#   TAKI_BIN_DIR=~/Library/Application\ Support/Taki/bin ./install-ytdlp.sh
# Verifica el SHA-256 publicado por yt-dlp antes de dejar el archivo.
set -euo pipefail

BIN_DIR="${TAKI_BIN_DIR:-$HOME/.taki/bin}"
BASE="https://github.com/yt-dlp/yt-dlp/releases/latest/download"

case "$(uname -s)-$(uname -m)" in
  Darwin-*)                ASSET="yt-dlp_macos" ;;
  Linux-x86_64)            ASSET="yt-dlp_linux" ;;
  Linux-aarch64|Linux-arm64) ASSET="yt-dlp_linux_aarch64" ;;
  *) echo "ERROR: sistema no soportado: $(uname -s) $(uname -m)"; exit 2 ;;
esac

echo "→ Carpeta destino: $BIN_DIR"
mkdir -p "$BIN_DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "→ Descargando ${ASSET}…"
curl -fL --retry 3 --progress-bar -o "$TMP/$ASSET" "$BASE/$ASSET"
curl -fsSL --retry 3 -o "$TMP/SUMS" "$BASE/SHA2-256SUMS"

echo "→ Verificando SHA-256…"
EXPECTED="$(grep " $ASSET\$" "$TMP/SUMS" | cut -d' ' -f1)"
if command -v shasum >/dev/null; then ACTUAL="$(shasum -a 256 "$TMP/$ASSET" | cut -d' ' -f1)"
else ACTUAL="$(sha256sum "$TMP/$ASSET" | cut -d' ' -f1)"; fi
if [ -z "$EXPECTED" ] || [ "$EXPECTED" != "$ACTUAL" ]; then
  echo "ERROR: el archivo descargado no coincide con el SHA-256 publicado"; exit 3
fi

mv "$TMP/$ASSET" "$BIN_DIR/yt-dlp"
chmod +x "$BIN_DIR/yt-dlp"
# macOS marca lo descargado como "de internet"; sin esto pide permiso al abrir.
if [ "$(uname -s)" = "Darwin" ]; then xattr -d com.apple.quarantine "$BIN_DIR/yt-dlp" 2>/dev/null || true; fi

echo "✓ yt-dlp $("$BIN_DIR/yt-dlp" --version) instalado en $BIN_DIR/yt-dlp"
