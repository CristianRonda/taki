# Fase 2a — Base del sitio · plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un solo sitio estático en `dist-site/` con la landing en `/` (todavía básica), el manual en `/manual/` y la wiki en `/wiki/`, sin enlaces rotos, probado en `check.sh`.

**Architecture:** `apps/site` es un proyecto Astro nuevo para la landing. `apps/manual` y `apps/wiki` (Starlight) se publican con `base: "/manual"` y `base: "/wiki"`; un plugin rehype compartido (`packages/site-kit`) pone la base a los enlaces escritos en Markdown. `scripts/build-site.sh` arma los tres y los une; `scripts/check-site-links.ts` revisa que todo enlace interno exista; `scripts/serve-site.ts` sirve `dist-site/` como lo hará Cloudflare, para las pruebas.

**Tech Stack:** Astro 5.18.2, Starlight 0.37.7, Bun 1.3 (tests y scripts), Playwright 1.63.0, `@taki/design-tokens`.

Spec: `docs/superpowers/specs/2026-12-29-landing-open-source-design.md` (Fase 2, «Estructura del monorepo»).

## Global Constraints

- Todo va en la rama `abrir-repo`. **Sin merge a `main` ni push**: el dueño hará un solo merge al final de todas las fases.
- URL del sitio desde **una sola variable `SITE_URL`** (por defecto `http://localhost:4330`), usada por los tres proyectos.
- Rutas: landing `/`, manual `/manual/`, wiki `/wiki/`. Salida unida: `dist-site/` (ya está en `.gitignore`).
- Colores y tipografía **solo** desde `packages/design-tokens` (`var(--…)`, o `color`/`fonts` de `@taki/design-tokens` en TS); nunca un hex suelto en CSS.
- Código en inglés; comentarios, textos y commits en español ecuatoriano con tuteo (nunca voseo). Commits convencionales **sin `Co-Authored-By`**. `git add` con rutas explícitas; nunca `marketing/`.
- Respeta `prefers-reduced-motion` en cualquier animación.
- Lógica pura con test `*.test.ts` (`bun test`).
- Versiones fijas iguales a las del repo: `astro` 5.18.2, `@astrojs/starlight` 0.37.7, `typescript` 5.9.3, `@playwright/test` 1.63.0.

---

### Task 1: `packages/site-kit` — base en los enlaces y revisor de enlaces

**Files:**
- Create: `packages/site-kit/package.json`
- Create: `packages/site-kit/src/rehype-base-links.ts`, `packages/site-kit/src/rehype-base-links.test.ts`
- Create: `packages/site-kit/src/resolve.ts`, `packages/site-kit/src/resolve.test.ts`
- Create: `packages/site-kit/src/links.ts`, `packages/site-kit/src/links.test.ts`

**Interfaces:**
- Produces:
  - `withBase(url: string, base: string): string` y `rehypeBaseLinks(options: { base: string })` desde `@taki/site-kit/rehype-base-links`.
  - `resolvePath(urlPath: string, has: (file: string) => boolean): string | null` desde `@taki/site-kit/resolve`: el archivo (relativo a la raíz del sitio, sin `/` inicial) que sirve esa ruta, o `null`.
  - `internalLinks(html: string): string[]` y `findBrokenLinks(pages: Map<string, string>, has: (file: string) => boolean): { page: string; link: string }[]` desde `@taki/site-kit/links`.

- [ ] **Step 1: `package.json`**

```json
{
  "name": "@taki/site-kit",
  "version": "0.2.8",
  "private": true,
  "description": "Piezas compartidas por la landing, el manual y la wiki: enlaces con la ruta base y revisión de enlaces.",
  "type": "module",
  "exports": {
    "./rehype-base-links": "./src/rehype-base-links.ts",
    "./resolve": "./src/resolve.ts",
    "./links": "./src/links.ts"
  }
}
```

- [ ] **Step 2: Tests que fallan**

