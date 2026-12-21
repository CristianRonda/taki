#!/usr/bin/env bash
# Instala whisper.cpp y su modelo «large-v3-turbo» (~550 MB) para sacar la letra con IA
# en esta compu cuando LRCLIB no la tiene. Más lento que Groq, pero sin internet.
# macOS: con Homebrew. Linux: con el gestor de paquetes si lo trae, si no hay que
# compilarlo (github.com/ggml-org/whisper.cpp).
set -euo pipefail

BIN_DIR="${TAKI_BIN_DIR:-$HOME/.taki/bin}"
MODEL="ggml-large-v3-turbo-q5_0.bin"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL}"

echo "→ Carpeta destino: ${BIN_DIR}"
mkdir -p "$BIN_DIR"

find_cli() {
  for c in "$BIN_DIR/whisper-cli" /opt/homebrew/bin/whisper-cli /usr/local/bin/whisper-cli; do
    [ -x "$c" ] && { echo "$c"; return 0; }
  done
  command -v whisper-cli 2>/dev/null || command -v whisper-cpp 2>/dev/null || return 1
}

if ! CLI="$(find_cli)"; then
  if [ "$(uname -s)" = "Darwin" ]; then
    BREW="$(command -v brew || true)"
    [ -z "$BREW" ] && [ -x /opt/homebrew/bin/brew ] && BREW=/opt/homebrew/bin/brew
    [ -z "$BREW" ] && [ -x /usr/local/bin/brew ] && BREW=/usr/local/bin/brew
    if [ -z "$BREW" ]; then
      echo "ERROR: falta Homebrew. Instálalo desde https://brew.sh y vuelve a tocar «Instalar»."
      exit 2
    fi
    echo "→ Instalando whisper-cpp con Homebrew…"
    "$BREW" install whisper-cpp
  elif command -v apt-get >/dev/null 2>&1 && apt-cache show whisper-cpp >/dev/null 2>&1; then
    echo "→ Instalando whisper-cpp con apt…"
    sudo -n apt-get install -y whisper-cpp || { echo "ERROR: hace falta permiso de administrador: sudo apt install whisper-cpp"; exit 2; }
  else
    echo "ERROR: no sé instalar whisper.cpp en este sistema. Compílalo desde github.com/ggml-org/whisper.cpp y deja whisper-cli en ${BIN_DIR}."
    exit 2
  fi
  CLI="$(find_cli)" || { echo "ERROR: whisper-cli no quedó instalado"; exit 3; }
fi
echo "→ whisper.cpp: ${CLI}"
# Enlace en la carpeta de Taki: la app de escritorio no siempre ve el PATH de Homebrew.
[ "$CLI" != "$BIN_DIR/whisper-cli" ] && ln -sf "$CLI" "$BIN_DIR/whisper-cli"

if [ ! -s "$BIN_DIR/$MODEL" ]; then
  echo "→ Descargando el modelo (~550 MB; entiende el canto mucho mejor que el «base»)…"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  curl -fL --retry 3 --progress-bar -o "$TMP/$MODEL" "$MODEL_URL"
  mv "$TMP/$MODEL" "$BIN_DIR/$MODEL"
fi
# El modelo «base» de antes ya no se usa.
rm -f "$BIN_DIR/ggml-base.bin"

echo "✓ whisper.cpp listo (modelo en ${BIN_DIR}/${MODEL})"
