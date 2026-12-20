#!/usr/bin/env bash
# Arma el reporte de debug desde la terminal y (en Mac) lo deja copiado.
# Sirve aunque la página de Debug no cargue o el servidor esté caído:
# en ese caso lee los logs directamente del disco.
#   bash scripts/report.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export TAKI_DATA_DIR="${TAKI_DATA_DIR:-$PWD/.data}"
OUT="$TAKI_DATA_DIR/reporte-$(date +%Y%m%d-%H%M%S).md"
mkdir -p "$TAKI_DATA_DIR"
cargo run -q -p taki-server -- report > "$OUT"
# Lo que pasó en la terminal de dev.sh (si existe).
if [ -f "$TAKI_DATA_DIR/dev-server.out" ]; then
  { echo; echo "## Salida de la terminal del servidor (últimas 80 líneas)"; echo '```'; tail -n 80 "$TAKI_DATA_DIR/dev-server.out" | sed 's/\x1b\[[0-9;]*m//g'; echo '```'; } >> "$OUT"
fi
if command -v pbcopy >/dev/null; then pbcopy < "$OUT" && echo "✓ Reporte copiado. Pégalo en el chat."; fi
echo "Guardado en: $OUT"
