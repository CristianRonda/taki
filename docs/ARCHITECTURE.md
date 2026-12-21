# Arquitectura

```
 Celulares (navegador)          Compu conectada a la TV
 ┌──────────────┐         ┌──────────────────────────────────────────┐
 │ /join /phone │◀──WS───▶│ taki-server (axum, 7777 y HTTPS 7443)    │
 └──────────────┘  HTTP   │  ├─ /ws        sala en vivo (JSON)        │
                          │  ├─ /api/*     Doctor, logs, biblioteca…  │
 ┌──────────────┐         │  ├─ /media/*   audio (con Range)          │
 │ /tv  (ventana│◀──WS───▶│  └─ /*         web compilada (apps/web)   │
 │ Tauri o nav.)│         │                                          │
 └──────────────┘         │ taki-core   reglas (Room)                │
                          │ taki-media  yt-dlp · LRCLIB · MusicBrainz ·
                          │             Groq/whisper · YIN · SQLite  │
                          │ taki-doctor revisiones + scripts/install │
                          │ taki-logging logs + reporte              │
                          └──────────────────────────────────────────┘
```

## Principios

- **Las reglas viven en `taki-core`** y no tocan red, disco ni reloj: todo
  recibe `now` y se prueba con tests (turnos, permisos, dúos, reacciones,
  reconexión, votos, revelación, Los Premios, puntaje de voz, géneros…).
  La noche más allá de la cola está en `room/night.rs`; el puntaje de voz en
  `score.rs`; géneros y categorías en `genre.rs`.
- **Un solo estado, muchos espectadores.** El servidor guarda una `Room`; cada
  cambio manda `RoomView` completo a todos. Simple y sin desincronizaciones.
  Mensajes puntuales (error, duplicado, «agregada») van solo a quien los pidió.
- **Tipos compartidos.** `ClientMsg`, `ServerMsg` y los modelos se definen en
  Rust y se exportan a TypeScript con `ts-rs` (`cargo test` los regenera en
  `packages/protocol/src/generated`). Si cambias el protocolo, commitea esos archivos.
- **Logs en todos lados.** Ver [DEBUGGING.md](DEBUGGING.md).

## Flujo de una canción

1. El celular manda `addSong { url }`.
2. `taki_core::youtube::video_id` reconoce el link (youtu.be, watch, shorts, music…).
3. Si ya está en la cola (mismo video, o misma canción según `genre::song_key`)
   o ya está bajada en la biblioteca con otro link → `duplicate` y el celular
   ofrece unirse a dúo, cantarla después, usar la ya lista o «No es la misma»
   (`force`).
4. `Pipeline::lookup`: metadatos (biblioteca o `yt-dlp --dump-single-json`).
5. Entra a la cola como `preparing` y en segundo plano `Pipeline::prepare`:
   descarga (con %); a la vez letra (LRCLIB → Groq → whisper.cpp) y género/año
   (YouTube → MusicBrainz); pista sin voz: con IA si el Doctor instaló la
   separación (`separate.rs`: `audio-separator` + Mel-Band RoFormer, deja
   `<id>.instrumental.m4a` y `<id>.vocals.m4a`), si no con el filtro rápido de
   ffmpeg; melodía de referencia con YIN, de la voz separada si existe
   (`<id>.vocals.melody2.json`) o de la mezcla (`<id>.melody2.json`). La letra se
   alinea sola con los arranques de la voz separada (`taki_core::sync`; el
   desfase queda en `songs.lyrics_offset_ms` y se corrige a mano con
   `nudgeLyrics`). Las canciones guardadas antes de instalar la separación se
   separan solas en segundo plano. Si algo secundario falla sigue igual y lo deja en el log.
6. `ready` → si la noche empezó y no suena nada, `UpNext` con 20 s para
   «¡Estoy listo!». Si no responde, baja **un** puesto (solo una vez) y pasa el siguiente.
7. `Playing`: la TV pide `/api/songs/{id}` (letra + audio) y `/melody` (guía de
   tono), reproduce y cada 1,5 s manda `position`. El celular de quien canta
   escucha el micrófono (solo por HTTPS), detecta el tono y manda `voice`
   (frames de 100 ms); `VoiceTracker` responde con el puntaje en vivo
   (`ServerMsg::Voice`) para la TV y el celular. El público vota en secreto.
8. Al terminar: `Results` (10 s más para votar), puntajes por persona, ranking y,
   si quien cantó quiere, `Reveal` en la TV o `myVotes` solo para su celular.
   El servidor guarda récords y estadísticas en la biblioteca.
9. `Los Premios` (5 categorías votadas) y `Tribune` (Los premios de la tribuna)
   los empieza y cierra el anfitrión.

## Biblioteca (`/admin`)

Pantalla de la compu (los celulares reciben 403: `admin.rs` solo acepta
loopback) para revisar y corregir canciones: lista con portada, agrupada por
artista, disco, año (década) y género; «Con problemas» usa
`taki_media::library::issues` (sin letra, letra sin tiempos, título con ruido,
voz sin IA, sin género/año/disco/portada). «Volver a analizar»
(`Pipeline::reanalyze`) limpia el título y busca de nuevo lo que falte sin
volver a bajar el audio. Disco y portada salen de MusicBrainz (el disco
original más antiguo, `pick_release`) y Cover Art Archive; si no hay, la
miniatura del video. Se guardan en `songs.album` y `songs.cover`
(`/media/<id>.cover.jpg?v=…`, con versión para que el navegador no muestre
una vieja). El catálogo es iTunes primero (disco, año, género y portada en una
consulta) y MusicBrainz para completar.