`packages/site-kit/src/rehype-base-links.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { rehypeBaseLinks, withBase } from "./rehype-base-links";

describe("withBase", () => {
  test("pone la base a las rutas que empiezan con /", () => {
    expect(withBase("/celular/agregar/", "/manual")).toBe("/manual/celular/agregar/");
    expect(withBase("/empezar/ser-el-anfitrion/#armar-la-noche", "/manual")).toBe("/manual/empezar/ser-el-anfitrion/#armar-la-noche");
    expect(withBase("/", "/wiki")).toBe("/wiki/");
  });
  test("no toca lo que ya tiene la base, lo externo ni lo relativo", () => {
    expect(withBase("/manual/tv/atajos/", "/manual")).toBe("/manual/tv/atajos/");
    expect(withBase("/manual", "/manual")).toBe("/manual");
    expect(withBase("//cdn.example.com/x.js", "/manual")).toBe("//cdn.example.com/x.js");
    expect(withBase("https://github.com/CristianRonda/taki", "/manual")).toBe("https://github.com/CristianRonda/taki");
    expect(withBase("#arriba", "/manual")).toBe("#arriba");
    expect(withBase("../otra/", "/manual")).toBe("../otra/");
    expect(withBase("mailto:taki@de-ley.com", "/manual")).toBe("mailto:taki@de-ley.com");
  });
  test("una base vacía o con / al final funciona igual", () => {
    expect(withBase("/x/", "")).toBe("/x/");
    expect(withBase("/x/", "/wiki/")).toBe("/wiki/x/");
  });
  test("no confunde una ruta que solo empieza parecido a la base", () => {
    expect(withBase("/manualidades/", "/manual")).toBe("/manual/manualidades/");
  });
});

describe("rehypeBaseLinks", () => {
  test("cambia href y src de todo el árbol", () => {
    const tree = {
      type: "root",
      children: [
        { type: "element", tagName: "a", properties: { href: "/tv/atajos/" }, children: [] },
        {
          type: "element",
          tagName: "p",
          properties: {},
          children: [{ type: "element", tagName: "img", properties: { src: "/captura.png" }, children: [] }],
        },
        { type: "element", tagName: "a", properties: { href: "https://example.com" }, children: [] },
      ],
    };
    rehypeBaseLinks({ base: "/manual" })(tree);
    const [a, p, ext] = tree.children as { properties: Record<string, string>; children: { properties: Record<string, string> }[] }[];
    expect(a.properties.href).toBe("/manual/tv/atajos/");
    expect(p.children[0].properties.src).toBe("/manual/captura.png");
    expect(ext.properties.href).toBe("https://example.com");
  });
});
```

`packages/site-kit/src/resolve.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { resolvePath } from "./resolve";

const files = new Set(["index.html", "404.html", "manual/index.html", "manual/empezar/instalar/index.html", "como-funciona.html", "_astro/a.css", "robots.txt"]);
const has = (f: string) => files.has(f);

describe("resolvePath", () => {
  test("una carpeta sirve su index.html, con o sin / al final", () => {
    expect(resolvePath("/", has)).toBe("index.html");
    expect(resolvePath("/manual/", has)).toBe("manual/index.html");
    expect(resolvePath("/manual", has)).toBe("manual/index.html");
    expect(resolvePath("/manual/empezar/instalar/", has)).toBe("manual/empezar/instalar/index.html");
  });
  test("un archivo se sirve tal cual, y sin .html también", () => {
    expect(resolvePath("/_astro/a.css", has)).toBe("_astro/a.css");
    expect(resolvePath("/robots.txt", has)).toBe("robots.txt");
    expect(resolvePath("/como-funciona.html", has)).toBe("como-funciona.html");
    expect(resolvePath("/como-funciona", has)).toBe("como-funciona.html");
  });
  test("lo que no existe da null", () => {
    expect(resolvePath("/no-existe/", has)).toBeNull();
    expect(resolvePath("/manual/empezar/", has)).toBeNull();
  });
  test("ignora el ancla y la consulta, y decodifica la ruta", () => {
    expect(resolvePath("/manual/#arriba", has)).toBe("manual/index.html");
    expect(resolvePath("/robots.txt?v=1", has)).toBe("robots.txt");
    expect(resolvePath("/como%2Dfunciona.html", has)).toBe("como-funciona.html");
  });
  test("no deja salir de la raíz", () => {
    expect(resolvePath("/../etc/passwd", has)).toBeNull();
  });
});
```

`packages/site-kit/src/links.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { findBrokenLinks, internalLinks } from "./links";

describe("internalLinks", () => {
  test("saca href y src internos, sin los externos ni las anclas solas", () => {
    const html = `<a href="/manual/">M</a><img src="/_astro/x.png"><a href="https://github.com">G</a>
      <a href="#top">T</a><a href="mailto:taki@de-ley.com">C</a><link href="/_astro/a.css" rel="stylesheet">
      <a href="//cdn.example.com/x">X</a><a href='/wiki/'>W</a>`;
    expect(internalLinks(html).sort()).toEqual(["/_astro/a.css", "/_astro/x.png", "/manual/", "/wiki/"]);
  });
});

describe("findBrokenLinks", () => {
  test("avisa solo de los enlaces que no llevan a ningún archivo", () => {
    const files = new Set(["index.html", "manual/index.html"]);
    const pages = new Map([
      ["index.html", `<a href="/manual/">ok</a><a href="/celular/agregar/">roto</a>`],
      ["manual/index.html", `<a href="/">ok</a>`],
    ]);
    expect(findBrokenLinks(pages, (f) => files.has(f))).toEqual([{ page: "index.html", link: "/celular/agregar/" }]);
  });
});
```

- [ ] **Step 3: Verificar que fallan**

Run: `bun test packages/site-kit`
Expected: FAIL (no existen `./rehype-base-links`, `./resolve`, `./links`).

- [ ] **Step 4: Implementación**

`packages/site-kit/src/rehype-base-links.ts`:

