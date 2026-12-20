# Taki — guía para agentes

Karaoke para la casa (Tauri + Rust + React). Mapa del repo en `README.md`,
diseño técnico en `docs/ARCHITECTURE.md`, logs en `docs/DEBUGGING.md`.

## Comandos

- `bash scripts/check.sh` — todo: fmt, clippy, tests Rust y JS, build web, Doctor, e2e. Correrlo antes de commitear.
- `bash scripts/check.sh --quick` — sin la prueba en navegador.
- `bash scripts/dev.sh --demo` — servidor + Vite, sin internet.
- `cargo test --workspace` — tests Rust; **también regenera** los tipos TS en `packages/protocol/src/generated` (commitearlos).
- `bun test packages apps/web/src` — tests JS.
- `cd apps/web && ./node_modules/.bin/playwright test --trace off` — e2e (levanta el servidor en modo demo solo).

## Convenciones

- Código, archivos y variables en inglés; comentarios, logs, errores y textos de la app en **español ecuatoriano con tuteo** («Pega el link», «Toca», «Escanea»). **Nunca voseo** («pegá», «tocá», «podés»).
- Las reglas del juego van en `taki-core` (sin red, disco ni reloj real: reciben `now`), con tests.
- Cada error que llegue al usuario: mensaje corto y amable en la UI y el detalle técnico en el log (`tracing::error!(error = %format!("{e:#}"), …)`).
- Colores y tipografía solo desde `packages/design-tokens` (`var(--brand)`, `var(--player-1)`…); `tokens.json` es la fuente. Tras editarlo: `bun run tokens`.
- Si cambias `ClientMsg`/`ServerMsg`/modelos: `cargo test` y commitea los `.ts` generados.
- Nada de bloquear el mutex de la sala dos veces en la misma expresión (`st.room()` dentro de algo que ya lo tiene) — ya causó un deadlock.

## Git

- Commits en español, formato convencional (`feat: …`, `fix: …`). Sin línea `Co-Authored-By`.
- No hacer push ni tags sin que el usuario lo pida.
