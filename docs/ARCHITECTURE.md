---
title: "Arquitectura"
---

![Las piezas de Taki y cómo se conectan](diagramas/arquitectura.svg)

El servidor (`taki-server`, axum) escucha en el 7777 y en HTTPS en el 7443 (para el
micrófono de los celulares): `/ws` es la sala en vivo, `/api/*` el Doctor, los logs
y la biblioteca, `/media/*` el audio (con `Range`) y el resto la web compilada
(`apps/web`). El detalle de cada algoritmo está en las páginas de
[Taki por dentro](README.md).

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
   (YouTube → iTunes → MusicBrainz); pista sin voz: con IA si el Doctor instaló la
   separación (`separate.rs`: `audio-separator` + Mel-Band RoFormer, deja
   `<id>.instrumental-ai.m4a` y `<id>.vocals.m4a`), si no con el filtro rápido de
   ffmpeg (`<id>.instrumental.m4a`); melodía de referencia con YIN, de la voz separada si existe
   (`<id>.vocals.melody2.json`) o de la mezcla (`<id>.melody2.json`). La letra se
   alinea sola con los arranques de la voz separada (`taki_core::sync`; el
   desfase queda en `songs.lyrics_offset_ms` y se corrige a mano con
   `nudgeLyrics`). Las canciones guardadas antes de instalar la separación se
   separan solas en segundo plano. Si algo secundario falla sigue igual y lo deja en el log.
   Paso a paso en [De un link a una canción lista](internals/song-pipeline.md).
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

## Letra de otra versión

LRCLIB elige la versión sincronizada de duración más parecida al video
(`lyrics::pick_track`) y se guarda cuánto duraba (`songs.lyrics_src_s`). Si
difiere más de 8 s o 6 % (`lyrics::other_version`), la letra es de otra
grabación (en vivo, dúo, remix): con la voz ya separada, `taki_media::resync`
la vuelve a poner en su lugar. Whisper (whisper.cpp local, `-ml 1 -sow -nfa
--dtw … -ojf`) da cada palabra con su tiempo; se alinean las palabras de la
letra con las oídas (Needleman–Wunsch con palabras parecidas) y cada línea
empieza en su primera palabra encontrada. Solo las que Whisper amontonó en el
mismo segundo toman los arranques de voz siguientes; las que no se oyen se
reparten entre sus vecinas. Si se oye menos del 35 % de la letra, no se usa y queda marcada
«Letra de otra versión» en la Biblioteca, donde también se puede elegir otra
versión de LRCLIB o marcar los tiempos tocando (`songs.lyrics_by`: lrclib,
ia, resync, manual).

**Tiempos de cada palabra: DTW.** Sin DTW, whisper.cpp con `-ml 1` hace
empezar cada palabra donde terminó la anterior: una nota larga («fuiste
tuuuu») o un silencio quedan dentro de la palabra siguiente, que sale segundos
antes (`resync::tighten` lo corregía a medias). Con DTW (`t_dtw` de cada token,
solo en el JSON completo `-ojf`) cada palabra empieza donde suena, 0,3 s antes
de lo que marca (`DTW_LEAD_MS`). Ojo: DTW no funciona con «flash attention» y
whisper.cpp lo apaga sin avisar: por eso `-nfa`. Medido en 26 canciones contra
letras de LRCLIB en las que coinciden 3 o más personas: error típico por línea
de 0,44 s a 0,19 s; líneas a menos de 1 s, de 75 % a 87 %.
Lo que oyó Whisper se guarda con versión (`HeardFile::v`): los archivos de
antes se vuelven a escuchar, y al pasar a DTW las revisiones automáticas
quedaron «por rehacer» (`by = whisper-old`) y la revisión arrancó sola, primero
con las que tenían problemas; las letras puestas por «Sincronizar con el audio»
con los tiempos de antes se vuelven a sincronizar solas.

### ¿La letra calza? (automático)

