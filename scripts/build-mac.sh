#!/usr/bin/env bash
# Build local de la app de Mac (.dmg) firmada con el certificado propio de Taki, el
# mismo que usa el release. Así macOS reconoce a Taki entre versiones y el «Permitir
# siempre» del llavero (la key de Groq) no se vuelve a pedir al actualizar.
#
# El certificado vive fuera del repo, en ~/.taki-firma (taki-firma.p12, p12-password.txt
# y cert.pem). La primera vez, macOS tiene que confiar en él para firmar (pide tu clave):
#   security add-trusted-cert -r trustRoot -p codeSign -k ~/Library/Keychains/login.keychain-db ~/.taki-firma/cert.pem
set -euo pipefail
cd "$(dirname "$0")/.."

D="${TAKI_FIRMA_DIR:-$HOME/.taki-firma}"
for f in taki-firma.p12 p12-password.txt cert.pem; do
  [ -f "$D/$f" ] || { echo "✗ Falta $D/$f (el certificado de Taki)."; exit 1; }
done
if ! security verify-cert -c "$D/cert.pem" -p codeSign >/dev/null 2>&1; then
  echo "✗ macOS todavía no confía en el certificado de Taki para firmar. Corre una vez (pide tu clave):"
  echo "  security add-trusted-cert -r trustRoot -p codeSign -k ~/Library/Keychains/login.keychain-db $D/cert.pem"
  exit 1
fi

# Tauri solo encuentra la identidad si está en un llavero de la lista de búsqueda (con
# APPLE_CERTIFICATE no la resuelve): se usa un llavero temporal, igual que en el release,
# y al terminar se saca de la lista y se borra.
KC="$HOME/Library/Keychains/taki-firma-build.keychain-db"
KP="$(openssl rand -hex 16)"
OLD="$(security list-keychains -d user | tr -d '"' | xargs)"
cleanup() {
  # shellcheck disable=SC2086
  security list-keychains -d user -s $OLD
  security delete-keychain "$KC" 2>/dev/null || true
}
security delete-keychain "$KC" 2>/dev/null || true
security create-keychain -p "$KP" "$KC"
trap cleanup EXIT
security set-keychain-settings -lut 3600 "$KC"
security unlock-keychain -p "$KP" "$KC"
security import "$D/taki-firma.p12" -k "$KC" -P "$(cat "$D/p12-password.txt")" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KP" "$KC" >/dev/null
# shellcheck disable=SC2086
security list-keychains -d user -s "$KC" $OLD
(cd apps/desktop && APPLE_SIGNING_IDENTITY="Taki Self-Signed" bun run build -- --bundles app,dmg "$@")

APP=apps/desktop/src-tauri/target/release/bundle/macos/Taki.app
[ -d "$APP" ] || APP=$(ls -d apps/desktop/src-tauri/target/*/release/bundle/macos/Taki.app | head -1)
echo "→ Firma: $(codesign -dr - "$APP" 2>&1 | tail -1)"
ls apps/desktop/src-tauri/target/release/bundle/dmg/*.dmg 2>/dev/null || ls apps/desktop/src-tauri/target/*/release/bundle/dmg/*.dmg