```ts
// Starlight pone la ruta base (/manual, /wiki) en su menú y su buscador, pero no en
// los enlaces que escribimos en Markdown (`[Agregar](/celular/agregar/)`): este plugin
// se la agrega a todo href y src que empiece con una sola /.

interface Element {
  type: "element";
  tagName: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}
type Node = Element | { type: string; children?: Node[] };

export function withBase(url: string, base: string): string {
  const root = base.replace(/\/+$/, "");
  if (!root || !url.startsWith("/") || url.startsWith("//")) return url;
  if (url === root || /^[/#?]/.test(url.slice(root.length)) && url.startsWith(root)) return url;
  return `${root}${url}`;
}

export function rehypeBaseLinks(options: { base: string }) {
  const visit = (node: Node) => {
    if (node.type === "element") {
      const props = (node as Element).properties;
      for (const attr of ["href", "src"]) {
        const value = props?.[attr];
        if (props && typeof value === "string") props[attr] = withBase(value, options.base);
      }
    }
    node.children?.forEach(visit);
  };
  return (tree: Node) => visit(tree);
}
```

`packages/site-kit/src/resolve.ts`:

```ts
// Qué archivo de dist-site/ sirve una ruta, con las mismas reglas que usa Cloudflare
// para archivos estáticos: /x/ → x/index.html, /x → x.html o x/index.html.
// Lo usan el revisor de enlaces y el servidor de pruebas, para que coincidan.

export function resolvePath(urlPath: string, has: (file: string) => boolean): string | null {
  let path: string;
  try {
    path = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.some((p) => p === "..")) return null;
  const rel = parts.join("/");
  const candidates = path.endsWith("/") || rel === "" ? [`${rel ? `${rel}/` : ""}index.html`] : [rel, `${rel}.html`, `${rel}/index.html`];
  return candidates.find(has) ?? null;
}
```

`packages/site-kit/src/links.ts`:

```ts
// Encuentra enlaces internos rotos en el HTML ya armado del sitio.
import { resolvePath } from "./resolve";

const ATTR = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function internalLinks(html: string): string[] {
  const links = new Set<string>();
  for (const m of html.matchAll(ATTR)) {
    const url = (m[1] ?? m[2] ?? "").trim();
    if (url.startsWith("/") && !url.startsWith("//")) links.add(url);
  }
  return [...links];
}

export function findBrokenLinks(pages: Map<string, string>, has: (file: string) => boolean): { page: string; link: string }[] {
  const broken: { page: string; link: string }[] = [];
  for (const [page, html] of pages) {
    for (const link of internalLinks(html)) {
      if (!resolvePath(link, has)) broken.push({ page, link });
    }
  }
  return broken;
}
```

- [ ] **Step 5: Verificar que pasan**

Run: `bun test packages/site-kit`
Expected: PASS, todos los tests (0 fallas).

- [ ] **Step 6: Commit**

```bash
git add packages/site-kit
git commit -m "feat: piezas compartidas del sitio para la ruta base y para revisar enlaces"
```

---

### Task 2: El manual en `/manual/` y la wiki en `/wiki/`

**Files:**
- Modify: `apps/manual/astro.config.mjs`, `apps/manual/package.json`
- Modify: `apps/wiki/astro.config.mjs`, `apps/wiki/package.json`
- Delete: `apps/manual/public/robots.txt`, `apps/wiki/public/robots.txt` (el sitio unido tiene uno solo, en la raíz: Task 3)

**Interfaces:**
- Consumes: `rehypeBaseLinks` de `@taki/site-kit/rehype-base-links` (Task 1).
- Produces: `apps/manual/dist/` y `apps/wiki/dist/` pensados para servirse en `/manual/` y `/wiki/`, con `sitemap-index.xml` cada uno.

- [ ] **Step 1: Ver el problema antes del arreglo**

```bash
bun run manual:build >/dev/null && grep -o 'href="/celular/agregar/"' -r apps/manual/dist | head -1
```

Expected: imprime una coincidencia (el enlace va sin `/manual`).

- [ ] **Step 2: Dependencia del kit**

En `apps/manual/package.json` y `apps/wiki/package.json`, dentro de `dependencies`, agregar:

```json
    "@taki/site-kit": "workspace:*",
```

y correr `bun install`.

- [ ] **Step 3: `apps/manual/astro.config.mjs`**

Agregar el import y la constante arriba del `export default`:

```js
import { rehypeBaseLinks } from "@taki/site-kit/rehype-base-links";

// El manual se publica en /manual/ del sitio de Taki (scripts/build-site.sh). SITE_URL es
// la URL pública del sitio entero; sin ella, la de desarrollo.
const BASE = "/manual";
const SITE = process.env.SITE_URL ?? "http://localhost:4330";
```

y en `defineConfig({ … })`, antes de `markdown`, agregar `site: SITE,` y `base: BASE,`, y cambiar la línea de `markdown` por:

```js
  markdown: { rehypePlugins: [rehypeGlossary, [rehypeBaseLinks, { base: BASE }]] },
```