Filtros, orden, grupos y páginas los hace el servidor (`taki_media::browse`):
`/api/admin/songs?q&sort&genre&decade&year&artist&album&issues&page&size` y
`/api/admin/groups?by=artist|album|decade|genre`. En el celular, la búsqueda y
la lista por género van de a 30 con «Ver más».

**Géneros** (`/api/admin/genres`): tabla `genres` con ~60 de fábrica
(`taki_core::genre::default_genres`) y los que crea el usuario. Cada uno tiene
palabras clave y un tema visual. `classify_genre` elige el de la palabra clave
más específica entre las etiquetas (iTunes, MusicBrainz, YouTube); la canción
guarda el género en `songs.style` y su tema en `songs.genre`.

## Voces (canciones de varios cantantes)

Los artistas acreditados (iTunes, el campo artista de YouTube o el «ft.» del
título) se vuelven las voces de la canción (`Song.voices`). Con la voz ya
separada, `taki_media::voices` saca la huella de cada línea con ECAPA-TDNN
(SpeechBrain, ~85 MB, se instala con la separación y corre en la compu) y la
agrupa (`assign`: aglomerativo con dos grupos de más para lo hablado y los
coros). El resultado (`songs.parts_json`, una voz por línea o -1 = todos) se
corrige en el editor de voces de la Biblioteca. Al cantar, cada quien elige su
voz (`QueueItem.roles`, `joinDuo { role }`, `setRole`); caben tantas personas
como voces (hasta 4). En la web, `lib/parts.ts::whoSings` decide quién canta
cada línea (sin voces: el reparto A, B, juntos de siempre).

## Permisos

| Acción | Quién |
| --- | --- |
| Empezar la noche, mover canciones, pasar el anfitrión | Anfitrión o TV |
| Quitar una canción | Quien la agregó, anfitrión o TV |
| Pausar, seguir, saltar | Quien canta, anfitrión o TV |
| Reaccionar | Cualquiera que no esté cantando (1 por segundo) |
| Configurar la noche, abrir la sala, vista y cámara, Los Premios, corregir géneros | Anfitrión o TV |
| Voz guía | Quien canta, anfitrión o TV |
| Votar | Quien no canta esa canción (hasta 10 s después de terminar) |
| Revelar votos | Quien cantó (o quien ganó el premio) |

El anfitrión es quien escanea el **QR de anfitrión** de la TV (el QR cambia
después de usarse). Si se desconecta más de 30 s, pasa a quien llegó primero.

## Modo demo

`TAKI_DEMO=1` cambia `YoutubeSource` por `DemoSource`: tres canciones
inventadas que se generan en el momento (WAV con melodía y letra
sincronizada). Cualquier link de YouTube válido «funciona». Lo usan los tests,
Docker y la prueba e2e.

## Variables de entorno

| Variable | Para qué |
| --- | --- |
| `TAKI_PORT` | Puerto (7777). |
| `TAKI_DEMO` | `1` = modo demo. |
| `TAKI_DATA_DIR` | Carpeta de datos (por defecto la del sistema: `~/Library/Application Support/Taki`, `%APPDATA%\Taki`). |
| `TAKI_WEB_DIR` | Web compilada (por defecto la busca junto al binario o en `apps/web/dist`). |
| `TAKI_PUBLIC_HOST` | Dirección que se pone en el QR (útil en Docker). |
| `TAKI_LOG` | Filtro de logs estilo `RUST_LOG` (ej. `debug`). |
| `TAKI_YTDLP`, `TAKI_FFMPEG` | Ruta a esos programas si no están en la carpeta de Taki ni en el PATH. |
| `TAKI_ROOM_CODE` | Fijar el código de la sala (tests). |
| `TAKI_DEMO_DELAY_MS` | Cuánto tarda la «descarga» en modo demo. |
| `TAKI_HTTPS_PORT` | Puerto HTTPS para el micrófono de los celulares (7443). |
| `TAKI_GROQ_KEY` | Key de Groq sin llavero (Docker, pruebas). Normalmente se guarda desde el Doctor. |
| `TAKI_GROQ_URL`, `TAKI_MUSICBRAINZ_URL` | Cambiar esos servicios (pruebas). |

## Carpeta de datos

```
Taki/
├── bin/        yt-dlp, ffmpeg y whisper.cpp (+ ggml-base.bin) del Doctor
├── songs/      audio bajado (<id>.m4a), pista sin voz y <id>.melody.json
├── tls/        certificado HTTPS propio (se rehace si cambia la IP)
├── demo/       biblioteca aparte del modo demo
├── logs/       taki.log.AAAA-MM-DD (JSON, 14 días) y crash-*.txt
└── taki.db     biblioteca SQLite v2: canciones (género, año, récord),
                jugadores (canciones, mejor voz) y ajustes (último anfitrión)
```
