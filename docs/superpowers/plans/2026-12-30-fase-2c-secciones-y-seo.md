# Fase 2c: el resto de la landing y su SEO (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Debajo de «Cómo funciona», la landing cuenta lo demás que hace Taki: lo difícil que resuelve sola, los modos, la privacidad, las descargas, las preguntas frecuentes, el código abierto y el pie. Además tiene el SEO base: Open Graph, datos estructurados que coinciden con lo visible, un `sitemap-index.xml` en la raíz y un favicon.

**Architecture:**
- Cada sección es un componente `.astro` en `apps/site/src/components/`. Su CSS va en `apps/site/src/styles/sections.css`, salvo que una sección necesite el suyo.
- Los textos y los datos de las preguntas frecuentes van en `apps/site/src/lib/content.ts`. Esa fuente única la usan el HTML y el JSON-LD.
- Las animaciones de entrada usan CSS (`animation-timeline: view()`) dentro de `@supports`, y se apagan con `prefers-reduced-motion`.
- Las notas de fondo (`hero-notes.ts`) siguen detrás de todo. Las secciones no pintan un fondo opaco.

**Tech Stack:** Astro 5.18.2, CSS con los tokens, Playwright 1.63.0. No hay dependencias nuevas, salvo `@astrojs/sitemap` si hace falta: la misma versión que usa Starlight 0.37.7, que ya está en `bun.lock`.

Spec: `docs/superpowers/specs/2026-12-29-landing-open-source-design.md`, Fase 2, «La landing, en orden» (secciones 3, 4, 5, 7, 8, 9 y 11) y «SEO».

**Fuera de este plan:**
- La sección 6 (la comparación) y la página `/comparacion`. Necesitan datos de los otros proyectos verificados uno por uno.
- La 10, «Invítame un café» (Fase 4).
- La música (Fase 2d).
- La documentación para IA y `llms.txt` (Fase 2e).
- Las cookies y PostHog (Fase 2f).
- Las páginas `/descargar` y `/karaoke-con-youtube`.

## Global Constraints

- **Rama y git.** Todo va en la rama `abrir-repo`. No hagas merge ni push.
- **Commits.** En español, con formato convencional y **sin `Co-Authored-By`**. Haz `git add` con rutas explícitas y nunca agregues `marketing/`.
- **Idioma.** Los textos van en español ecuatoriano con tuteo, nunca con voseo. El código va en inglés y los comentarios explican el porqué.
- **Colores y tipografía.** Salen solo de `packages/design-tokens`: `var(--…)` en CSS y `color` en TS. No uses ningún hex suelto.
- **Textos fieles a Taki, sin promesas falsas.** Los hechos salen de `README.md`, `docs/legal/terminos.md`, `docs/legal/privacidad.md`, `apps/manual/src/content/docs/ayuda/privacidad.md` y `docs/ANALYTICS.md`. En particular:
  - la app **sí** manda un registro de uso anónimo a PostHog, y ese registro no se puede apagar;
  - la voz no se graba ni sale de la casa;
  - internet solo se usa para bajar canciones, letras y portadas;
  - el audio de YouTube es solo para un karaoke personal y privado.
- **Personajes de Taki.** No los muestres, ni en 3D ni en 2D.
- **Diseño.** Usa el look de vidrio de la TV de Taki, como el hero y la historia. Todo tiene que caber sin scroll de lado en un iPhone 14. El contraste mínimo es AA, el foco tiene que verse y los botones que solo tienen ícono llevan `aria-label`.
- **`data-testid`.** Cada sección lleva `data-testid="sec-<nombre>"`.
- **Comprobaciones por tarea.** Revisa las capturas con Read en escritorio (1440×900) y en un iPhone 14. Al cerrar cada tarea corre `bash scripts/check.sh --quick` y la e2e del sitio (puerto 4341). No toques el puerto 4340, que es la vista local del dueño.

---

### Task 1: Secciones 3, 4 y 5 (lo que hace, los modos y la privacidad)

**Files:**
- Create: `apps/site/src/lib/content.ts`
- Create: `apps/site/src/components/Features.astro`, `Modes.astro`, `Privacy.astro`
- Create: `apps/site/src/styles/sections.css`
- Modify: `apps/site/src/pages/index.astro`

`content.ts` exporta `FEATURES`, `MODES` y `PRIVACY` con estos textos (puedes pulir la redacción sin cambiar los hechos):