- [ ] **Step 4: `apps/wiki/astro.config.mjs`**

Agregar el import y las constantes:

```js
import { rehypeBaseLinks } from "@taki/site-kit/rehype-base-links";

// La wiki se publica en /wiki/ del sitio de Taki (scripts/build-site.sh).
const BASE = "/wiki";
const SITE = process.env.SITE_URL ?? "http://localhost:4330";
```

Reemplazar `site: "http://localhost:4332",` por:

```js
  site: SITE,
  base: BASE,
```

y la línea `markdown: { remarkPlugins: [remarkDocs] },` por:

```js
  markdown: { remarkPlugins: [remarkDocs], rehypePlugins: [[rehypeBaseLinks, { base: BASE }]] },
```

- [ ] **Step 5: Quitar los robots.txt de cada uno**

```bash
git rm -q apps/manual/public/robots.txt apps/wiki/public/robots.txt
```

- [ ] **Step 6: Verificar**

```bash
bun run manual:build >/dev/null && bun run wiki:build >/dev/null
grep -c 'href="/celular/agregar/"' -r apps/manual/dist | grep -v ':0' | head -3
grep -o 'href="/manual/celular/agregar/"' -r apps/manual/dist | head -1
ls apps/manual/dist/sitemap-index.xml apps/wiki/dist/sitemap-index.xml
grep -o 'href="/wiki/[a-z-]*/' apps/wiki/dist/index.html | head -3
```

Expected: el primer `grep` no imprime nada; el segundo imprime una coincidencia con
`/manual/`; existen los dos `sitemap-index.xml`; la portada de la wiki enlaza a páginas
con `/wiki/`.

- [ ] **Step 7: Commit**

```bash
git add apps/manual/astro.config.mjs apps/manual/package.json apps/wiki/astro.config.mjs apps/wiki/package.json bun.lock
git commit -m "feat: el manual y la wiki se publican en /manual/ y /wiki/ del sitio"
```

---

### Task 3: `apps/site` — la landing básica

**Files:**
- Create: `apps/site/package.json`, `apps/site/astro.config.mjs`, `apps/site/tsconfig.json`
- Create: `apps/site/src/styles/site.css`
- Create: `apps/site/src/layouts/Base.astro`
- Create: `apps/site/src/pages/index.astro`, `apps/site/src/pages/404.astro`, `apps/site/src/pages/robots.txt.ts`
- Create: `apps/site/src/lib/links.ts`, `apps/site/src/lib/links.test.ts`
- Modify: `package.json` (raíz: `workspaces` y `scripts`), `.gitignore`

**Interfaces:**
- Produces: `apps/site/dist/` con `index.html`, `404.html` y `robots.txt`. El layout `Base.astro` recibe `{ title: string; description: string }` (los planes siguientes lo usan). `apps/site/src/lib/links.ts` exporta `REPO_URL`, `RELEASES_URL`, `MANUAL_PATH`, `WIKI_PATH`.

- [ ] **Step 1: Test que falla — `apps/site/src/lib/links.test.ts`**

```ts
import { expect, test } from "bun:test";
import { MANUAL_PATH, RELEASES_URL, REPO_URL, WIKI_PATH } from "./links";

test("los enlaces fijos del sitio apuntan al repo de Taki y a las rutas de la documentación", () => {
  expect(REPO_URL).toBe("https://github.com/CristianRonda/taki");
  expect(RELEASES_URL).toBe("https://github.com/CristianRonda/taki/releases/latest");
  expect(MANUAL_PATH).toBe("/manual/");
  expect(WIKI_PATH).toBe("/wiki/");
});
```

Run: `bun test apps/site/src` → Expected: FAIL (no existe `./links`).

- [ ] **Step 2: `apps/site/src/lib/links.ts`**

```ts
// Enlaces fijos de la landing, en un solo lugar.
export const REPO_URL = "https://github.com/CristianRonda/taki";
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const MANUAL_PATH = "/manual/";
export const WIKI_PATH = "/wiki/";
```

Run: `bun test apps/site/src` → Expected: PASS.

- [ ] **Step 3: `apps/site/package.json`**

```json
{
  "name": "site",
  "private": true,
  "version": "0.2.8",
  "type": "module",
  "description": "La landing de Taki (/). El manual y la wiki se suman en /manual/ y /wiki/ con scripts/build-site.sh.",
  "scripts": {
    "dev": "astro dev --port 4330",
    "build": "astro build",
    "preview": "astro preview --port 4330",
    "typecheck": "astro sync && tsc --noEmit",
    "e2e": "playwright test --trace off"
  },
  "dependencies": {
    "@fontsource/inter": "^5.1.0",
    "@fontsource/space-grotesk": "^5.1.0",
    "@taki/design-tokens": "workspace:*",
    "astro": "5.18.2"
  },
  "devDependencies": {
    "@playwright/test": "1.63.0",
    "typescript": "5.9.3"
  }
}
```

