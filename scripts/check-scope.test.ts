import { describe, expect, test } from "bun:test";
import { scopeOf } from "./check-scope";

describe("scopeOf", () => {
  test("si solo cambia la landing, no se revisa la app", () => {
    expect(scopeOf(["apps/site/src/lib/music.ts", "apps/site/e2e/music.spec.ts"])).toEqual({ app: false, site: true });
  });

  test("el manual, la wiki y docs/ cuentan como sitio", () => {
    expect(scopeOf(["apps/manual/src/content/docs/index.mdx", "docs/ARCHITECTURE.md", "packages/site-kit/src/links.ts"])).toEqual({
      app: false,
      site: true,
    });
  });

  test("si solo cambia la app, no se revisa el sitio", () => {
    expect(scopeOf(["crates/taki-core/src/room.rs", "apps/web/src/tv/Tv.tsx"])).toEqual({ app: true, site: false });
  });

  test("los tokens, las dependencias y el propio check obligan a revisar todo", () => {
    for (const file of ["packages/design-tokens/tokens.json", "bun.lock", "package.json", "scripts/check.sh"]) {
      expect(scopeOf([file])).toEqual({ app: true, site: true });
    }
  });

  test("un archivo desconocido cuenta como app, por si acaso", () => {
    expect(scopeOf(["scripts/install/install.sh"])).toEqual({ app: true, site: false });
  });

  test("README y CHANGELOG solos no obligan a nada", () => {
    expect(scopeOf(["README.md", "CHANGELOG.md", ""])).toEqual({ app: false, site: false });
  });
});
