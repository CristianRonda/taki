#!/usr/bin/env bash
# Pasa las tomas crudas de scripts/takes/ a WebM (VP9), MP4 (H.264) y un póster AVIF
# en public/clips/. Sin audio, a 30 fps. Falla si algún video pasa de 600 KB.
# Uso: bash scripts/encode-clips.sh [nombre…]   (después de node scripts/clips.mjs; sin nombres, todos)
set -euo pipefail

cd "$(dirname "$0")/.."
RAW=scripts/takes
OUT=public/clips
MAX_KB=600
mkdir -p "$OUT"

# (El celular va a 406 y no 405: H.264 pide ancho par.)
# nombre  inicio(s)  duración(s)  ancho  CRF-webm  CRF-mp4  fundido(1=sí)
# Los cortes se eligen donde la toma ya está en lo bueno. El fundido a negro de
# 0,3 s al inicio y al final es para que el loop no salte donde el primer y el
# último cuadro son distintos (las tomas con movimiento).
CUTS=(
  "tv-welcome  0.5  4.0  1280  38  28  0"
  "phone-join  0.3  4.2   406  38  28  1"
  "phone-add   0.4  4.9   406  38  28  1"
  "tv-sing     2.6  7.0  1280  38  28  1"
)

fail=0
for row in "${CUTS[@]}"; do
  read -r name ss dur width crf_webm crf_mp4 fade <<<"$row"
  if (( $# )) && [[ " $* " != *" $name "* ]]; then continue; fi
  src="$RAW/$name.mp4"
  [[ -f "$src" ]] || { echo "Falta $src: corre primero node scripts/clips.mjs" >&2; exit 1; }
  vf="scale=${width}:-2:flags=lanczos,fps=30"
  if [[ "$fade" == 1 ]]; then
    vf="$vf,fade=t=in:st=0:d=0.3,fade=t=out:st=$(awk "BEGIN{print $dur-0.3}"):d=0.3"
  fi

  ffmpeg -y -loglevel error -ss "$ss" -t "$dur" -i "$src" -an -vf "$vf" \
    -c:v libvpx-vp9 -b:v 0 -crf "$crf_webm" -row-mt 1 -deadline good "$OUT/$name.webm"
  ffmpeg -y -loglevel error -ss "$ss" -t "$dur" -i "$src" -an -vf "$vf" \
    -c:v libx264 -crf "$crf_mp4" -preset slow -pix_fmt yuv420p -movflags +faststart "$OUT/$name.mp4"

  # Póster: un cuadro bueno de la toma (sin fundido), a 1 s del corte.
  png="$(mktemp -t "taki-$name").png"
  ffmpeg -y -loglevel error -ss "$(awk "BEGIN{print $ss+1}")" -i "$src" -frames:v 1 \
    -vf "scale=${width}:-2:flags=lanczos" "$png"
  avifenc -q 55 "$png" "$OUT/$name.avif" >/dev/null
  rm -f "$png"
done

echo
for f in "$OUT"/*; do
  kb=$(( ($(stat -f%z "$f" 2>/dev/null || stat -c%s "$f") + 1023) / 1024 ))
  printf '%6d KB  %s\n' "$kb" "$f"
  case "$f" in
    *.webm | *.mp4)
      if (( kb > MAX_KB )); then echo "  ^ pasa de ${MAX_KB} KB: sube el CRF de este clip en la tabla" >&2; fail=1; fi
      ;;
  esac
done
exit $fail