- [ ] **Step 4: `apps/site/astro.config.mjs`**

```js
// @ts-check
import { defineConfig } from "astro/config";

// La landing de Taki (/). SITE_URL es la URL pública del sitio entero (la misma que usan
// el manual y la wiki); sin ella, la de desarrollo.
export default defineConfig({
  site: process.env.SITE_URL ?? "http://localhost:4330",
  build: { format: "directory" },
});
```

- [ ] **Step 5: `apps/site/tsconfig.json`**

```json
{
  "extends": "astro/tsconfigs/strict",
  "include": [".astro/types.d.ts", "**/*"],
  "exclude": ["dist"]
}
```

- [ ] **Step 6: `apps/site/src/styles/site.css`**

```css
/* La base de la landing: la noche de Taki con los tokens del design system. */
@import "@taki/design-tokens/tokens.css";

*,
*::before,
*::after {
  box-sizing: border-box;
}
html {
  color-scheme: dark;
  background: var(--surface-0);
}
body {
  margin: 0;
  min-height: 100vh;
  background: var(--surface-0);
  color: var(--ink);
  font-family: var(--font-sans);
  line-height: 1.5;
  overflow-x: hidden;
}
h1,
h2,
h3 {
  font-family: var(--font-display);
  letter-spacing: -0.02em;
  line-height: 1.05;
  margin: 0;
}
a {
  color: var(--brand-2);
}
a:focus-visible,
button:focus-visible {
  outline: 2px solid var(--brand-2);
  outline-offset: 3px;
}
.wrap {
  width: min(1100px, 100% - 48px);
  margin-inline: auto;
}
.btn {
  display: inline-block;
  padding: 12px 22px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-1);
  color: var(--ink);
  font-weight: 600;
  text-decoration: none;
}
.btn.primary {
  background: var(--brand);
  border-color: transparent;
  color: var(--surface-0);
}
```

- [ ] **Step 7: `apps/site/src/layouts/Base.astro`**

Antes de escribirlo, leer `packages/design-tokens/tokens.ts` para confirmar que `color["surface-0"]` existe (es `#0B0A14`); si la clave se llama distinto, usar la que corresponda a `surface-0`.

```astro
---
// Layout de todas las páginas de la landing: idioma, título, descripción, URL canónica
// y la tipografía de Taki. El SEO completo (Open Graph, datos estructurados) llega en la Fase 2c.
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/space-grotesk/700.css";
import "../styles/site.css";
import { color } from "@taki/design-tokens";

interface Props {
  title: string;
  description: string;
}
const { title, description } = Astro.props;
const canonical = new URL(Astro.url.pathname, Astro.site);
---

<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
    <meta name="description" content={description} />
    <link rel="canonical" href={canonical} />
    <meta name="theme-color" content={color["surface-0"]} />
  </head>
  <body>
    <slot />
  </body>
</html>
```

- [ ] **Step 8: `apps/site/src/pages/index.astro`** (provisional: el hero y las secciones llegan en la Fase 2b)

```astro
---
import Base from "../layouts/Base.astro";
import { MANUAL_PATH, RELEASES_URL, REPO_URL, WIKI_PATH } from "../lib/links";
---

<Base
  title="Taki · Karaoke gratis para tu casa"
  description="Taki es un karaoke gratis y de código abierto: la compu va a la TV, los celulares entran con un QR y cantan cualquier canción de YouTube con la letra a tiempo."
>
  <main class="wrap" style="padding-block: 18vh 12vh">
    <h1 data-testid="hero-title" style="font-size: clamp(40px, 7vw, 84px)">Karaoke gratis para tu casa</h1>
    <p style="font-size: 20px; color: var(--ink-soft); max-width: 640px">
      La compu va a la TV y los celulares entran con un QR. Pegan un link de YouTube y cantan con la letra a tiempo.
    </p>
    <p style="display: flex; gap: 12px; flex-wrap: wrap">
      <a class="btn primary" href={RELEASES_URL} data-testid="download">Descargar gratis</a>
      <a class="btn" href={REPO_URL}>Ver en GitHub</a>
    </p>
    <nav aria-label="Documentación" style="display: flex; gap: 18px; margin-top: 32px">
      <a href={MANUAL_PATH} data-testid="link-manual">Manual de usuario</a>
      <a href={WIKI_PATH} data-testid="link-wiki">Cómo funciona por dentro</a>
    </nav>
  </main>
</Base>
```

- [ ] **Step 9: `apps/site/src/pages/404.astro`**

```astro
---
import Base from "../layouts/Base.astro";
---

<Base title="Página no encontrada · Taki" description="Esta página de Taki no existe.">
  <main class="wrap" style="padding-block: 20vh">
    <h1 data-testid="not-found">Esta página no existe</h1>
    <p style="color: var(--ink-soft)">Puede que el enlace esté viejo. <a href="/">Vuelve al inicio</a>.</p>
  </main>
</Base>
```

