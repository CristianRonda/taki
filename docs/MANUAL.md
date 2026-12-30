---
title: "Manual de usuario"
---

El manual (`apps/manual`) es para quien usa Taki: quien arma la noche, los invitados y
quien maneja la biblioteca. Este `docs/` es para quien desarrolla.

- `bun run manual`: el manual en <http://localhost:4331/manual/> (el buscador solo funciona con
  `bun run manual:build` y `bun run --cwd apps/manual preview`).
- `bun run manual:capturas`: vuelve a sacar las capturas (necesita `bun run build`
  antes, porque usa la web compilada).

Es [Astro Starlight](https://starlight.astro.build) 5.18 + Starlight 0.37 (los mismos
del manual de kiosk-platform). Es un sitio estático con buscador (Pagefind, sin
servicios) y usa los colores y la letra de `packages/design-tokens`. Es solo oscuro,
como la app (`src/components/ThemeProvider.astro`).

## Contenido

- **Por pantalla**: cada página dice si estás en la compu, la TV o el celular, y qué
  necesitas (ser el anfitrión, por ejemplo).
- **Capturas con números**: los recuadros dorados marcan los pasos que explica el texto,
  en el mismo orden.
- **Cada página termina con sus preguntas frecuentes**. Además hay **Problemas comunes**
  (con el texto exacto de cada mensaje), **Privacidad y seguridad** y un **Glosario**.
- **Los textos de botones y mensajes son los de la app**, sacados del código
  (`apps/web/src` y los `#[error]` de `taki-core`). Si cambia un texto en la app,
  cámbialo también en el manual.
- Español ecuatoriano con tuteo, sin emoji.

El glosario está en `src/glossary.mjs`. De ahí salen la página Glosario y el globo con la
definición sobre la primera aparición de cada término en cada página
(`src/plugins/rehype-glossary.ts`).

## Capturas

Se generan con Playwright, nunca a mano: `apps/web/manual-captures/*.capture.ts`, con la
config `apps/web/playwright.manual.config.ts`. Las imágenes van, en WebP, a
`apps/manual/src/assets/capturas/` y se commitean.

- **El servidor real en modo demo** (puerto 7795), con datos en una carpeta temporal:
  cada corrida parte de la sala vacía. `TAKI_PUBLIC_HOST=taki.local`, para que no
  aparezca la IP de la casa.
- **Celular a 390 × 844** (las imágenes `cel-*` se muestran angostas y centradas), **TV a
  1600 × 900** y **admin a 1440 × 900**.
- **Las marcas** (`support/annotate.ts`, copiado del kiosk): son `box`, `arrow` y
  `badge`, en el dorado de Taki, dibujadas en un SVG encima de la página. Si una marca
  apunta a algo que no está, la tanda no se corta: sale `[manual] marca sin elemento` en
  el log.
- **Antes de cada captura se limpia**: se cortan las animaciones (queda su estado
  final), se esconden los avisos pasajeros (`.toast`, salvo `{ toasts: true }`) y la
  carpeta temporal se muestra como una carpeta normal de Taki.
