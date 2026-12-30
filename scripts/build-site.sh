#!/usr/bin/env bash
# Arma el sitio entero de Taki en dist-site/: la landing en /, el manual en /manual/ y la
# wiki en /wiki/. La URL pública sale de SITE_URL (sin ella, la de desarrollo).
#   bash scripts/build-site.sh
#   SITE_URL=https://taki.de-ley.com bash scripts/build-site.sh
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${CI:-}" ] && [ -z "${SITE_URL:-}" ]; then
  echo "✗ Falta SITE_URL: en CI el sitio tiene que saber su URL pública (por ejemplo https://taki.de-ley.com)." >&2
  exit 1
fi
export SITE_URL="${SITE_URL:-http://localhost:4330}"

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