- [ ] **Step 10: `apps/site/src/pages/robots.txt.ts`**

```ts
// robots.txt del sitio entero (la landing, /manual/ y /wiki/). Taki es código abierto:
// cualquier buscador o agente puede leerlo. Cada parte tiene su propio sitemap.
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const sitemaps = ["/manual/sitemap-index.xml", "/wiki/sitemap-index.xml"].map((p) => `Sitemap: ${new URL(p, site)}`);
  const body = ["# Taki es código abierto (AGPL-3.0). Cualquier buscador o agente puede leer este sitio.", "User-agent: *", "Allow: /", "", ...sitemaps, ""].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
```

- [ ] **Step 11: Monorepo**

En el `package.json` de la raíz, agregar `"apps/site"` al arreglo `workspaces` (después de `"apps/wiki"`) y estos scripts (después de `"wiki:una-pagina"`):

```json
    "site": "bun run --cwd apps/site dev",
    "site:build": "bash scripts/build-site.sh",
```

En `.gitignore`, después de la línea `apps/wiki/.astro/`, agregar:

```text
apps/site/.astro/
apps/site/test-results/
```

Run: `bun install`

- [ ] **Step 12: Verificar**

```bash
bun run --cwd apps/site typecheck
bun run --cwd apps/site build
ls apps/site/dist/index.html apps/site/dist/404.html apps/site/dist/robots.txt
cat apps/site/dist/robots.txt
bun test apps/site/src
```

Expected: typecheck sin errores; existen los tres archivos; `robots.txt` termina con dos
líneas `Sitemap: http://localhost:4330/manual/sitemap-index.xml` y `…/wiki/sitemap-index.xml`;
el test pasa.

- [ ] **Step 13: Commit**

```bash
git add apps/site package.json bun.lock .gitignore
git commit -m "feat: la landing de Taki empieza en apps/site con el estilo de la app"
```

---

### Task 4: Unir el sitio, revisar enlaces y servirlo para las pruebas

**Files:**
- Create: `scripts/build-site.sh`
- Create: `scripts/check-site-links.ts`
- Create: `scripts/serve-site.ts`

**Interfaces:**
- Consumes: `resolvePath` (`@taki/site-kit/resolve`), `findBrokenLinks` (`@taki/site-kit/links`).
- Produces: `bash scripts/build-site.sh` → `dist-site/` (falla si hay enlaces rotos). `bun scripts/serve-site.ts <dir> <port>` sirve un directorio con las reglas de Cloudflare y la página 404 con estado 404.

- [ ] **Step 1: `scripts/check-site-links.ts`**

```ts
// Revisa que cada enlace interno del sitio ya armado lleve a un archivo que existe.
//   bun scripts/check-site-links.ts dist-site
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { findBrokenLinks } from "@taki/site-kit/links";

const root = process.argv[2] ?? "dist-site";
const pages = new Map<string, string>();
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".html")) pages.set(relative(root, full), readFileSync(full, "utf8"));
  }
};
walk(root);

const has = (file: string) => existsSync(join(root, file)) && statSync(join(root, file)).isFile();
const broken = findBrokenLinks(pages, has);
if (broken.length) {
  console.error(`✗ ${broken.length} enlaces internos rotos en ${root}/:`);
  for (const b of broken.slice(0, 50)) console.error(`  ${b.page} → ${b.link}`);
  process.exit(1);
}
console.log(`✓ ${pages.size} páginas, sin enlaces internos rotos`);
```

- [ ] **Step 2: `scripts/build-site.sh`**

```bash
#!/usr/bin/env bash
# Arma el sitio entero de Taki en dist-site/: la landing en /, el manual en /manual/ y la
# wiki en /wiki/. La URL pública sale de SITE_URL (sin ella, la de desarrollo).
#   bash scripts/build-site.sh
#   SITE_URL=https://taki.de-ley.com bash scripts/build-site.sh
set -euo pipefail
cd "$(dirname "$0")/.."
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
```

Run: `chmod +x scripts/build-site.sh`

- [ ] **Step 3: `scripts/serve-site.ts`**

```ts
// Sirve dist-site/ como lo hará Cloudflare (mismas reglas de rutas que el revisor de
// enlaces) y con la página 404 de la landing. Solo para desarrollo y pruebas.
//   bun scripts/serve-site.ts dist-site 4340
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { resolvePath } from "@taki/site-kit/resolve";

const root = process.argv[2] ?? "dist-site";
const port = Number(process.argv[3] ?? 4340);
const has = (file: string) => existsSync(join(root, file)) && statSync(join(root, file)).isFile();

Bun.serve({
  port,
  fetch(req) {
    const { pathname } = new URL(req.url);
    const file = resolvePath(pathname, has);
    if (file) return new Response(Bun.file(join(root, file)));
    return new Response(Bun.file(join(root, "404.html")), { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  },
});
console.log(`Sitio en http://localhost:${port}`);
```

- [ ] **Step 4: Verificar**

```bash
bash scripts/build-site.sh
ls dist-site/index.html dist-site/manual/index.html dist-site/wiki/index.html dist-site/robots.txt
(bun scripts/serve-site.ts dist-site 4340 & echo $! > /tmp/taki-site.pid; sleep 1
 curl -s -o /dev/null -w "%{http_code} " http://localhost:4340/
 curl -s -o /dev/null -w "%{http_code} " http://localhost:4340/manual/
 curl -s -o /dev/null -w "%{http_code} " http://localhost:4340/wiki/
 curl -s -o /dev/null -w "%{http_code}\n" http://localhost:4340/no-existe/
 kill "$(cat /tmp/taki-site.pid)")
