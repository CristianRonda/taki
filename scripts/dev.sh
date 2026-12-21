#!/usr/bin/env bash
# Desarrollo: servidor Rust (7777) + Vite con recarga en caliente (5173).
#   bash scripts/dev.sh          # con YouTube de verdad
#   bash scripts/dev.sh --demo   # canciones inventadas, sin internet
# Abre http://localhost:7777/tv (o :5173 para ver cambios de la web al instante).
# Si algo falla: bash scripts/report.sh  (copia el reporte en Mac).
set -uo pipefail
cd "$(dirname "$0")/.."
DEMO=""; [ "${1:-}" = "--demo" ] && DEMO="1"
export TAKI_DATA_DIR="${TAKI_DATA_DIR:-$PWD/.data}"
mkdir -p "$TAKI_DATA_DIR"
OUT="$TAKI_DATA_DIR/dev-server.out"
trap 'kill 0 2>/dev/null' EXIT

echo "→ Compilando y arrancando el servidor (la primera vez tarda unos minutos)…"
# La salida va a la pantalla y también a un archivo (lo usa scripts/report.sh).
TAKI_DEMO="$DEMO" cargo run -p taki-server -- serve --port 7777 2>&1 | tee "$OUT" &

# Esperar a que el servidor responda antes de abrir Vite.
for i in $(seq 1 600); do
  if curl -fs http://localhost:7777/api/health >/dev/null 2>&1; then break; fi
  if ! pgrep -f "taki-server -- serve|target/debug/taki serve" >/dev/null && [ "$i" -gt 5 ]; then
    echo; echo "✗ El servidor de Taki no arrancó. Mira el error arriba o corre: bash scripts/report.sh"; exit 1
  fi
  sleep 1
done
curl -fs http://localhost:7777/api/health >/dev/null || { echo "✗ El servidor no respondió en 10 minutos."; exit 1; }

bun run --cwd apps/web dev > "$TAKI_DATA_DIR/vite.out" 2>&1 &
echo
echo "  ✓ Taki listo"
echo "    TV:          http://localhost:7777/tv"
echo "    Debug:       http://localhost:7777/debug"
echo "    Web en vivo: http://localhost:5173/tv  (recarga al editar apps/web)"
echo

# Si el servidor se cae, avisar en vez de quedarse callado. Solo se corta si el
# proceso murió de verdad: si está lento (la compu sin memoria, la IA separando
# una voz), se avisa y se sigue esperando, sin matar la noche.
SLOW=0
while true; do
  if ! pgrep -f "taki-server -- serve|target/debug/taki serve" >/dev/null; then
    echo; echo "✗ El servidor de Taki se cerró. Corre: bash scripts/report.sh  y pégame el resultado."
    exit 1
  fi
  if curl -fs -m 10 http://localhost:7777/api/health >/dev/null 2>&1; then
    [ $SLOW -ge 3 ] && echo "✓ El servidor volvió a responder."
    SLOW=0
  else
    SLOW=$((SLOW + 1))
    [ $SLOW -eq 3 ] && echo "⚠ El servidor está tardando en responder (¿la compu está sin memoria?). Sigo esperando…"
  fi
  sleep 3
done
