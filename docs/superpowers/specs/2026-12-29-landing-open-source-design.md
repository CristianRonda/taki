# Landing de Taki y apertura del repo — diseño

Fecha: 2026-12-29 · Estado: aprobado en la conversación, pendiente de revisión escrita.

## Objetivo

Abrir el repo `taki` al público y publicar un sitio (landing + manual + wiki) en
`taki.de-ley.com` que explique Taki en segundos, se posicione para «karaoke gratis» y
afines, y sea fácil de leer para personas, buscadores y agentes de IA.

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Licencia | **AGPL-3.0** para el código, **licencia comercial aparte** que vende el dueño, y **CLA** obligatorio para contribuir (CLA Assistant en los PR). |
| Idioma | Solo español (`lang="es"`). Rutas listas para `/en/` y otros con `hreflang` y `x-default`. |
| Bots de IA | `robots.txt` deja pasar a todos (búsqueda y entrenamiento). |
| Estética | Noche neón de `packages/design-tokens`. Tema musical: notas, ondas, ecualizador. **Sin los personajes 3D** (van a cambiar). |
| Pantallas | Clips **reales** de Taki grabados con `marketing/promo/tools/takes.mjs` (Playwright contra el modo demo), sin el escenario 3D. |
| Animación | **Three.js** (una sola escena), **GSAP + ScrollTrigger** para la línea de tiempo del scroll, **Lenis** para el scroll suave. CSS (`animation-timeline: view()`) para detalles chicos. |
| Música | Original, **generada con código** (extender `music.py`): rock suave, opt-in con un botón. |
| Hosting | **Cloudflare Workers con archivos estáticos**, desplegado desde GitHub Actions con `wrangler`. Dominio `taki.de-ley.com` (la zona `de-ley.com` ya está en la cuenta de Cloudflare del dueño). Se puede publicar antes de abrir el repo. |
| Analítica del sitio | **PostHog, el mismo proyecto que la app**, eventos con prefijo `site_`. **Solo con consentimiento** (banner de cookies con «Aceptar» y «Rechazar» igual de visibles). |
| Descargas | Los Releases del propio repo `taki`. `taki-descargas` se archiva con un README que redirige. |
| Donaciones | GitHub Sponsors (acepta Ecuador, sin comisión) + Ko-fi con PayPal + QR de Deuna («si estás en Ecuador»). Primero en la landing; al README y `FUNDING.yml` cuando funcionen. |

## Fases

Cada fase es un plan propio y se puede commitear sola. El sitio puede publicarse
antes de abrir el repo (Cloudflare no depende de que sea público), pero los enlaces a
GitHub y a los Releases solo sirven cuando el repo ya es público.

### Fase 1 — Preparar el repo para abrirlo

1. `LICENSE.md` → texto oficial de la AGPL-3.0 (en inglés, como exige la FSF) y un
   `LICENSING.md` en español: qué permite la AGPL, que existe una licencia comercial y
   cómo pedirla (correo de contacto del dueño; el dueño decide cuál).
2. `NO-AI-TRAINING.md` se elimina; `AGENTS.md`, `CLAUDE.md` y el README dejan de prohibir
   el entrenamiento (la AGPL no lo permite). Se actualiza la memoria `licencia-agentes`.
3. `CONTRIBUTING.md` (cómo contribuir, `bash scripts/check.sh`, estilo) + `CLA.md` +
   workflow de CLA Assistant (`contributor-assistant/github-action`), que pide firmar con
   un comentario en el PR y guarda las firmas en una rama del repo.
4. `CODE_OF_CONDUCT.md` (Contributor Covenant en español) y `SECURITY.md` (cómo reportar).
5. Auditoría antes de abrir: buscar secretos en todo el historial (`gitleaks detect` sobre
   el historial completo), revisar que `.env`, `marketing/` y `apps/web/tsconfig.tsbuildinfo`
   nunca se hayan commiteado y que no haya datos personales en tests o fixtures. Si
   aparece algo, se reporta al dueño antes de seguir (reescribir el historial lo decide él).
6. `release.yml`: se quita el job `publish` (y el secreto `PUBLIC_RELEASES_TOKEN` deja de
   usarse). Los enlaces de `INSTALACION.md` apuntan al repo `taki`.
7. Hacer público el repo y archivar `taki-descargas` (README nuevo que manda a `taki`):
   **lo hace el dueño** o se hace con su confirmación explícita en ese momento.

### Fase 2 — El sitio (`apps/site`)

**Estructura del monorepo**