```

Expected: el build termina con `✓ … páginas, sin enlaces internos rotos` y
`✓ Sitio listo…`; existen los cuatro archivos; los códigos son `200 200 200 404`.

Si el revisor encuentra enlaces rotos, arreglarlos en su origen (Markdown del manual, de
`docs/` o un componente) y anotarlo en el informe; no relajar el revisor.

- [ ] **Step 5: Commit**

```bash
git add scripts/build-site.sh scripts/check-site-links.ts scripts/serve-site.ts
git commit -m "feat: el sitio se arma entero en dist-site/ y se revisa que no tenga enlaces rotos"
```

---

### Task 5: Pruebas del sitio en el navegador y en `check.sh`

**Files:**
- Create: `apps/site/playwright.config.ts`
- Create: `apps/site/e2e/site.spec.ts`
- Modify: `scripts/check.sh`

**Interfaces:**
- Consumes: `dist-site/` (Task 4), `bun scripts/serve-site.ts` (Task 4), los `data-testid` de Task 3 (`hero-title`, `download`, `link-manual`, `link-wiki`, `not-found`).

- [ ] **Step 1: `apps/site/playwright.config.ts`**

```ts
import { defineConfig, devices } from "@playwright/test";

// Prueba el sitio ya armado (bash scripts/build-site.sh) servido como en Cloudflare.
const port = Number(process.env.TAKI_SITE_PORT ?? 4340);

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "celular", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    command: `bun scripts/serve-site.ts dist-site ${port}`,
    cwd: "../..",
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
```

- [ ] **Step 2: `apps/site/e2e/site.spec.ts`**

```ts
import { expect, test } from "@playwright/test";

test("la landing dice qué es Taki y lleva a descargar, al manual y a la wiki", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Taki/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByTestId("hero-title")).toBeVisible();
  await expect(page.getByTestId("download")).toHaveAttribute("href", "https://github.com/CristianRonda/taki/releases/latest");

  await page.getByTestId("link-manual").click();
  await expect(page).toHaveURL(/\/manual\/$/);
  await expect(page.locator("h1").first()).toBeVisible();
  // Los enlaces del contenido del manual llevan la ruta /manual/.
  const hrefs = await page.locator(".sl-markdown-content a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  for (const href of hrefs) expect(href).toMatch(/^\/manual\//);

  await page.goto("/");
  await page.getByTestId("link-wiki").click();
  await expect(page).toHaveURL(/\/wiki\/$/);
  await expect(page.locator("h1").first()).toBeVisible();
});

test("una página que no existe muestra el 404 de Taki", async ({ page }) => {
  const res = await page.goto("/no-existe/");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("not-found")).toBeVisible();
});

test("robots.txt deja pasar a todos y apunta a los sitemaps", async ({ request }) => {
  const body = await (await request.get("/robots.txt")).text();
  expect(body).toContain("User-agent: *");
  expect(body).toContain("Allow: /");
  expect(body).toMatch(/Sitemap: .*\/manual\/sitemap-index\.xml/);
  expect(body).toMatch(/Sitemap: .*\/wiki\/sitemap-index\.xml/);
  for (const path of ["/manual/sitemap-index.xml", "/wiki/sitemap-index.xml"]) {
    expect((await request.get(path)).status()).toBe(200);
  }
});

