#!/usr/bin/env bash
# Instala ffmpeg (versión estática, un solo archivo) en la carpeta de Taki.
# Fuente: github.com/eugeneware/ffmpeg-static. Si prefieres Homebrew:
#   brew install ffmpeg   (Taki también lo encuentra en el PATH)
set -euo pipefail

BIN_DIR="${TAKI_BIN_DIR:-$HOME/.taki/bin}"
BASE="https://github.com/eugeneware/ffmpeg-static/releases/latest/download"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)              ASSET="ffmpeg-darwin-arm64" ;;
  Darwin-x86_64)             ASSET="ffmpeg-darwin-x64" ;;
  Linux-x86_64)              ASSET="ffmpeg-linux-x64" ;;
  Linux-aarch64|Linux-arm64) ASSET="ffmpeg-linux-arm64" ;;
  *) echo "ERROR: sistema no soportado: $(uname -s) $(uname -m)"; exit 2 ;;
esac

echo "→ Carpeta destino: $BIN_DIR"
mkdir -p "$BIN_DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "→ Descargando $ASSET (~25 MB)…"
curl -fL --retry 3 --progress-bar -o "$TMP/ffmpeg.gz" "$BASE/$ASSET.gz"
gunzip "$TMP/ffmpeg.gz"
chmod +x "$TMP/ffmpeg"
"$TMP/ffmpeg" -hide_banner -version >/dev/null || { echo "ERROR: el ffmpeg descargado no arranca"; exit 3; }
mv "$TMP/ffmpeg" "$BIN_DIR/ffmpeg"
if [ "$(uname -s)" = "Darwin" ]; then xattr -d com.apple.quarantine "$BIN_DIR/ffmpeg" 2>/dev/null || true; fi

echo "✓ $("$BIN_DIR/ffmpeg" -hide_banner -version | head -1) instalado en $BIN_DIR/ffmpeg"
