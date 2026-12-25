---
title: "De un link a una canción lista"
---

Todo pasa en `crates/taki-media/src/pipeline.rs`, en el `Pipeline`. El servidor
(`taki-server/src/ws.rs` y `jobs.rs`) solo lo llama y avisa a la sala del progreso.
El orden importa: lo que necesita internet va en paralelo, y lo que necesita la
compu (separar, escuchar) va de a uno.

![De un link a una canción lista para cantar](../diagramas/flujo-cancion.svg)

## 1. El link

El celular manda `addSong { url }` (o elige un resultado de la búsqueda, que
termina siendo lo mismo). `taki_core::youtube::video_id` saca el ID de 11
caracteres sin tocar la red: entiende `youtu.be/…`, `watch?v=`, `shorts/`,
`embed/`, `live/`, `music.youtube.com` y el ID suelto.

Antes de bajar nada se busca si **ya existe**:

- El mismo video en la cola, o la misma canción con otro video:
  `genre::song_key(artista, título)` normaliza («Queen – Bohemian Rhapsody
  (Lyrics)» y «QUEEN-bohemian rhapsody» dan la misma clave). El celular recibe
  `duplicate` y ofrece unirse a dúo, cantarla después o «No es la misma» (`force`).
- El video ya bajado en la biblioteca: entra a la cola lista, al instante.

## 2. `lookup`: lo mínimo para entrar a la cola

Quien agregó la canción quiere verla en la cola ya. `lookup` responde rápido:

1. La biblioteca, si ya está.
2. **oEmbed** de YouTube (menos de 1 s): título y canal. Con eso la canción entra a
   la cola como `preparing`, todavía sin duración.
3. Si oEmbed falla, `yt-dlp --dump-single-json` (~15 s).

Los metadatos completos (duración, artista y canción de YouTube Music, etiquetas,
fecha) llegan después, **junto con la descarga**: `prepare` los pide en paralelo
con `tokio::join!`.

## 3. `prepare`: la preparación

Cada etapa avisa su avance (`Progress { stage, pct }`: `download`, `lyrics`,
`instrumental`, `melody`) y el celular lo muestra en la cola.

| Etapa | Qué hace | Si falla |
| --- | --- | --- |
| Descarga | `yt-dlp -f bestaudio[ext=m4a]/bestaudio` a `songs/<id>.m4a`, leyendo el `%` de `--newline`. Un 403 de YouTube se reintenta una vez. Si la canción ya se bajó por adelantado (carga de muchas), solo se mueve. | La canción no se puede cantar: error amable en la cola. |
| Letra y catálogo | En paralelo, porque los dos esperan a internet: la [letra](lyrics.md) (LRCLIB → IA) y los [detalles](identification.md) (iTunes → MusicBrainz). El catálogo solo se consulta si falta el género, el año o el disco. | Sigue sin letra o sin portada. |
| Año | El más antiguo entre YouTube y el catálogo: el de YouTube puede ser el año en que se subió el video (una resubida de 2026 de una canción de 2004). | Sin año: no entra en las décadas. |
| Sin voz | Con la separación instalada, la canción **espera** a `audio-separator` (~1 min): así siempre suena limpia. Sin ella, el filtro rápido de ffmpeg. Ver [El audio](audio.md). | Se canta con la voz original. |
| Portada | Solo la del disco (iTunes 600×600 o Cover Art Archive). La miniatura del video no es una portada y no se usa. | Se ve la tarjeta del género. |
| Género | `apply_genre`: el género de la biblioteca cuya palabra clave más larga aparece en las etiquetas. Se descartan las que contienen el título o el artista («Serenata Rap» no es rap). | Tema Neón. |
| Melodía | YIN sobre la voz separada (o la mezcla): una nota cada 100 ms. Ver [El audio](audio.md#la-melodía-de-referencia-yin). | Sin guía de tono; el puntaje solo cuenta el ritmo. |
| Guardar | `library.save_song` + `set_lyrics` con el origen de la letra (`lrclib`, `ia`) y la duración de la grabación de donde salió. | — |
| ¿Calza la letra? | `fix_lyrics`: con la voz separada se califican hasta 10 versiones de LRCLIB, se elige la que calza y se corre o resincroniza sola; si ninguna calza (o no hay), se saca del audio. Ver [La letra](lyrics.md#fix_lyrics-elegir-la-versión-que-calza-y-alinearla). | Queda la que había. |

Al final la canción pasa a `ready` y, si no suena nada, la sala pasa a `UpNext`:
quien la agregó tiene 20 s para tocar «¡Estoy listo!».

## De a uno, y sin trabar la noche

- **Separar es pesado** (CPU, GPU y memoria): un semáforo global
  (`ONE_AT_A_TIME`) deja una sola separación a la vez. Dos juntas tardan más que en
  fila y dejan a la compu sin memoria.
- Mientras la IA separa una, la siguiente de una carga grande **se baja por
  adelantado** a `songs/prefetch` (bajar solo usa internet). Se mueve al terminar,
  así una descarga cortada nunca pasa por completa.
- Las canciones que se prepararon antes de instalar la separación se separan solas
  en segundo plano (`AppState::separate_library`, en `taki-server/src/state.rs`),
  con prioridad baja (`taskpolicy -b` en macOS, `nice -n 15` en Linux) y esperando
  a que nadie cante. Después de cada una se vuelve a mirar la biblioteca, así entran
  también las que se agregan mientras tanto.
- Lo mismo con «Revisar letras» (`taki-server/src/review.rs`): de a una, espera si
  alguien canta, si se están cargando canciones o si la compu está ocupada.

## Volver a analizar

`Pipeline::reanalyze` (Biblioteca → «Volver a analizar») limpia el título con
`strip_noise` y vuelve a buscar lo que falte: letra, género, año, disco, portada.
No vuelve a bajar el audio ni reemplaza una letra sincronizada que ya está.
Devuelve notas («Título corregido: …», «Letra encontrada: 42 líneas con tiempos»)
que el admin muestra tal cual.

## Archivos de una canción

Todo en `songs/`, con el ID del video:

| Archivo | Qué es |
| --- | --- |
| `<id>.m4a` | El audio de YouTube, tal cual. |
| `<id>.instrumental.m4a` | Sin voz, con el filtro rápido de ffmpeg. |
| `<id>.instrumental-ai.m4a` | Sin voz, con la IA (AAC 128 kbps, estéreo). Es otro archivo para que, si la canción está sonando, el navegador siga con el viejo sin cortes. |
| `<id>.vocals.m4a` | La voz sola (AAC 64 kbps, mono): guía de voz, melodía, revisar la letra. |
| `<id>.melody2.json` / `<id>.vocals.melody2.json` | La melodía de la mezcla / de la voz separada. El `2` sube cuando cambia cómo se saca: las viejas se recalculan solas. |
| `<id>.cover.jpg` | La portada del disco. |

La letra, el desfase, la revisión y las etiquetas viven en `taki.db`.