Con la voz separada, `taki_core::sync::fit` mide qué parte de las líneas
empieza donde arranca a cantar alguien (bien sincronizadas: 0,6–0,85; de otra
versión: ~0,4). `Pipeline::fix_lyrics` corre al preparar, al volver a analizar
y después de separar la voz en segundo plano: si la letra es de otra versión
(duración) o calza menos de 0,5, Whisper (large-v3-turbo si está) escucha la
voz y `taki_media::fromaudio` arma la letra con lo que se canta: quita los
bucles e inventos de Whisper y corrige cada frase con la línea de LRCLIB que
más se le parece (lo que no se parece a nada, como la charla de un en vivo, se
descarta). Se usa solo si calza claramente mejor (+0,1); si no, y es de otra
versión, se resincroniza. No toca una letra editada a mano (`lyrics_by =
manual`) ni una que ya salió del audio (`audio`).

En la Biblioteca: «Editar letra» (escuchar, cambiar texto, mover líneas o
toda la letra, «Aquí» para marcar tiempos), «Sacar la letra del audio»,
«Sincronizar con el audio» y «Elegir otra letra».

## Agregar muchas canciones

`/admin` → «Agregar canciones»: se pegan links y `taki-server::import` los
prepara de uno en uno (igual que la cola: audio, letra, voz separada, letra
revisada), con 3 s de pausa entre cada uno para no saturar YouTube. La lista
vive en memoria del servidor (`/api/admin/import`); se puede cerrar la pantalla.

## Espacio en disco

Por canción quedan el audio de YouTube (~130 kbps), la pista sin voz de la IA
(AAC 128 kbps, estéreo) y la voz separada (AAC 64 kbps, mono: solo para la voz
guía, la melodía y revisar la letra): ~8,5 MB. Más calidad que la de YouTube no
se oye. Las pistas de antes (192 kbps) se achican una vez al arrancar
(`AppState::spawn_compact_library`, `separate::compact`), salvo las que están
en la cola.

## Paquetes `.taki` (exportar e importar)

`/admin` → «Exportar e importar». Un `.taki` es un zip con `taki.json` (datos,
letra, quién la arregló, voces, etiquetas y los géneros que usan) y
`songs/<id>/…` (audio, pista sin voz, voz, melodía, portada; sin volver a
comprimir). Se exporta lo mismo que filtra la Biblioteca (todo, un género, un
artista, una década). Al importar (`taki_media::package::import`) no hay
duplicados: el mismo video se deja como está, salvo que el paquete traiga la
letra corregida (`manual`/`audio`) y la tuya no; otra versión de la misma
canción (mismo `song_key`) no se agrega. Los nombres de archivo del paquete se
validan (no pueden escribir fuera de la carpeta de canciones).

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

## Modo Equipos

Equipos que compiten ronda por ronda con la misma canción. Las reglas puras
están en `taki-core/src/teams.rs` (sorteo, relevo, pedazo de 1:30, puntaje,
filtro de voces) y su conexión con la sala en `room/teams.rs`: las canciones
propuestas son turnos de la cola (se preparan igual), pero en equipos
`advance()` no llama a nadie: cada ronda la arranca el anfitrión con
`teamsNext`. Diseño completo en [`MODO-EQUIPOS.md`](MODO-EQUIPOS.md).

## Modo Trivia

Preguntas con las canciones de la biblioteca. Las reglas están en
`taki-core/src/trivia.rs` (plantillas, puntos, voto del equipo, selección sin
repetir y las etapas de `TriviaGame`) y su conexión con la sala en
`room/trivia.rs`: mientras hay trivia, `advance()` no toca la cola y la fase de
la sala sigue en `Lobby`. Los equipos se arman con la misma pantalla de Equipos
(`TriviaGame.roster`). El servidor arma las preguntas en un hilo aparte
(`taki-server/src/trivia.rs`) y guarda el banco en SQLite. Diseño completo en
[`MODO-TRIVIA.md`](MODO-TRIVIA.md).

La IA (Groq) vive aparte: reglas puras en `taki-core/src/ai.rs`, llamadas y
registro de consultas en `taki-media/src/ai.rs` (`AppState.ai`), generadores en
`taki-media/src/trivia_ai.rs` y la tanda en segundo plano en
`taki-server/src/ai.rs`. Cada llamada pasa por `Ai::ready`, que revisa clave y
tope del mes antes de gastar.

