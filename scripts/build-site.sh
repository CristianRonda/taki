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

bun scripts/check-site-links.ts dist-site
echo "✓ Sitio listo en dist-site/ para $SITE_URL"
