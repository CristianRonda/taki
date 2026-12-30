# Taki — guía para agentes de IA

Esta guía es para cualquier agente de programación (Claude Code, Codex, Cursor, Copilot,
Gemini…) que trabaje en Taki. Léela entera antes de tocar algo. `CLAUDE.md` la importa.

> **Licencia.** Taki es código abierto con la licencia AGPL-3.0 ([LICENSE](LICENSE)) y una
> licencia comercial aparte ([LICENSING.md](LICENSING.md)). Por eso cada contribución pasa
> por el CLA ([CLA.md](CLA.md)): no metas código copiado de otros proyectos salvo que su
> licencia sea compatible con la AGPL-3.0 **y** con la licencia comercial (MIT, BSD,
> Apache-2.0 o ISC), y anota de dónde viene.

## Qué es Taki

Karaoke para la casa. La compu (app de escritorio con Tauri, o el binario `taki`) se conecta
a la TV y hace de servidor en la WiFi; los celulares de los invitados entran con un QR,
agregan canciones con un link de YouTube y cantan con la letra a tiempo y su voz puntuada en
vivo. La música, la biblioteca y los nombres se quedan en la compu.

Para entender más: [README.md](README.md) (qué hace y el mapa), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
(piezas, principios, variables de entorno), [docs/README.md](docs/README.md) (wiki técnica),
[docs/DEBUGGING.md](docs/DEBUGGING.md) (logs) y [docs/ROADMAP.md](docs/ROADMAP.md) (qué viene).

## Comandos

| Para…                                                                                      | Corre                                                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Antes de commitear: fmt, clippy, tests, build, Doctor y e2e de lo que cambió               | `bash scripts/check.sh`                                                                          |
| Todo, aunque no haya cambiado (lo que corre la CI; antes del merge a `main`)               | `bash scripts/check.sh --all`                                                                    |
| Lo mismo sin la prueba en navegador                                                        | `bash scripts/check.sh --quick`                                                                  |
| Servidor + Vite sin internet (modo demo)                                                   | `bash scripts/dev.sh --demo`                                                                     |
| Tests Rust (**también regenera** los tipos TS del protocolo)                               | `cargo test --workspace`                                                                         |
| Tests JS                                                                                   | `bun test packages apps/web/src`                                                                 |
| e2e (levanta el servidor en modo demo solo)                                                | `cd apps/web && ./node_modules/.bin/playwright test --trace off`                                 |
| Colores y tipografía, tras editar `tokens.json`                                            | `bun run tokens`                                                                                 |
| El sitio entero (landing, manual y wiki) en `dist-site/`                                   | `bash scripts/build-site.sh`                                                                     |
| Publicar el sitio en taki.de-ley.com (lo hace solo `.github/workflows/site.yml` en `main`) | `SITE_URL=https://taki.de-ley.com bash scripts/build-site.sh && npx wrangler@4 deploy` (Node 22) |
| Pruebas del sitio (antes, `bash scripts/build-site.sh`)                                    | `cd apps/site && ./node_modules/.bin/playwright test --trace off`                                |

La e2e usa la web **compilada**: si corres una prueba suelta, antes `bun run build`.

## Módulos y hacia dónde van las dependencias

```text
apps/desktop (Tauri) ──► taki-server ──► taki-media ──► taki-core
                              │               │
                              ├──► taki-doctor │
                              └──► taki-logging ◄┘   (todos usan taki-logging)

apps/web ──► packages/protocol (tipos generados desde Rust)
         └─► packages/design-tokens (colores y tipografía)
```

Las flechas van en un solo sentido: `taki-core` no conoce a nadie; `taki-server` conoce a todos.