- **Sección «Lo difícil lo hace sola»** (`sec-features`). Título: «Lo difícil lo hace sola». Bajada: «Cualquier canción de YouTube, no solo las versiones karaoke.» Cuatro tarjetas:
  1. **Quita la voz.** «Separa la voz de la música con IA para que cantes tú.»
  2. **Letra a tiempo.** «La busca con sus tiempos y, si no está, la escribe escuchando la canción.»
  3. **Puntaje en vivo.** «Mide tu afinación mientras cantas, desde el micrófono de tu celular.»
  4. **Lista en un par de minutos.** «Pegas el link y Taki baja el audio, reconoce la canción y la deja lista.»
- **Sección «Modos de juego»** (`sec-modes`). Tres tarjetas:
  1. **Karaoke libre y Batalla a dúo.** «Cada quien canta su canción, o retan a alguien a la misma y el público vota.»
  2. **Modo Equipos.** «Todos cantan a la vez, por equipos, y gana el que más se luce.»
  3. **Modo Trivia.** «Preguntas sobre las canciones y los artistas de la noche.»

  Antes de escribirlas, revisa `apps/manual/src/content/docs/modos/*.md` para que cada descripción diga lo que ese modo hace de verdad. Cada tarjeta enlaza a su página del manual: `/manual/modos/karaoke-libre/`, `/manual/modos/equipos/` y `/manual/modos/trivia/`.
- **Sección «Privado y en tu casa»** (`sec-privacy`). Puntos:
  - «Sin cuentas ni nube: la música, la biblioteca y los nombres se quedan en tu compu.»
  - «Tu voz no se graba ni sale de la casa: solo viaja el número de tu nota.»
  - «Internet solo se usa para bajar canciones, letras y portadas.»
  - «La app manda un registro de uso anónimo (sin nombres, títulos, letras ni audio) para saber qué mejorar.»

  Lleva un enlace «Lee la privacidad» a `/manual/ayuda/privacidad/`. Agrega también una línea para agentes: «¿Usas agentes de IA? Taki trae un servidor MCP para que tu asistente maneje la noche.» Antes de escribirla, confirma en `crates/taki-server/src/mcp/` y en la wiki qué hace el servidor MCP, y ajusta la frase a lo que haga de verdad.

Las tarjetas son de vidrio, como `.card` en el prototipo, y entran con `animation-timeline: view()`. Para los íconos usa SVG en línea, sencillos y con trazo de color de marca, o un emoji sobrio. Los íconos son decorativos y llevan `aria-hidden`.

- [ ] Construye las secciones, revisa las capturas y corre las comprobaciones.
- [ ] Haz el commit: `feat: la landing cuenta lo que Taki hace sola, sus modos y su privacidad`.

---

### Task 2: Secciones 7 y 9 y el pie (descargas, código abierto y enlaces)

**Files:**
- Create: `apps/site/src/components/Downloads.astro`, `OpenSource.astro`, `Footer.astro`
- Modify: `apps/site/src/lib/links.ts`, `apps/site/src/pages/index.astro`, `apps/site/src/pages/404.astro` (para que use el pie)

- **Descargas** (`sec-downloads`). Título: «Bájalo gratis». Lleva tres tarjetas, una por sistema:
  - macOS (Apple Silicon e Intel)
  - Windows 10/11
  - Linux

  Las tres llevan a `RELEASES_URL`, porque la versión se resuelve en el build en una fase posterior. Muestra la versión actual, que sale de `version` en el `package.json` de la raíz: léelo en el build con `import pkg from "../../../../package.json"` o con fs. Las tarjetas también muestran la línea de requisitos del README: «La compu: macOS, Windows 10/11 o Linux, 1 GB libre. Los celulares no instalan nada: entran con el QR.».

  La tarjeta del sistema que detecta `detectOs` queda resaltada. El resaltado lo pone `boot.ts` con `data-os` en `<html>`, y el CSS lo usa. Sin JS no se resalta ninguna.

  Pon un enlace «Cómo instalarlo» a `/manual/empezar/instalar/`. Confirma antes que esa ruta exista en `apps/manual/src/content/docs/empezar/`.
