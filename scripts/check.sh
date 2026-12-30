#!/usr/bin/env bash
# Revisa que TODO esté bien antes de subir cambios o armar una versión.
#   bash scripts/check.sh           # todo, incluida la prueba de punta a punta
#   bash scripts/check.sh --quick   # sin la prueba en navegador (más rápido)
set -uo pipefail
cd "$(dirname "$0")/.."

QUICK=0; [ "${1:-}" = "--quick" ] && QUICK=1
RESULTS=(); FAILED=0

step() {
  local name="$1"; shift
  local t0=$SECONDS
  printf "\n\033[1m▶ %s\033[0m\n" "$name"
  if "$@"; then RESULTS+=("✅ $name ($((SECONDS - t0)) s)")
  else RESULTS+=("❌ $name ($((SECONDS - t0)) s)"); FAILED=1; fi
}

step "Formato Rust (cargo fmt)"        cargo fmt --all --check
step "Lint Rust (clippy)"              cargo clippy --workspace --all-targets --quiet -- -D warnings
step "Tests Rust"                      cargo test --workspace --quiet
step "Tipos TS generados al día"       bash -c 'git diff --quiet -- packages/protocol/src/generated || { echo "Los tipos cambiaron: commitea packages/protocol/src/generated"; git diff --stat -- packages/protocol/src/generated; exit 1; }'
step "Dependencias JS"                 bun install --frozen-lockfile
step "Tests JS (bun test)"             bun test packages apps/web/src apps/site/src
step "Formato JS (prettier)"           npx prettier --check "apps/web/src/**/*.{ts,tsx,css}" "apps/web/e2e/*.ts" "apps/web/*.ts" "packages/**/*.ts" "apps/site/src/**/*.{ts,css}" "apps/site/e2e/*.ts" "apps/site/*.ts" "scripts/*.ts" --log-level warn
step "Typecheck + build de la web"     bun run --cwd apps/web build
step "Doctor (modo demo)"              cargo run --quiet -p taki-server -- doctor --demo --port 7799
step "Typecheck del sitio"             bun run --cwd apps/site typecheck
step "Build del sitio (landing, manual y wiki)" bash scripts/build-site.sh
SITE_BUILD_OK=$([[ "${RESULTS[${#RESULTS[@]}-1]}" == ✅* ]] && echo 1 || echo 0)
if [ "$SITE_BUILD_OK" = 1 ]; then step "Peso del sitio (clips, música y JS)" bun scripts/check-site-budget.ts dist-site; fi
# Una corrida de la prueba del sitio que se colgó puede dejar su servidor vivo en 4341, y
# la siguiente falla porque el puerto está ocupado. Se mata solo si es un serve-site en
# ese puerto (el 4340 es la vista del dueño y no se toca).
free_site_test_port() {
  local pid
  for pid in $(lsof -ti tcp:4341 -sTCP:LISTEN 2>/dev/null); do
    if ps -o command= -p "$pid" | grep -q "serve-site.ts dist-site 4341"; then
      echo "Quedó un serve-site viejo en 4341 (pid $pid): se cierra."
      kill "$pid"
    fi
  done
}

if [ $QUICK = 0 ]; then
  step "Prueba de punta a punta (TV + 3 celulares)" bash -c 'cd apps/web && ./node_modules/.bin/playwright test --trace off'
  if [ "$SITE_BUILD_OK" = 1 ]; then
    free_site_test_port
    step "Prueba del sitio (escritorio y celular)" bash -c 'cd apps/site && ./node_modules/.bin/playwright test --trace off'
  else
    RESULTS+=("❌ Prueba del sitio (escritorio y celular) (se saltó: falló el build del sitio)"); FAILED=1
  fi
fi

printf "\n\033[1mResumen\033[0m\n"
printf "  %s\n" "${RESULTS[@]}"
[ $FAILED = 0 ] && printf "\n  Todo bien ✓\n" || printf "\n  Hay cosas que arreglar ✗\n"
exit $FAILED
