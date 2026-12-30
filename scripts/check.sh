#!/usr/bin/env bash
# Revisa que TODO esté bien antes de subir cambios o armar una versión.
#   bash scripts/check.sh           # todo, incluida la prueba de punta a punta
#   bash scripts/check.sh --quick   # sin la prueba en navegador (más rápido)
#   bash scripts/check.sh --all     # todo, aunque no haya cambiado (la CI siempre lo hace)
#   bash scripts/check.sh --since main   # mira lo que cambió desde main, no solo lo sin commitear
# Sin --all, revisa solo lo que tocan los cambios sin commitear (scripts/check-scope.ts):
# si solo cambió la landing, no corre Rust ni la prueba de la app, que tarda minutos.
set -uo pipefail
cd "$(dirname "$0")/.."

QUICK=0; ALL=0; SINCE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --quick) QUICK=1 ;;
    --all) ALL=1 ;;
    --since) SINCE="${2:?--since necesita una rama o un commit}"; shift ;;
    *) echo "No conozco la opción $1"; exit 2 ;;
  esac
  shift
done
[ -n "${CI:-}" ] && ALL=1
RESULTS=(); FAILED=0

changed_files() {
  [ -n "$SINCE" ] && git diff --name-only "$SINCE"...HEAD
  git diff --name-only HEAD
  git ls-files --others --exclude-standard
}

APP=1; SITE=1
if [ $ALL = 0 ]; then
  FILES=$(changed_files | sort -u)
  if [ -z "$FILES" ]; then
    echo "No hay cambios sin commitear: reviso todo (usa --since main para mirar la rama)."
  else
    eval "$(printf "%s\n" "$FILES" | bun scripts/check-scope.ts)"
    printf "\033[1mAlcance:\033[0m app %s · sitio %s (--all para revisar todo)\n" \
      "$([ $APP = 1 ] && echo sí || echo no)" "$([ $SITE = 1 ] && echo sí || echo no)"
  fi
fi

skip() { RESULTS+=("⏭️  $1 (no cambió)"); }

step() {
  local name="$1"; shift
  local t0=$SECONDS
  printf "\n\033[1m▶ %s\033[0m\n" "$name"
  if "$@"; then RESULTS+=("✅ $name ($((SECONDS - t0)) s)")
  else RESULTS+=("❌ $name ($((SECONDS - t0)) s)"); FAILED=1; fi
}

if [ $APP = 1 ]; then
  step "Formato Rust (cargo fmt)"        cargo fmt --all --check
  step "Lint Rust (clippy)"              cargo clippy --workspace --all-targets --quiet -- -D warnings
  step "Tests Rust"                      cargo test --workspace --quiet
  step "Tipos TS generados al día"       bash -c 'git diff --quiet -- packages/protocol/src/generated || { echo "Los tipos cambiaron: commitea packages/protocol/src/generated"; git diff --stat -- packages/protocol/src/generated; exit 1; }'
else
  skip "Rust y tipos generados"
fi
step "Dependencias JS"                 bun install --frozen-lockfile
JS_TESTS=(packages scripts); PRETTIER=("packages/**/*.ts" "scripts/*.ts")
[ $APP = 1 ] && JS_TESTS+=(apps/web/src) && PRETTIER+=("apps/web/src/**/*.{ts,tsx,css}" "apps/web/e2e/*.ts" "apps/web/*.ts")
[ $SITE = 1 ] && JS_TESTS+=(apps/site/src) && PRETTIER+=("apps/site/src/**/*.{ts,css}" "apps/site/e2e/*.ts" "apps/site/*.ts")
step "Tests JS (bun test)"             bun test "${JS_TESTS[@]}"
step "Formato JS (prettier)"           npx prettier --check "${PRETTIER[@]}" --log-level warn
if [ $APP = 1 ]; then
  step "Typecheck + build de la web"     bun run --cwd apps/web build
  step "Doctor (modo demo)"              cargo run --quiet -p taki-server -- doctor --demo --port 7799
else
  skip "Build de la web y Doctor"
fi
if [ $SITE = 1 ]; then
  step "Typecheck del sitio"             bun run --cwd apps/site typecheck
  step "Build del sitio (landing, manual y wiki)" bash scripts/build-site.sh
  SITE_BUILD_OK=$([[ "${RESULTS[${#RESULTS[@]}-1]}" == ✅* ]] && echo 1 || echo 0)
  if [ "$SITE_BUILD_OK" = 1 ]; then step "Peso del sitio (clips, música y JS)" bun scripts/check-site-budget.ts dist-site; fi
else
  skip "Sitio (typecheck, build y peso)"; SITE_BUILD_OK=0
fi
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
  if [ $APP = 1 ]; then
    step "Prueba de punta a punta (TV + 3 celulares)" bash -c 'cd apps/web && ./node_modules/.bin/playwright test --trace off'
  else
    skip "Prueba de punta a punta (TV + 3 celulares)"
  fi
  if [ $SITE = 0 ]; then
    skip "Prueba del sitio (escritorio y celular)"
  elif [ "$SITE_BUILD_OK" = 1 ]; then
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