```text
apps/site      NUEVO: landing (Astro + Three.js + GSAP + Lenis)   → /
apps/manual    ya existe (Starlight), base "/manual"              → /manual/
apps/wiki      ya existe (Starlight, lee docs/), base "/wiki"     → /wiki/
scripts/build-site.sh   arma los tres y los une en dist-site/
```

`apps/site` se suma a los `workspaces` de `package.json`. Usa
`@taki/design-tokens` (CSS y fuentes Space Grotesk e Inter alojadas en el sitio, con
`font-display: swap`). La URL del sitio sale de una sola variable (`SITE_URL`), que usan
los tres proyectos para canonical, sitemap y Open Graph.

**Páginas**

| Ruta | Intención de búsqueda |
|---|---|
| `/` | karaoke gratis para la casa |
| `/descargar` | karaoke para PC gratis; para Mac, Windows y Linux. Requisitos y SHA-256. |
| `/karaoke-con-youtube` | guía: karaoke con YouTube, karaoke en casa con la TV |
| `/comparacion` | alternativa a PiKaraoke, karaoke de código abierto. Tabla honesta vs PiKaraoke, Karaoke Eternal, Nightingale, AllKaraoke, UltraStar Play (licencia, sistemas, quita la voz, letra automática, puntaje, celulares con QR, YouTube). |
| `/apoyar` | GitHub Sponsors, Ko-fi (PayPal), QR de Deuna |
| `/manual/`, `/wiki/` | documentación existente |
| `/llms.txt`, `/llms-full.txt` | resumen para agentes + toda la documentación en un archivo |

**La landing, en orden**

1. **Hero.** El logo «taki» dibujado con puntos (canvas 2D, como el prototipo aprobado) que
   al bajar se deshace en notas ♪ ♫ de los colores de marca. Notas que salen del cursor
   (solo con puntero fino). Botón «Descargar para [sistema detectado]» + «Ver en GitHub».
   El texto y una imagen fija son lo primero que pinta (LCP).
2. **Cómo funciona.** Sección fija (`pin` de ScrollTrigger, ~400vh) con una TV y un
   celular modelados en Three.js (cajas redondeadas, pantalla como `VideoTexture`). La
   cámara y los modelos giran con el scroll en tres pasos: 1) conecta la compu a la TV
   (clip de bienvenida), 2) escanean el QR (clip de entrar en el celular), 3) pegan un
   link y cantan (clip de agregar + canto con la letra, puntaje en el celular).
3. **Lo difícil lo hace sola.** Quita la voz, letra a tiempo, puntaje en vivo (tarjetas de
   vidrio que entran con `animation-timeline: view()`).
4. **Modos de juego.** Libre, Batalla, Equipos, Trivia: cada uno con un clip corto (video
   `preload="none"` con portada).
5. **Privado y en tu casa.** Sin cuenta ni nube; aviso claro de la telemetría (lo que
   dice `docs/ANALYTICS.md`). Mención del servidor MCP para agentes.
6. **Comparación corta** (5 filas) → `/comparacion`.
7. **Descargas** por sistema con la versión actual.
8. **Preguntas frecuentes** (8–10, `<details>`): ¿es gratis?, ¿necesito internet?, ¿sirve
   con Smart TV?, ¿es legal usar YouTube?, ¿qué compu necesito?, ¿mis datos salen de casa?…
9. **Código abierto.** GitHub, AGPL-3.0, cómo contribuir (CLA), hoja de ruta.
10. **Invítame un café** (vinilo girando despacio) → `/apoyar`.
11. **Pie.** Manual, wiki, legal, redes, y «¿Lo vas a usar con IA?» con `llms.txt` y botón copiar.

Siempre visible: botón «🔊 Ponle música». Sin música todo se anima igual, más tranquilo;
con música, las notas, el ecualizador y los brillos laten con `beats.json`.

**Versión de la última release.** Se resuelve **en el build** con la API de GitHub
(`/repos/{owner}/taki/releases/latest`): nombres de archivo, tamaños y SHA-256 quedan en el
HTML (rastreable y sin depender de JS). El workflow de Releases dispara un rebuild del
sitio al publicar (`workflow_run` o `repository_dispatch`). Si la API falla en el build,
los botones apuntan a `releases/latest` y el build no se cae.

**Clips**

`tools/takes.mjs` (que hoy vive en `marketing/`, que no se commitea) se mueve o se copia a
`apps/site/scripts/clips.mjs` con tomas nuevas sin el escenario 3D. Un script los pasa a
WebM (VP9) y MP4 (H.264) de 720p, sin audio, de 2–6 s en loop, más un póster AVIF cada
uno. Meta: ≤ 600 KB por clip. Los clips resultantes **sí** se commitean en
`apps/site/public/clips/` (son la app en modo demo: canciones y portadas inventadas).