## Pantallas de espera

Cada modo tiene su espera en la TV (`apps/web/src/tv/wait/`), sacada del canvas «Taki · Pantallas de espera»:

- **Libre**: vinilo o ecualizador, al azar en cada espera, mientras se prepara la canción que sigue.
- **Batalla**: reflectores mientras se vota; marquesina con cuenta regresiva antes de cada batalla.
- **Equipos**: las tarjetas respiran por turnos mientras se arman.
- **Trivia**: signos flotando o la ruleta con datos de la biblioteca, al azar.

Suena bajito la pista sin voz de una canción de la biblioteca (`GET /api/wait-music?prefer=…&not=…&chorus=…`): primero las sugeridas (la fila, la que se acaba de cantar), si no una al azar. Al 15 % (20 % mientras se vota), con fade de 2 s al entrar y 1,5 s al salir. Nunca la misma en dos esperas seguidas. Los datos de la ruleta salen de la base, sin IA (`GET /api/wait-facts`). Todo se mueve con transform y opacidad; con «reducir movimiento» queda quieto.

En el celular: «Te toca después de…» con un vinilo, estrellas mientras llegan los votos, signos flotando en la trivia y tu equipo que respira.

## Agentes de IA (MCP)

`taki mcp` (o la app con el argumento `mcp`) es un servidor MCP por stdio: JSON-RPC,
un mensaje por línea. Lo abre el agente (Claude, Codex, OpenCode, Cursor…) y no toca
la biblioteca por su cuenta: llama a la API del Taki que ya está abierto en
`http://127.0.0.1:<TAKI_PORT>`, así que pasa por las mismas reglas que la pantalla
de la biblioteca (`local_only` y `guard.rs`). Código en `crates/taki-server/src/mcp/`.

- **Herramientas**: estado, buscar en la biblioteca y en YouTube, agregar, ver la
  carga, corregir datos, sincronizar o volver a analizar, la revisión de letras y
  «Arreglar todas», Doctor, logs y reporte de debug.
- **Fuera a propósito**: borrar canciones, olvidar o sacar personas, y los nombres de
  los invitados. Las que cambian algo llevan `readOnlyHint: false` para que el agente
  pida permiso.
- **stdout es del protocolo**: el comando no prende los logs de consola.
- Sin servidor remoto: ChatGPT necesitaría exponer Taki a internet.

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
| `TAKI_GROQ_URL`, `TAKI_MUSICBRAINZ_URL`, `TAKI_ITUNES_URL`, `TAKI_LRCLIB_URL`, `TAKI_WIKI_URL` | Cambiar esos servicios (pruebas). |
| `TAKI_BIN_DIR` | Dónde están los programas del Doctor (por defecto `<datos>/bin`). |
| `TAKI_SEPARATOR_MODEL` | Otro modelo para `install-separator.sh` (por defecto `vocals_mel_band_roformer.ckpt`). |
| `TAKI_FAKE_AI`, `TAKI_DEMO_SONGS` | Modo demo: IA de mentira y cuántas canciones de muestra. |
| `TAKI_SYNC_DIR` | Canciones reales para medir la sincronía (`cargo test -- --ignored`). |

## Carpeta de datos

```
Taki/
├── bin/          yt-dlp, ffmpeg, whisper.cpp (+ modelo ggml) y separator/
│                 (audio-separator, su Python, models/ y el modelo ECAPA)
├── songs/        por canción: <id>.m4a, .instrumental(-ai).m4a, .vocals.m4a,
│                 .melody2.json, .vocals.melody2.json, .cover.jpg
│   └── prefetch/ descargas por adelantado de una carga grande
├── tls/          certificado HTTPS propio (se rehace si cambia la IP)
├── demo/         biblioteca aparte del modo demo
├── logs/         taki.log.AAAA-MM-DD (JSON, 14 días) y crash-*.txt
└── taki.db       biblioteca SQLite: canciones (letra, desfase, revisión, género,
                  año, récord), personas, géneros, preguntas y ajustes
```
