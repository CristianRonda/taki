---
title: "La letra"
---

La letra es lo que más se nota cuando falla: si sale tarde, nadie canta. Taki la
consigue en capas, de la más barata a la más cara, y **después la comprueba con el
audio**, porque una letra con tiempos puede ser de otra versión de la canción.

![Qué letra se queda una canción](../diagramas/flujo-letra.svg)

Una letra es una lista de `LyricLine { t_ms, text }` (en `taki-core/src/model.rs`):
cuándo empieza cada línea y qué dice. Las líneas vacías son pausas (un instrumental).
Una línea dura hasta la siguiente, con un **máximo de 6 s** (`score::line_active`).

## De dónde sale

### 1. LRCLIB

[LRCLIB](https://lrclib.net) es una base abierta de letras, gratis y sin clave. Cada
entrada trae `syncedLyrics` (formato LRC), `plainLyrics` (sin tiempos), si es
instrumental y la **duración** de la grabación de donde se tomaron los tiempos.

`LrcLib::find(artista, canción, duración)`:

1. `GET /api/get?artist_name=…&track_name=…&duration=…`: el exacto.
2. Si no hay, `GET /api/search?q=artista canción` y `pick_track`: de las
   **sincronizadas** (y no instrumentales), la de **duración más parecida** al video.
   Sin sincronizadas, la primera sin tiempos.

El ejemplo de los tests es real: para el dúo de «Nunca Voy a Olvidarte» (204 s),
LRCLIB tiene la de Bronco solo (141 s, sincronizada), una de 204 s sin tiempos y
otra de 195 s sincronizada. Gana la de 195 s.

`parse_lrc` lee `[mm:ss.cc] texto` y acepta varias marcas en una línea
(`[00:16.00][01:20.00]Hoy mi amor está de luto`, el coro que se repite). Las
etiquetas como `[ar:Juanes]` se ignoran.

### 2. La IA, si LRCLIB no tiene nada

`YoutubeSource::lyrics_with_ai`:

- **Groq** (si en los ajustes de IA la letra va con Groq y hay key): Whisper en la
  nube, `response_format=verbose_json`, con un tope de 25 MB y 180 s. Cada
  segmento es una línea.
- Si no, **whisper.cpp** en la compu: el audio pasa a WAV mono de 16 kHz y
  `whisper-cli -l auto -oj`. Primero el modelo `large-v3-turbo` (entiende el canto
  casi sin errores); si no está, el `base` (se equivoca bastante).

Se descartan las «alucinaciones» de Whisper: lo que empieza con `[` o `(`
(«[Música]»), «subtítulos», «suscríbete», «thanks for watching». Con menos de 3
líneas, no hay letra.

### 3. A mano, desde la Biblioteca

- **Elegir otra de LRCLIB**: `lyrics_candidates` lista hasta 15 versiones
  (sincronizadas primero, por duración más parecida) con sus 3 primeras líneas.
  Si la elegida es de otra versión, se resincroniza sola (`use_lrclib_lyrics`).
- **Sacarla del audio** (`lyrics_from_audio`).
- **El editor** (`LyricsEditor.tsx`): tiempos línea por línea, con el audio.
  Una letra editada a mano queda con origen `manual` y Taki **nunca** la vuelve a
  tocar sola.
- **Correr toda la letra** (`nudgeLyrics`, desde el celular de quien canta o con las flechas en la TV, ±250 ms): hasta ±10 s
  (`sync::MAX_MANUAL_MS`).

Cada letra guarda de dónde salió (`lyrics_by`: `lrclib`, `ia`, `audio`, `resync`,
`manual`) y la duración de su grabación (`lyrics_src_s`). Con eso se decide qué
se puede arreglar solo.

## «Otra versión»

LRCLIB no sabe cuál de las grabaciones subiste. Si los tiempos son del sencillo y el
video es el en vivo, la letra sale corrida o en otro orden. La pista más simple es
la duración:

```rust
// lyrics.rs
pub fn other_version(song_s: u32, lyrics_s: Option<f64>) -> bool {
    let d = (lyrics_s - song_s).abs();
    d > max(8 s, 6 % de la canción)
}
```

204 s contra 200 s: la misma. 204 contra 141: otra. 300 contra 280: otra (20 s es
más que el 6 %). Sin la duración de LRCLIB no se sabe y se asume que es la misma.

## `fix_lyrics`: ¿la letra calza?

Después de guardar la canción, con la voz ya separada, `Pipeline::fix_lyrics`
comprueba la letra. No toca una letra `manual` ni una que ya salió del audio, y
sin voz separada no opina.

1. **¿Es sospechosa?** Sí, si es de otra versión, si no tiene tiempos, o si
   `sync::fit` es **menor que 0,5** (`FIT_LOW`). `fit` es la parte de las líneas
   que empiezan cerca de un arranque de voz (ver
   [Sincronizar la letra](lyrics-sync.md#fit-la-letra-calza)). Las letras bien
   sincronizadas dan entre 0,6 y 0,85; una de otra versión, ~0,4.
2. **Sacarla del audio** (`audio_lyrics`): Whisper escucha la voz separada en
   frases y `fromaudio::build` las limpia (abajo). Se queda con la nueva si:
   - tiene al menos 3 líneas y al menos la mitad de las que se cantan en la vieja
     (contando hasta 40), y
   - calza **claramente mejor**: `fit` nuevo ≥ `fit` viejo **+ 0,1**
     (`FIT_MARGIN`). Si la vieja es de otra versión basta con que calce igual. Si
     la vieja no tenía tiempos, gana la nueva.
3. **Resincronizar** (`resync_lyrics`), si era de otra versión y la del audio no
   ganó: las mismas palabras de LRCLIB, con tiempos nuevos sacados del audio. Ver
   [Sincronizar la letra](lyrics-sync.md#resincronizar-una-letra-de-otra-versión).
4. Si nada funcionó, queda la que había y se marca para revisar.

## Sacar la letra del audio: `fromaudio.rs`

Whisper escuchando una voz separada escribe bastante bien, pero:

- se queda pegado y **repite** la misma línea varias veces;
- **inventa** en los silencios («nos vemos en el próximo video»);
- escribe **lo hablado** (la charla de un en vivo);
- escribe **mal** algunas palabras («Pero este donde esté»).

`build(frases, referencia)` lo limpia, y si hay una letra de referencia (la de
LRCLIB, aunque sea de otra versión) la usa para corregir. Los tiempos y el orden
salen del audio; las palabras bien escritas, de la letra.

1. Se quitan las frases inventadas: «música», «próximo video», «suscríbete»,
   «gracias por ver», «subtítulos», «amara.org»…
2. **Bucles**: el mismo texto 3 o más veces en 15 s no se cantó así; se quita todo
   el tramo.
3. Cada frase se compara con cada línea de la referencia con `likeness`: la parte
   de las palabras de cada una que aparece en la otra (con
   [palabras parecidas](lyrics-sync.md#palabras-parecidas)), en promedio. Si la mejor
   pasa de **0,55** (`SAME_LINE`), la frase se reemplaza por esa línea. Si no se
   parece a nada, no es letra (charla, inventos) y se descarta.
4. La misma línea otra vez antes de 6 s es un eco, o Whisper partió en dos una línea
   que va entera: vale la primera.

## Revisar letras: `review.rs`

Biblioteca → Con problemas → Letras → «Revisar»: Whisper escucha cada canción (de a
una, en segundo plano) y la compara con la letra **tal como la ve quien canta** (con
el desfase aplicado). Usa el mismo alineador que la resincronización.

| Veredicto | Cuándo |
| --- | --- |
| `unclear` | Whisper oyó menos de 15 palabras, o casi todas iguales (menos del 20 % distintas) y la comparación salió mal: puede ser que repita lo que se inventa, o un coro. No se acusa a la letra. |
| `wrong` | Menos del **35 %** de las palabras de la letra se oyen: es de otra canción. |
| `ok` | Al menos el **75 %** de las líneas salen a menos de **1 s** de donde se cantan. |
| `shifted` | Corriendo toda la letra por la mediana de las diferencias (redondeada a 50 ms, si es de al menos 400 ms), el 75 % cae en su lugar: se arregla con un toque. |
| `partial` | Se oye menos del 60 % de la letra. |
| `otherVersion` | Las palabras son las correctas pero los tiempos no calzan ni corriéndola. |

Antes de decir `wrong` o `unclear`, si Whisper adivinó otro idioma (a veces
confunde el español cantado con portugués) se escucha otra vez en el de la letra.
El idioma se adivina contando palabras comunes en español y en inglés
(`guess_language`: necesita al menos 10 y que un idioma tenga 1,5 veces más).

Lo que oyó Whisper se guarda al lado de la canción, así después de un arreglo la
revisión se repite al instante. Cada revisión vale para la letra con esa **huella**
(`fingerprint` de la letra + el desfase): si la letra cambia, vuelve a quedar
pendiente.
