#!/usr/bin/env bash
# Instala la separación de voz con IA (audio-separator + modelo Mel-Band RoFormer)
# para que la pista sin voz salga limpia y la guía de tono siga solo a la voz.
# Usa uv para traer su propio Python (no toca el del sistema). Baja ~1–2 GB.
set -euo pipefail

BIN_DIR="${TAKI_BIN_DIR:-$HOME/.taki/bin}"
SEP_DIR="$BIN_DIR/separator"
MODEL="${TAKI_SEPARATOR_MODEL:-vocals_mel_band_roformer.ckpt}"

# audio-separator usa ffmpeg (el que instala el Doctor en la carpeta de Taki, o uno del sistema).
export PATH="$BIN_DIR:$PATH"
command -v ffmpeg >/dev/null 2>&1 || { echo "ERROR: falta ffmpeg. Instálalo primero desde el Doctor («ffmpeg») y vuelve a intentar."; exit 6; }

echo "→ Carpeta destino: ${SEP_DIR}"
mkdir -p "$SEP_DIR/models"

# Nombre del paquete de pip para un módulo que falta (casi siempre es el mismo).
pip_name() {
  case "$1" in
    yaml) echo pyyaml ;; PIL) echo pillow ;; sklearn) echo scikit-learn ;; cv2) echo opencv-python ;;
    *) echo "$1" ;;
  esac
}

# Corre "$@" y, si falla porque a Python le falta un módulo (una versión nueva que se
# olvidó de declararlo, como audio-separator 0.49.2 con `packaging`), lo instala en el
# Python de audio-separator y vuelve a probar. Así el arreglo es solo y sirve también
# para el próximo módulo olvidado.
heal() {
  local out mod
  for _ in 1 2 3 4 5 6; do
    if out=$("$@" 2>&1); then return 0; fi
    mod=$(printf '%s\n' "$out" | sed -n "s/.*No module named '\([^'.]*\).*/\1/p" | tail -1)
    if [ -z "$mod" ]; then printf '%s\n' "$out" | tail -20; return 1; fi
    echo "→ Faltaba el módulo de Python «${mod}»: instalándolo…"
    "$UV" pip install --python "$PY" "$(pip_name "$mod")"
  done
  printf '%s\n' "$out" | tail -20
  return 1
}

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
# `--with packaging`: audio-separator 0.49.2 lo importa sin declararlo y sin él no abre.
"$UV" tool install --force --python 3.11 --with packaging "audio-separator[${EXTRA}]"
CLI="$SEP_DIR/audio-separator"
PY="$SEP_DIR/tools/audio-separator/bin/python"
[ -x "$CLI" ] || { echo "ERROR: audio-separator no quedó instalado"; exit 3; }
heal "$PY" -I -c "from audio_separator.separator import Separator" || { echo "ERROR: audio-separator quedó instalado pero no abre"; exit 3; }

# 3. El modelo de voz.
echo "→ Descargando el modelo ${MODEL}…"
"$CLI" --download_model_only --model_filename "$MODEL" --model_file_dir "$SEP_DIR/models"
echo "$MODEL" > "$SEP_DIR/model.txt"

# 4. Reconocer voces (quién canta cada línea en canciones con varios artistas):
#    SpeechBrain + modelo ECAPA (~80 MB), en el mismo Python.
echo "→ Instalando el reconocedor de voces…"
"$UV" pip install --python "$PY" speechbrain soundfile
heal "$PY" -I -c "import speechbrain.inference.speaker, soundfile" || { echo "ERROR: el reconocedor de voces no abre"; exit 5; }
HF_HOME="$SEP_DIR/hf" "$PY" -I -c "from speechbrain.inference.speaker import EncoderClassifier as E; from speechbrain.utils.fetching import LocalStrategy as L; E.from_hparams(source='speechbrain/spkrec-ecapa-voxceleb', savedir='$SEP_DIR/models/ecapa', run_opts={'device': 'cpu'}, local_strategy=L.COPY)"
touch "$SEP_DIR/voices.ok"

echo "✓ Separación de voz lista (${CLI}, modelo ${MODEL})"
