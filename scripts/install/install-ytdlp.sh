#!/usr/bin/env bash
# Instala o actualiza yt-dlp en la carpeta de Taki (macOS / Linux).
# Lo corre el Doctor con el botón «Instalar», pero también funciona a mano:
#   TAKI_BIN_DIR=~/Library/Application\ Support/Taki/bin ./install-ytdlp.sh
# Verifica el SHA-256 publicado por yt-dlp antes de dejar el archivo.
# Usa la versión «en carpeta» (.zip): la de un solo archivo se descomprime cada
# vez que corre y tarda ~10 s en arrancar en macOS; esta arranca en ~0,2 s.
# En bin/yt-dlp queda un lanzador corto que la llama.
set -euo pipefail

BIN_DIR="${TAKI_BIN_DIR:-$HOME/.taki/bin}"
BASE="https://github.com/yt-dlp/yt-dlp/releases/latest/download"

case "$(uname -s)-$(uname -m)" in
  Darwin-*)                NAME="yt-dlp_macos" ;;
  Linux-x86_64)            NAME="yt-dlp_linux" ;;
  Linux-aarch64|Linux-arm64) NAME="yt-dlp_linux_aarch64" ;;
  *) echo "ERROR: sistema no soportado: $(uname -s) $(uname -m)"; exit 2 ;;
esac

ASSET="$NAME.zip"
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

echo "→ Descomprimiendo…"
mkdir -p "$TMP/out"
unzip -q "$TMP/$ASSET" -d "$TMP/out"
EXE="$(find "$TMP/out" -maxdepth 2 -type f -name "$NAME" | head -1)"
if [ -z "$EXE" ]; then echo "ERROR: el .zip no trae $NAME"; exit 4; fi
DIR="$BIN_DIR/yt-dlp.d"
rm -rf "$DIR.new" && mv "$(dirname "$EXE")" "$DIR.new"
chmod +x "$DIR.new/$NAME"
# macOS marca lo descargado como "de internet"; sin esto pide permiso al abrir.
if [ "$(uname -s)" = "Darwin" ]; then xattr -dr com.apple.quarantine "$DIR.new" 2>/dev/null || true; fi
rm -rf "$DIR" && mv "$DIR.new" "$DIR"

# El lanzador: Taki y el Doctor siguen llamando a bin/yt-dlp.
cat > "$TMP/yt-dlp" <<LAUNCH
#!/bin/sh
exec "\$(dirname "\$0")/yt-dlp.d/$NAME" "\$@"
LAUNCH
chmod +x "$TMP/yt-dlp"
mv -f "$TMP/yt-dlp" "$BIN_DIR/yt-dlp"

echo "✓ yt-dlp $("$BIN_DIR/yt-dlp" --version) instalado en $BIN_DIR/yt-dlp"