- **Código abierto** (`sec-open`). Título: «Hecho a la vista de todos». Texto: «Taki es código abierto con la licencia AGPL-3.0. Puedes ver cómo funciona, proponer cambios o reportar un error.» Botones:
  - «Ver el código» (`REPO_URL`)
  - «Cómo contribuir» (`${REPO_URL}/blob/main/CONTRIBUTING.md`)
  - «Hoja de ruta» (`${REPO_URL}/blob/main/docs/ROADMAP.md`)

  Agrega estas constantes en `links.ts`: `CONTRIBUTING_URL`, `ROADMAP_URL`, `LICENSE_URL`, `TERMS_URL` (`${REPO_URL}/blob/main/docs/legal/terminos.md`) y `PRIVACY_URL` (`${REPO_URL}/blob/main/docs/legal/privacidad.md`). Su test en `links.test.ts` comprueba que todas empiezan con `REPO_URL`.
- **Pie** (`data-testid="footer"`). Lleva:
  - el logo «taki.» y la frase «*Taki* es «canción» en kichwa.»;
  - una columna «Producto»: Descargar, Cómo funciona, Manual y Wiki;
  - una columna «Proyecto»: GitHub, Contribuir, Hoja de ruta y Licencia AGPL-3.0;
  - una columna «Legal»: Términos y Privacidad;
  - la línea «Hecho en Ecuador con ♥» y el año, que sale del build.

  En el celular, las columnas se apilan.

- [ ] Construye las secciones y el pie, revisa las capturas y corre las comprobaciones.
- [ ] Haz el commit: `feat: la landing tiene descargas por sistema, código abierto y su pie`.

---

### Task 3: Preguntas frecuentes (sección 8)

**Files:**
- Create: `apps/site/src/components/Faq.astro`
- Modify: `apps/site/src/lib/content.ts` (`FAQ: { q: string; a: string }[]`), `apps/site/src/pages/index.astro`
- Test: `apps/site/src/lib/content.test.ts`

Va con `<details>`/`<summary>` accesibles, con un ícono que gira al abrir y con `data-testid="sec-faq"`. Estas son las preguntas. Comprueba cada respuesta con los documentos que nombran las restricciones globales:

1. **¿Es gratis?** Sí. Taki es gratis y de código abierto (AGPL-3.0). No tiene anuncios ni suscripción.
2. **¿Necesito internet?** Solo para bajar canciones, letras y portadas. Lo que ya bajaste queda en la biblioteca de tu compu.
3. **¿Funciona con mi Smart TV?** La TV muestra la pantalla de la compu: conéctala por HDMI o AirPlay. No hace falta instalar nada en la TV.
4. **¿Los invitados tienen que instalar algo?** No. Escanean el QR de la TV y entran desde el navegador del celular, en iPhone o Android.
5. **¿Qué compu necesito?** macOS, Windows 10/11 o Linux, con 1 GB libre. Para la IA que quita la voz se recomiendan unos 5 GB. Revisa el número exacto en el README.
6. **¿Mi voz o mis datos salen de la casa?** Tu voz no se graba ni sale: solo viaja el número de tu nota. La música, la biblioteca y los nombres se quedan en la compu. La app manda un registro de uso anónimo, sin nombres, títulos, letras ni audio.
7. **¿Puedo usar canciones de YouTube?** Taki baja el audio que tú eliges para cantarlo en tu casa. Úsalo solo para un karaoke personal y privado: no lo vendas ni lo uses en eventos públicos. Lo explican los términos.
8. **¿Cómo uso el micrófono del celular?** El celular es el micrófono. La primera vez, el navegador avisa que la conexión no es privada, porque usa un certificado de tu casa. Acepta, permite el micrófono y listo.
9. **¿Puedo cantar a dúo o por equipos?** Sí: hay dúos, Batalla, Modo Equipos y Modo Trivia.

El test de `content.test.ts` comprueba lo siguiente:
- hay entre 8 y 10 preguntas;
- ninguna respuesta pasa de 320 caracteres;
- ninguna pregunta ni respuesta tiene voseo. Para eso busca, entre otras, estas formas: `podés`, `tenés`, `querés`, `sabés`, `hacé`, `tocá`, `pegá`, `escaneá`, `mirá` y `bajá`.

- [ ] Escribe el test, mira que falle y después implementa.
- [ ] Revisa las capturas y corre las comprobaciones.
- [ ] Haz el commit: `feat: preguntas frecuentes en la landing`.