**Música**

`apps/site/scripts/music.py` (derivado de `marketing/promo/tools/music.py`): rock suave
de 95–110 BPM, batería con groove, bajo, guitarra con overdrive suave, 60–90 s en loop
sin corte. Salida: `public/audio/taki-loop.opus` (~600 KB) + `.m4a` para Safari viejo +
`beats.json` (golpes y compases). Antes de integrarla, el dueño escucha 2–3 bocetos.

**Para agentes en la documentación**

En cada página del manual y la wiki (override de un componente de Starlight, p. ej.
`PageTitle`): botón **«Copiar para IA»** (copia la página en Markdown limpio) y menú con
«Ver en Markdown», «Preguntarle a ChatGPT» y «Preguntarle a Claude» (abren el chat con la
URL de la página). Cada página tiene su versión `.md` servida junto al HTML.
`llms.txt`/`llms-full.txt` con `starlight-llms-txt` en cada Starlight, más el resumen de la
landing escrito a mano en `apps/site`, unidos en la raíz por `build-site.sh`.

**SEO**

- Por página: `<title>` y descripción únicos, canonical, Open Graph y Twitter Card con
  imagen 1200×630 generada en el build, `theme-color` `#0B0A14`.
- `@astrojs/sitemap` en los tres; un `sitemap-index.xml` en la raíz que los une.
- JSON-LD que coincide con lo visible: `SoftwareApplication` (MultimediaApplication,
  macOS/Windows/Linux, `offers.price: 0`, `downloadUrl`, `softwareVersion`, `license`),
  `Organization` (`sameAs` GitHub, YouTube), `WebSite`, `VideoObject`, `FAQPage`,
  `BreadcrumbList` en la documentación.
- `robots.txt` abierto a todos con el enlace al sitemap.
- Fuera del código (lista para el dueño): Search Console, Bing Webmaster, video en YouTube,
  Reddit, AlternativeTo, Product Hunt, listas «awesome».

**Rendimiento y accesibilidad**

- Three.js, GSAP, Lenis y los clips se cargan con `import()` después del primer pintado y
  solo si hay WebGL. Con `prefers-reduced-motion`, `saveData` o `deviceMemory ≤ 4` en
  celular: sin 3D ni partículas; los pasos se ven como imágenes y clips normales.
- El canvas reserva su tamaño (sin CLS); el render se pausa fuera de pantalla y con la
  pestaña oculta; el scroll solo escribe en variables y el dibujo va en
  `requestAnimationFrame`.
- Peso del 3D: ≤ 1,5 MB contando JS. Meta Lighthouse en celular: ≥ 90 en rendimiento,
  accesibilidad, buenas prácticas y SEO.
- Contraste AA, foco visible, botones con ícono con `aria-label`, la música nunca suena
  sin un toque.

### Fase 3 — Publicación

- `apps/site/wrangler.jsonc`: Worker `taki-site` **solo con archivos estáticos**
  (`assets.directory: "../../dist-site"`, `not_found_handling: "404-page"`), sin código
  de servidor. `dist-site/_headers`: caché de un año e `immutable` para `/_astro/*`,
  `/clips/*`, `/audio/*` y fuentes; HTML sin caché larga; cabeceras de seguridad
  (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, CSP que permite
  `us.i.posthog.com` y `us-assets.i.posthog.com`).
- `.github/workflows/site.yml`: corre **solo** con cambios en `apps/site/**`,
  `apps/manual/**`, `apps/wiki/**`, `docs/**`, `packages/design-tokens/**`, el propio
  workflow o `scripts/build-site.sh`; también a mano (`workflow_dispatch`) y tras publicar
  un Release (`workflow_run` de `release.yml`). Pasos: `bun install`, `bun run tokens`,
  `scripts/build-site.sh`, revisión de enlaces rotos, Lighthouse CI (falla si baja de las
  metas) y `wrangler deploy` (`cloudflare/wrangler-action`). En un PR del mismo repo
  despliega una **versión de vista previa** (los PR de forks no reciben secretos: solo build
  y pruebas) (`wrangler versions upload`) y comenta su URL; en `main`,
  a producción.
- Secretos de GitHub: `CLOUDFLARE_API_TOKEN` (permiso solo «Workers Scripts: Edit» de la
  cuenta), `CLOUDFLARE_ACCOUNT_ID`, y `POSTHOG_API_KEY` (ya existe; se mete en el build,
  nunca en el repo).
