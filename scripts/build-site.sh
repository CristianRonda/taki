#!/usr/bin/env bash
# Arma el sitio entero de Taki en dist-site/: la landing en /, el manual en /manual/ y la
# wiki en /wiki/. La URL pública sale de SITE_URL (sin ella, la de desarrollo).
#   bash scripts/build-site.sh
#   SITE_URL=https://taki.de-ley.com bash scripts/build-site.sh
#   SITE_ANALYTICS=1 bash scripts/build-site.sh   (con la clave de PostHog del .env)
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${CI:-}" ] && [ -z "${SITE_URL:-}" ]; then
  echo "✗ Falta SITE_URL: en CI el sitio tiene que saber su URL pública (por ejemplo https://taki.de-ley.com)." >&2
  exit 1
fi
export SITE_URL="${SITE_URL:-http://localhost:4330}"

# La clave del proyecto de PostHog para la analítica del sitio (la pública, phc_…). En la CI
# llega como PUBLIC_POSTHOG_KEY desde el secreto POSTHOG_API_KEY; en local sale de
# POSTHOG_API_KEY del entorno y, solo con SITE_ANALYTICS=1, de la línea del .env. Sin clave
# el banner de cookies sale igual, pero «Aceptar» no carga PostHog: así nada de lo que pruebas
# en tu compu llega al proyecto real. La clave nunca se imprime.
if [ -z "${PUBLIC_POSTHOG_KEY:-}" ]; then
  PUBLIC_POSTHOG_KEY="${POSTHOG_API_KEY:-}"
  if [ -z "$PUBLIC_POSTHOG_KEY" ] && [ "${SITE_ANALYTICS:-}" = 1 ] && [ -f .env ]; then
    PUBLIC_POSTHOG_KEY="$( (grep '^POSTHOG_API_KEY=' .env || true) | head -n 1 | cut -d= -f2- | tr -d "\r\"'")"
  fi
fi
export PUBLIC_POSTHOG_KEY
echo "Analítica del sitio: $([ -n "$PUBLIC_POSTHOG_KEY" ] && echo "con clave" || echo "sin clave (Aceptar no carga PostHog)")"

bun run tokens
bun run --cwd apps/site build
bun run --cwd apps/manual build
bun run --cwd apps/wiki build

rm -rf dist-site
cp -R apps/site/dist dist-site
cp -R apps/manual/dist dist-site/manual
cp -R apps/wiki/dist dist-site/wiki

# /llms.txt es el de la landing (apps/site/src/lib/llms.ts); /llms-full.txt une el completo del
# manual y el de la wiki, cada uno bajo su encabezado, para darle todo a un agente de una vez.
{
  printf '# Taki: el manual y la wiki completos\n\n'
  printf '> Toda la documentación de Taki, karaoke para la casa, en un archivo. Resumen: %s/llms.txt\n\n' "${SITE_URL%/}"
  printf '%s\n\n' '---' '# Parte 1: el manual de usuario' "Fuente: ${SITE_URL%/}/manual/llms-full.txt" '---'
  cat dist-site/manual/llms-full.txt
  printf '\n'
  printf '%s\n\n' '---' '# Parte 2: la wiki técnica' "Fuente: ${SITE_URL%/}/wiki/llms-full.txt" '---'
  cat dist-site/wiki/llms-full.txt
} > dist-site/llms-full.txt

bun scripts/check-site-links.ts dist-site
echo "✓ Sitio listo en dist-site/ para $SITE_URL"