| Módulo                     | Qué va ahí                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Qué **no** va ahí                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `crates/taki-core`         | Reglas del juego: sala, jugadores, cola, turnos, permisos, reacciones, puntaje, Equipos, Trivia, géneros, limpieza de títulos. Todo con tests.                                                                                                                                                                                                                                                                                                                                                                                                 | Red, disco, reloj real (`now` llega como parámetro), `tokio`, `axum`. |
| `crates/taki-media`        | Canciones: yt-dlp, metadatos (MusicBrainz), letras (LRCLIB, Groq, whisper.cpp), separación de voz, melodía, biblioteca SQLite, paquetes `.taki`, IA de la trivia, modo demo.                                                                                                                                                                                                                                                                                                                                                                   | Rutas HTTP, WebSocket, estado de la sala.                             |
| `crates/taki-doctor`       | Revisar la compu y los arreglos de un clic.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Lógica del juego.                                                     |
| `crates/taki-logging`      | Logs (consola, archivo, memoria), reporte de debug, métricas (`metric`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Dependencias de otros crates de Taki.                                 |
| `crates/taki-server`       | El binario `taki`: estado (`state.rs`), WebSocket (`ws.rs`), API (`api.rs`, `admin.rs`), trabajos en segundo plano, términos, telemetría, TLS, `guard.rs` (Host y Origin), `mcp/` (agentes). Une todo.                                                                                                                                                                                                                                                                                                                                         | Reglas del juego (van a `taki-core`).                                 |
| `apps/web/src/tv`          | La pantalla de la TV (`/tv`): Doctor, noche, canto, escenario 3D, espera, equipos, trivia.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |                                                                       |
| `apps/web/src/phone`       | El celular (`/join`, `/phone`): entrar, agregar, anfitrión, mi noche, equipos, trivia.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |                                                                       |
| `apps/web/src/admin`       | La biblioteca en la compu (`/admin`): canciones, editor de letra, géneros, trivia, IA, personas.                                                                                                                                                                                                                                                                                                                                                                                                                                               |                                                                       |
| `apps/web/src/ui`          | Piezas compartidas entre pantallas (Segmented, Feedback, personajes, reacciones).                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Cosas de una sola pantalla.                                           |
| `apps/web/src/lib`         | Lógica sin pantalla (API, logger, cálculos) con su `*.test.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | JSX.                                                                  |
| `packages/protocol`        | Tipos del WebSocket **generados** (`src/generated`, no se editan a mano) y el cliente con reconexión.                                                                                                                                                                                                                                                                                                                                                                                                                                          |                                                                       |
| `packages/design-tokens`   | `tokens.json` es la fuente; de ahí salen el CSS y el TS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |                                                                       |
| `packages/site-kit`        | Lo que comparten la landing, el manual y la wiki: la ruta base en los enlaces, la revisión de enlaces rotos y lo de IA (`.md` de cada página, `llms.txt` y el botón «Copiar para IA»).                                                                                                                                                                                                                                                                                                                                                         | Cosas de una sola página.                                             |
| `apps/site`                | La landing (`/`) y las páginas del sitio público. Se arma junto con el manual y la wiki en `dist-site/` (`scripts/build-site.sh`). Los textos de las secciones salen de `src/lib/content.ts` (el JSON-LD también, así que se cambian en un solo lugar; el pie y el 404 llevan los suyos). Three.js y Lenis se cargan con `import()` solo si el equipo aguanta; nada de GSAP (licencia) ni de los personajes de Taki. La música de fondo («Ponle música») es original y sale de `scripts/music.py --final` (`public/audio/`, con `beats.json`). | Lógica de la app.                                                     |
| `apps/manual`, `apps/wiki` | Manual de usuario (`/manual/`) y wiki técnica (`/wiki/`) del mismo sitio (Astro Starlight). La wiki publica `docs/`. Los enlaces de Markdown que empiezan con `/` reciben la ruta base solos (`packages/site-kit`).                                                                                                                                                                                                                                                                                                                            |                                                                       |
| `scripts/install`          | Instaladores (`.sh` y `.ps1`) que usa el Doctor.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |                                                                       |

**Dónde poner algo nuevo:** si es una regla («quién puede saltar», «cuántos puntos da»),
en `taki-core` con su test. Si habla con internet, el disco o un programa externo, en
`taki-media` (o `taki-doctor` si es de la compu). Si es una ruta o un mensaje, en
`taki-server`, que solo llama a los otros. En la web, cada pantalla en su carpeta; lo que
usen dos pantallas, en `ui/` o `lib/`.

## Estilo de código

### General

- **Código, nombres de archivos y variables en inglés.** Comentarios, logs, errores y
  textos de la app en **español ecuatoriano con tuteo** («Pega el link», «Toca»,
  «Escanea»). **Nunca voseo** («pegá», «tocá», «podés»).
- Los comentarios explican **por qué**, no qué: cuentan la decisión o el problema que
  evitan («Se escucha sin `passive` para poder frenarlo: si no, en la Mac…»).
- Funciones cortas y con nombre claro antes que comentarios largos. Nada de código muerto
  ni `TODO` sin dueño: si queda algo pendiente, va a la [hoja de ruta](docs/ROADMAP.md).
- Ancho de línea: 140 (`rustfmt.toml` y `.prettierrc`).

### Rust

- `cargo fmt` y `cargo clippy --workspace --all-targets -- -D warnings` sin avisos.
- Errores: `anyhow` en el servidor y los programas; `thiserror` en `taki-core` y
  `taki-media` cuando quien llama necesita distinguir el error.
- Logs con `tracing` y campos con nombre (`tracing::info!(song = %id, "…")`), nunca
  `println!`. Nada de datos personales en los logs (la telemetría los limpia, pero no
  cuentes con eso).
- Tests junto al código (`#[cfg(test)] mod tests`) o en `*_tests.rs` si son muchos.
  Las reglas de `taki-core` siempre llevan test.
- **El mutex de la sala nunca se bloquea dos veces en la misma expresión** (`st.room()`
  dentro de algo que ya lo tiene): ya causó un deadlock. Toma lo que necesitas en un
  bloque `{ }`, suéltalo y luego sigue.
- Si cambias `ClientMsg`, `ServerMsg` o los modelos: `cargo test` y commitea los `.ts`
  regenerados en `packages/protocol/src/generated`.

### TypeScript y React

- `tsc` en modo estricto (`strict`, sin variables ni parámetros sin usar) y Prettier.
- Componentes de función con hooks. Estado en el componente que lo usa; lo compartido por
  props o un hook en `lib/`. Lógica pura fuera del componente y con test en `*.test.ts`.
- Los tipos del servidor vienen de `@taki/protocol`; no los copies a mano.
- Cada elemento que use una prueba lleva `data-testid`; los botones solo con ícono llevan
  `aria-label`.

### CSS y diseño

- **Colores y tipografía solo desde `packages/design-tokens`** (`var(--brand)`,
  `var(--player-1)`…), nunca un hex suelto. `tokens.json` es la fuente; tras editarlo,
  `bun run tokens`.
- Un `.css` por pantalla (`tv.css`, `phone.css`, `admin.css`) y uno por pieza compartida en `ui/`.
- Celular: `@media (max-width: 760px)`. Todo tiene que caber sin scroll de lado (hay una
  e2e que mide el ancho del admin en un iPhone).
- El admin usa el estilo plano de la página; las piezas nuevas copian a sus vecinas, no
  el vidrio con brillo de la TV.
- Respeta `prefers-reduced-motion` en toda animación nueva.

## Errores que ve la gente

Cada error que llegue al usuario lleva un mensaje corto y amable en la UI, y el detalle
técnico en el log:

```rust
tracing::error!(error = %format!("{e:#}"), song = %id, "No se pudo bajar la canción");
```

## Pruebas

- Antes de commitear: `bash scripts/check.sh` en verde. Mira qué cambió (`scripts/check-scope.ts`) y se salta lo que no toca: con solo la landing, no corre Rust ni la e2e de la app. Antes de un merge a `main`, `--all`.
- Un arreglo de un error lleva un test que fallaba antes del arreglo.
- Algo que se ve en pantalla lleva su e2e en `apps/web/e2e` (los specs y su servidor
  están en `playwright.config.ts`). En el celular, prueba con `devices["iPhone 14"]`.
- Revisa las capturas, no solo que pasen las pruebas: un diseño roto también es un error.

## Seguridad y privacidad

- **Nunca** imprimas, copies ni commitees claves: `.env` (con `POSTHOG_API_KEY`) está en
  `.gitignore`. La clave de Groq va en el llavero del sistema.
- El servidor solo acepta pedidos de la casa (`guard.rs` revisa `Host` y `Origin`); no lo
  debilites.
- La telemetría (PostHog) no manda nombres, títulos, letras, audio, IP ni correos; si
  agregas un evento, sigue esa regla y anótalo en [docs/ANALYTICS.md](docs/ANALYTICS.md).
- Los textos legales están en `docs/legal/`; si los cambias, sube `VERSION` en
  `crates/taki-server/src/terms.rs` para que se vuelvan a pedir.
- No borres datos del usuario ni la carpeta de datos (`.data`); en pruebas usa una carpeta temporal.

## Git y documentación

- Commits en español, formato convencional (`feat: …`, `fix: …`, `docs: …`, `test: …`).
  Sin línea `Co-Authored-By`.
- **No hagas push ni tags sin que el usuario lo pida.** No commitees `marketing/` ni
  `apps/web/tsconfig.tsbuildinfo`.
- Lo que cambia para la gente va al [CHANGELOG](CHANGELOG.md), en «Nuevo» o «Arreglos» de
  la versión en curso. Lo que se planea, a la [hoja de ruta](docs/ROADMAP.md). Si cambian
  números o algoritmos, actualiza la wiki (`docs/`, `docs/internals/`); si cambia una
  pantalla, el manual.