- **Con confirmación del dueño en ese momento** (es su cuenta de producción de
  `de-ley.com`): crear el token, el primer deploy del Worker y agregar el dominio
  personalizado `taki.de-ley.com` al Worker (Cloudflare crea el registro DNS y el
  certificado solo). Luego `SITE_URL=https://taki.de-ley.com`.

### Fase 4 — Donaciones y README

- `/apoyar` con los tres medios. Las cuentas (GitHub Sponsors, Ko-fi) las crea el dueño;
  el QR de Deuna lo entrega el dueño como imagen.
- Cuando funcionen: `.github/FUNDING.yml` (botón «Sponsor» del repo) y sección en el README.
- README nuevo para el público: qué es, captura o GIF, descargar, cómo funciona, licencia,
  contribuir, apoyar.

### Analítica del sitio y cookies (va con la Fase 2)

- **Librería:** `posthog-js`, cargado con `import()` **solo después de «Aceptar»**. Antes
  de aceptar (o si se rechaza) no se carga nada ni se guarda ninguna cookie: el sitio
  funciona igual.
- **Mismo proyecto que la app** (`POSTHOG_API_KEY`, región `us.i.posthog.com`). Todos los
  eventos del sitio llevan prefijo `site_` y la propiedad `surface: "site"`, para filtrarlos
  sin mezclarlos con la app (`build = release`).
- **Eventos** (sin datos personales, igual que la app): `$pageview` y `$pageleave` con
  `surface: "site"`; `site_download_clicked` (`os`, `arch`, `version`, `from`: sección);
  `site_github_clicked`; `site_music_toggled` (`on`); `site_story_step` (paso 1–3 alcanzado);
  `site_support_clicked` (`via`: `paypal`/`deuna`; Ko-fi y Sponsors quedaron fuera); `site_copy_for_ai` (`page`,
  `action`: `copy`/`markdown`/`chatgpt`/`claude`); `site_consent` (`accepted`, se manda
  solo si acepta). Sin grabación de sesiones ni autocaptura de texto
  (`autocapture: false`, `disable_session_recording: true`, `mask_all_text: true`).
- **Banner de cookies** (componente propio, estilo de la landing, también en `/manual/` y
  `/wiki/`): texto corto («Usamos cookies para saber cuánta gente visita y descarga
  Taki. Nada de anuncios.»), «Aceptar» y «Rechazar» del mismo tamaño, y enlace a la
  política. La elección se guarda en `localStorage` (`taki-consent`, con la versión de la
  política) y se puede cambiar en el pie («Preferencias de cookies»). Si cambia la
  versión de la política, se vuelve a preguntar. Respeta `Do Not Track` / `Global
  Privacy Control`: si están activos, se trata como «Rechazar» sin mostrar el banner.
- **Legal:** nueva sección en `docs/legal/privacidad.md` para el sitio (qué cookies, qué
  eventos, PostHog en EE. UU., cómo retirar el consentimiento), con versión propia del
  sitio, y página `/privacidad` que la publica. Si se cambia el texto de la app, se sube
  `VERSION` en `terms.rs` como pide `AGENTS.md`. Los eventos se anotan en
  `docs/ANALYTICS.md` en una tabla «Sitio web».
- **Fuera de alcance:** unir la visita del sitio con la compu que instala Taki (pediría
  pasar un identificador al instalador).

## Pruebas

- `apps/site` entra en `bash scripts/check.sh`: `astro check`, build y e2e con Playwright
  (escritorio y `devices["iPhone 14"]`): el hero pinta el título y el botón de descarga; la
  sección de pasos cambia de paso al bajar; con `reducedMotion: "reduce"` no hay canvas 3D
  y los clips se ven; la música no suena sin tocar el botón; sin scroll lateral en el
  celular; sin «Aceptar» no se pide nada a PostHog ni hay cookies (se revisan las
  peticiones y `document.cookie`), y tras «Aceptar» sale `$pageview` con `surface: "site"`; `robots.txt`, `llms.txt`, `sitemap-index.xml` existen; el JSON-LD es válido.
- Lógica pura (detectar el sistema, elegir el instalador, leer `beats.json`, decidir si se
  carga el 3D, leer y versionar el consentimiento) en `apps/site/src/lib/*.ts` con `*.test.ts` en `bun test`.
- Revisión de capturas del hero y de cada paso, no solo que pasen las pruebas.

## Fuera de alcance

Traducción al inglés, modelos 3D detallados (las pantallas cargan el peso, no los
modelos), los personajes nuevos y cambiar la app.
