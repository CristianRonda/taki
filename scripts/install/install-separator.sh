#!/usr/bin/env bash
# Instala la separación de voz con IA (audio-separator + modelo Mel-Band RoFormer)
# para que la pista sin voz salga limpia y la guía de tono siga solo a la voz.
# Usa uv para traer su propio Python (no toca el del sistema). Baja ~1–2 GB.
set -euo pipefail

BIN_DIR="${TAKI_BIN_DIR:-$HOME/.taki/bin}"
SEP_DIR="$BIN_DIR/separator"
MODEL="${TAKI_SEPARATOR_MODEL:-vocals_mel_band_roformer.ckpt}"

echo "→ Carpeta destino: ${SEP_DIR}"
mkdir -p "$SEP_DIR/models"

# 1. uv (gestor de Python): el del sistema si hay, si no uno propio en la carpeta de Taki.
UV="$(command -v uv || true)"
[ -z "$UV" ] && [ -x "$SEP_DIR/uv/uv" ] && UV="$SEP_DIR/uv/uv"
if [ -z "$UV" ]; then
  echo "→ Instalando uv…"
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$SEP_DIR/uv" UV_NO_MODIFY_PATH=1 sh
  UV="$SEP_DIR/uv/uv"
fi
[ -x "$UV" ] || { echo "ERROR: no se pudo instalar uv"; exit 2; }
echo "→ uv: ${UV}"

# 2. audio-separator con su propio Python (3.11), todo dentro de la carpeta de Taki.
export UV_TOOL_DIR="$SEP_DIR/tools" UV_TOOL_BIN_DIR="$SEP_DIR" UV_PYTHON_INSTALL_DIR="$SEP_DIR/python"
EXTRA="cpu"
if [ "$(uname -s)" = "Linux" ] && command -v nvidia-smi >/dev/null 2>&1; then EXTRA="gpu"; fi
echo "→ Instalando audio-separator[${EXTRA}] (puede tardar unos minutos)…"
"$UV" tool install --force --python 3.11 "audio-separator[${EXTRA}]"
CLI="$SEP_DIR/audio-separator"
[ -x "$CLI" ] || { echo "ERROR: audio-separator no quedó instalado"; exit 3; }

# 3. El modelo de voz.
echo "→ Descargando el modelo ${MODEL}…"
"$CLI" --download_model_only --model_filename "$MODEL" --model_file_dir "$SEP_DIR/models"
echo "$MODEL" > "$SEP_DIR/model.txt"

# 4. Reconocer voces (quién canta cada línea en canciones con varios artistas):
#    SpeechBrain + modelo ECAPA (~80 MB), en el mismo Python.
echo "→ Instalando el reconocedor de voces…"
PY="$SEP_DIR/tools/audio-separator/bin/python"
"$UV" pip install --python "$PY" speechbrain soundfile
HF_HOME="$SEP_DIR/hf" "$PY" -I -c "from speechbrain.inference.speaker import EncoderClassifier as E; from speechbrain.utils.fetching import LocalStrategy as L; E.from_hparams(source='speechbrain/spkrec-ecapa-voxceleb', savedir='$SEP_DIR/models/ecapa', run_opts={'device': 'cpu'}, local_strategy=L.COPY)"
touch "$SEP_DIR/voices.ok"

echo "✓ Separación de voz lista (${CLI}, modelo ${MODEL})"
