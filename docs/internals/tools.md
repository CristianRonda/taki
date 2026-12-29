---
title: "Herramientas y paquetes"
---

Qué usa Taki para cada cosa. Casi todo el trabajo pesado lo hacen programas que
Taki llama como procesos (`tokio::process::Command`, con `kill_on_drop`), no
bibliotecas enlazadas: así se instalan y actualizan solos desde el Doctor, y si uno
se cuelga no se lleva al servidor.

## Programas en la compu

Los instala el Doctor con `scripts/install/*.sh` (y `.ps1` en Windows) en
`<datos>/bin`. Taki los busca primero ahí, después en Homebrew (`/opt/homebrew/bin`,
`/usr/local/bin`) y en el `PATH`.

| Programa                        | Para qué                                                                                                                                                                                     | Dónde se usa                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **yt-dlp**                      | Metadatos del video (`--dump-single-json`), búsqueda sin API key (`ytsearchN:` en modo plano) y descarga del audio (`-f bestaudio[ext=m4a]/bestaudio`).                                      | `ytdlp.rs`, `ytsearch.rs`                                      |
| **ffmpeg**                      | Todo lo de audio: el filtro rápido sin voz, pasar a WAV de 16 kHz para Whisper, decodificar a `f32` para la melodía, guardar las pistas separadas en AAC.                                    | `instrumental.rs`, `melody.rs`, `separate.rs`, `transcribe.rs` |
| **audio-separator**             | Separación de voz con IA (modelos de UVR). Modelo por defecto: `vocals_mel_band_roformer.ckpt` (Mel-Band RoFormer). Se instala con `uv` en un Python 3.11 propio, dentro de `bin/separator`. | `separate.rs`, `install-separator.sh`                          |
| **whisper.cpp** (`whisper-cli`) | Reconocer lo que se canta, en la compu. Modelo `ggml-large-v3-turbo-q5_0.bin` (~550 MB); si no está, `ggml-base.bin`. Con `--dtw` da el tiempo de cada palabra.                              | `transcribe.rs`                                                |
| **SpeechBrain** (ECAPA-TDNN)    | La «huella» de la voz de cada línea, para saber quién canta en un dúo. Modelo `speechbrain/spkrec-ecapa-voxceleb` (~80 MB), en el mismo Python de la separación.                             | `voices.rs`, `voices.py`                                       |
| `taskpolicy -b` / `nice -n 10`  | Bajar la prioridad de lo pesado (separación, Whisper, ffmpeg, voces) para que la compu no se ponga lenta. En Windows, `BELOW_NORMAL_PRIORITY_CLASS`.                                         | `tools.rs` (`heavy`)                                           |

## Servicios en internet

Todos gratis. Solo Groq pide una key, y es opcional.

| Servicio                  | Para qué                                                                                                                                                                          | Notas                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| **YouTube oEmbed**        | Título y canal en menos de 1 s, para que la canción entre a la cola antes de los metadatos completos.                                                                             | `quick_metadata`                            |
| **LRCLIB** (`lrclib.net`) | Letras con tiempos (`syncedLyrics`, formato LRC) o sin ellos (`plainLyrics`). `/api/get` exacto y `/api/search`.                                                                  | `lyrics.rs`; `TAKI_LRCLIB_URL` para pruebas |
| **iTunes Search**         | Disco, año, género y portada de 600×600 en una sola consulta. Tienda de EE. UU. y, si ahí no está el disco original, la de México.                                                | `catalog.rs`; `TAKI_ITUNES_URL`             |
| **MusicBrainz**           | Completa géneros (etiquetas más finas: «bachata» en vez de «Latin») y el año más antiguo. Máximo una consulta por segundo: Taki espera 1,1 s entre consultas y reintenta los 503. | `catalog.rs`; `TAKI_MUSICBRAINZ_URL`        |
| **Cover Art Archive**     | Portada del disco elegido en MusicBrainz, si iTunes no trajo.                                                                                                                     | `front-250`                                 |
| **Groq**                  | Opcional. Transcribir con Whisper en la nube (más rápido que en la compu) y generar preguntas de trivia. La key se guarda en el llavero del sistema.                              | `transcribe.rs`, `ai.rs`, `trivia_ai.rs`    |
| **Wikipedia**             | Artículos de la canción y del artista para las preguntas de la trivia; `taki-core/extract.rs` elige las oraciones curiosas antes de mandarlas a la IA.                            | `trivia_ai.rs`                              |

## Crates de Rust

| Crate          | Qué hace                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taki-core`    | Reglas: la sala (`room/`), el protocolo, el puntaje (`score.rs`), la sincronía (`sync.rs`), los géneros (`genre.rs`), equipos y trivia. Solo depende de `serde`, `ts-rs`, `uuid`, `rand` y `thiserror`.                   |
| `taki-media`   | El camino de la canción (`pipeline.rs`) y todo lo que llama a programas o servicios. SQLite con `rusqlite` (con la biblioteca de SQLite incluida), HTTP con `reqwest`, llavero con `keyring`, paquetes `.taki` con `zip`. |
| `taki-server`  | `axum` (HTTP y WebSocket), `axum-server` + `rustls` + `rcgen` (HTTPS con certificado propio, para que los celulares puedan usar el micrófono), `qrcode`, `tower-http`.                                                    |
| `taki-doctor`  | Revisiones y arreglos (`checks.rs`), `sysinfo` para la memoria y el disco.                                                                                                                                                |
| `taki-logging` | `tracing` + `tracing-appender`: logs JSON por día y reportes de fallas.                                                                                                                                                   |
| `ts-rs`        | Exporta los tipos de Rust a TypeScript (`packages/protocol/src/generated`). `cargo test` los regenera.                                                                                                                    |

## Web (`apps/web`)

React 19 y Vite 7, sin librería de componentes ni de estado: un `useTaki` con el
WebSocket y el `RoomView`. `three` dibuja el escenario 3D de la TV. Los colores y
la letra salen de `packages/design-tokens` (`tokens.json` → `tokens.css`). Playwright
corre las pruebas de punta a punta (con el servidor en modo demo) y saca las
capturas del manual.

## Las mismas ideas, en dos lados

Algunos algoritmos están escritos dos veces, en Rust y en TypeScript, para correr
en la compu y en el celular:

| Algoritmo            | Rust                       | TypeScript                  |
| -------------------- | -------------------------- | --------------------------- |
| YIN (tono de la voz) | `taki-media/src/melody.rs` | `apps/web/src/lib/pitch.ts` |
| Hz → cents MIDI      | `melody::hz_to_cents`      | `pitch.ts`                  |

Si cambias uno, cambia el otro y sus tests.