test("la landing cabe sin scroll de lado", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
```

- [ ] **Step 3: Correr las pruebas**

```bash
bash scripts/build-site.sh >/dev/null
cd apps/site && ./node_modules/.bin/playwright test --trace off
```

Expected: `8 passed` (4 pruebas × escritorio y celular). Si `./node_modules/.bin/playwright`
no existe en `apps/site`, usar `../web/node_modules/.bin/playwright test -c playwright.config.ts --trace off`
y anotarlo.

- [ ] **Step 4: `scripts/check.sh`**

Cambiar la línea del paso «Tests JS (bun test)» para que incluya la landing:

```bash
step "Tests JS (bun test)"             bun test packages apps/web/src apps/site/src
```

En el paso «Formato JS (prettier)», agregar a la lista de rutas (antes de `--log-level warn`):

```bash
"apps/site/src/**/*.{ts,css}" "apps/site/e2e/*.ts" "apps/site/*.ts" "scripts/*.ts"
```

Después del paso «Doctor (modo demo)», agregar:

```bash
step "Typecheck del sitio"             bun run --cwd apps/site typecheck
step "Build del sitio (landing, manual y wiki)" bash scripts/build-site.sh
```

Dentro del `if [ $QUICK = 0 ]; then`, después de la prueba de punta a punta, agregar:

```bash
  step "Prueba del sitio (escritorio y celular)" bash -c 'cd apps/site && ./node_modules/.bin/playwright test --trace off'
```

(Si en el Step 3 hubo que usar el Playwright de `apps/web`, usar aquí ese mismo comando.)

- [ ] **Step 5: Formato y verificación**

```bash
bunx prettier --write "apps/site/src/**/*.{ts,css}" "apps/site/e2e/*.ts" "apps/site/*.ts" "scripts/*.ts" "packages/site-kit/src/*.ts"
bash scripts/check.sh --quick
```

Expected: `Todo bien ✓`, con los pasos nuevos «Typecheck del sitio» y «Build del sitio».

- [ ] **Step 6: Commit**

```bash
git add apps/site/playwright.config.ts apps/site/e2e scripts/check.sh apps/site/src packages/site-kit/src scripts/*.ts
git commit -m "test: pruebas del sitio en escritorio y celular, y el sitio entra en check.sh"
```

---

### Task 6: Documentación del cambio

**Files:**
- Modify: `AGENTS.md` (tabla «Módulos», fila de `apps/manual`, `apps/wiki`; tabla «Comandos»)
- Modify: `README.md` (mapa del repo y «Documentación»)
- Modify: `docs/ARCHITECTURE.md` (si menciona dónde se publican el manual y la wiki o sus puertos)

- [ ] **Step 1: `AGENTS.md`**

En la tabla «Comandos», agregar después de la fila de `bun run tokens`:

```markdown
| El sitio entero (landing, manual y wiki) en `dist-site/`                   | `bash scripts/build-site.sh`                                     |
| Pruebas del sitio (antes, `bash scripts/build-site.sh`)                    | `cd apps/site && ./node_modules/.bin/playwright test --trace off` |
```

En la tabla «Módulos», reemplazar la fila de `apps/manual`, `apps/wiki` por estas dos:

```markdown
| `apps/site`                | La landing (`/`) y las páginas del sitio público. Se arma junto con el manual y la wiki en `dist-site/` (`scripts/build-site.sh`).                                                                    | Lógica de la app.                                                     |
| `apps/manual`, `apps/wiki` | Manual de usuario (`/manual/`) y wiki técnica (`/wiki/`) del mismo sitio (Astro Starlight). La wiki publica `docs/`. Los enlaces de Markdown que empiezan con `/` reciben la ruta base solos (`packages/site-kit`). |                                                                       |
```

y agregar después de la fila de `packages/design-tokens`:

```markdown
| `packages/site-kit`        | Lo que comparten la landing, el manual y la wiki: la ruta base en los enlaces y la revisión de enlaces rotos.                                                                                          | Cosas de una sola página.                                             |
```

Luego `bunx prettier --write AGENTS.md` para realinear las tablas.

- [ ] **Step 2: `README.md`**

En la tabla del mapa del repo, agregar filas para `apps/site` («La landing pública y el sitio unido con el manual y la wiki») y `packages/site-kit` («Piezas compartidas del sitio: ruta base y revisión de enlaces»). En «Documentación», cambiar «Como sitio: `bun run wiki` → <http://localhost:4332>» por «Como sitio: `bun run wiki` → <http://localhost:4332/wiki/>», y agregar al final de esa lista:

```markdown
- [**El sitio de Taki**](apps/site): la landing con el manual y la wiki. `bash scripts/build-site.sh` lo arma en `dist-site/`.
```

Luego `bunx prettier --write README.md`.

- [ ] **Step 3: `docs/ARCHITECTURE.md`**

Run: `grep -n -i -e "4331" -e "4332" -e "manual" -e "wiki" docs/ARCHITECTURE.md`
Si alguna línea dice dónde se sirve el manual o la wiki, agregarle `/manual/` o `/wiki/`
a la URL. Si no hay ninguna, no tocar el archivo.

- [ ] **Step 4: Verificar y commit**

```bash
bun run wiki:build >/dev/null && echo wiki-ok
git add AGENTS.md README.md docs/ARCHITECTURE.md
git commit -m "docs: dónde vive el sitio de Taki y cómo se arma"
```

Expected: `wiki-ok`. (Si `docs/ARCHITECTURE.md` no cambió, `git add` no lo incluye.)

---

### Task 7: Verificación completa

- [ ] **Step 1:** `bash scripts/check.sh` — Expected: `Todo bien ✓` con «Build del sitio» y «Prueba del sitio» en verde. Si falla la e2e de la app (`night.spec.ts`) por tiempo, correrla otra vez sola: es intermitente desde antes de esta rama (anotarlo).
- [ ] **Step 2:** `git status --short` — Expected: solo `?? marketing/`.