---

### Task 4: SEO base

**Files:**
- Create: `apps/site/src/lib/seo.ts`, `apps/site/src/lib/seo.test.ts`
- Create: `apps/site/public/og/taki-og.png` (1200×630) y `apps/site/scripts/og.mjs` (lo genera)
- Create: `apps/site/public/favicon.svg` (copia de `apps/web/public/favicon.svg`)
- Create: `apps/site/src/pages/sitemap-index.xml.ts` y, si `@astrojs/sitemap` no encaja, `apps/site/src/pages/sitemap-landing.xml.ts`
- Modify: `apps/site/src/layouts/Base.astro`, `apps/site/src/pages/robots.txt.ts`

`seo.ts` exporta funciones puras que reciben `site: URL`:
- `softwareApplicationLd({ site, version })` devuelve el objeto JSON-LD `SoftwareApplication` con estos campos:
  - `name: "Taki"`, `applicationCategory: "MultimediaApplication"`;
  - `operatingSystem: "macOS, Windows, Linux"`;
  - `offers: { @type: Offer, price: "0", priceCurrency: "USD" }`;
  - `downloadUrl: RELEASES_URL`, `softwareVersion`, `license: LICENSE_URL`;
  - `url` y `description` con la bajada del hero.
- `organizationLd({ site })` devuelve `Organization`, con `sameAs` igual a `[REPO_URL]`.
- `websiteLd({ site })` devuelve `WebSite`.
- `faqLd(FAQ)` devuelve `FAQPage`, con las mismas preguntas visibles.

El test comprueba lo siguiente:
- los campos clave;
- que `faqLd` tiene tantas entradas como `FAQ`;
- que ningún JSON tiene un `"undefined"` cuando se pasa por `JSON.stringify`.

`Base.astro` recibe `ogImage?` y `jsonLd?`, y agrega:
- `og:title`, `og:description`, `og:url` y `og:image` como URL absoluta;
- `og:type=website`, `og:locale=es_EC` y `twitter:card=summary_large_image`;
- `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`;
- los `<script type="application/ld+json">`, solo en `/`.

La imagen OG la genera `scripts/og.mjs`. El script renderiza con Playwright (chromium) una página HTML temporal de 1200×630 con el logo «taki.», la frase «Karaoke gratis para tu casa», algunas notas de colores y el fondo de la marca, y la guarda en `public/og/taki-og.png`, que pasa por `-quality`/`pngquant` si existe. La imagen tiene que pesar 300 KB o menos. Commitéala.

Sitemap: el `sitemap-index.xml` de la raíz une tres sitemaps:
- el de la landing, que lista `/`;
- `/manual/sitemap-index.xml`;
- `/wiki/sitemap-index.xml`.

`robots.txt` apunta solo a `/sitemap-index.xml` y usa `MANUAL_PATH` y `WIKI_PATH` donde haga falta. Actualiza en `apps/site/e2e/site.spec.ts` el test de robots y agrega uno que compruebe:
- que `/sitemap-index.xml` responde 200;
- que incluye los tres sitemaps;
- que `/` tiene `og:image` y un JSON-LD que se puede parsear con `@type` `SoftwareApplication`.

`scripts/check-site-links.ts` ya revisa los enlaces internos. Asegúrate de que `og:image` (URL absoluta del mismo sitio) no lo rompa. Si el revisor solo mira las rutas que empiezan con `/`, no hace falta tocar nada.

- [ ] TDD de `seo.ts`, luego la imagen y el layout, luego el sitemap y robots, y al final las pruebas.
- [ ] Revisa la imagen OG con Read.
- [ ] Haz el commit: `feat: la landing tiene Open Graph, datos estructurados, favicon y un sitemap que une todo`.

---

### Task 5: Verificación completa y documentación

- [ ] `bash scripts/check.sh` completo, que termine en «Todo bien ✓». Si la e2e de la app `night.spec.ts` falla por tiempo, córrela sola y anótalo: falla a veces desde antes de esta rama.
- [ ] En `AGENTS.md`, en la fila de `apps/site`: los textos de la landing salen de `src/lib/content.ts`, y el JSON-LD los usa también, así que se cambian en un solo lugar. Luego `bunx prettier --write AGENTS.md`.
- [ ] Haz el commit: `docs: de dónde salen los textos de la landing`.
