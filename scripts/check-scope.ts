// Decide qué partes revisa `scripts/check.sh` según los archivos que cambiaron, para no
// correr la prueba de punta a punta de la app (minutos) cuando solo se tocó la landing.
// Ante la duda corre todo: un archivo que no sabemos clasificar cuenta para la app y el sitio.
//   git diff --name-only | bun scripts/check-scope.ts   →   APP=1 SITE=0

export type Scope = { app: boolean; site: boolean };

// Solo los ve el sitio público (landing, manual y wiki; la wiki publica docs/).
const SITE_ONLY = [
  /^apps\/site\//,
  /^apps\/manual\//,
  /^apps\/wiki\//,
  /^packages\/site-kit\//,
  /^docs\//,
  /^scripts\/build-site\.sh$/,
  /^scripts\/serve-site\.ts$/,
  /^scripts\/check-site-[\w-]+\.ts$/,
];

// Los usan las dos cosas: si cambian, se revisa todo.
const SHARED = [
  /^packages\/design-tokens\//,
  /^package\.json$/,
  /^bun\.lock$/,
  /^tsconfig[\w.]*\.json$/,
  /^\.prettierrc/,
  /^scripts\/check(-scope(\.test)?\.ts|\.sh)$/,
];

// Texto que ninguna prueba lee (README, CHANGELOG, licencias…): no obliga a nada.
const NEUTRAL = [
  /^[^/]+\.md$/,
  /^marketing\//,
  /tsconfig\.tsbuildinfo$/,
  /^\.github\/(ISSUE_TEMPLATE|PULL_REQUEST_TEMPLATE)/,
  /^\.gitignore$/,
];

export function scopeOf(files: string[]): Scope {
  const scope: Scope = { app: false, site: false };
  for (const file of files.map((f) => f.trim()).filter(Boolean)) {
    if (SHARED.some((re) => re.test(file))) return { app: true, site: true };
    if (NEUTRAL.some((re) => re.test(file))) continue;
    if (SITE_ONLY.some((re) => re.test(file))) scope.site = true;
    else scope.app = true;
  }
  return scope;
}

if (import.meta.main) {
  const files = (await Bun.stdin.text()).split("\n");
  const { app, site } = scopeOf(files);
  console.log(`APP=${app ? 1 : 0} SITE=${site ? 1 : 0}`);
}
