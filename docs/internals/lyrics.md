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

## `fix_lyrics`: elegir la versión que calza y alinearla

Después de guardar la canción, con la voz ya separada, `Pipeline::fix_lyrics`
elige la letra. No toca una letra `manual` ni una que ya salió del audio, y sin
voz separada no opina.

1. **Las versiones.** La de ahora (con su desfase, tal como se canta) y las otras
   con tiempos de LRCLIB: una sola búsqueda (`LrcLib::versions`) trae hasta **10**
   (`MAX_VERSIONS`), la de duración más parecida primero y sin repetidas. La
   primera de la lista no siempre es la que mejor calza: a veces gana la tercera
   o la séptima.
2. **Calificarlas** (`pick::rate`) contra el audio:
   - con Whisper (lo que oye en la voz, guardado en `<id>.vocals.words.json`):
     `nota = palabras que se oyen × líneas a tiempo`, después de correr toda la
     letra lo que diga `review` (la mediana de cuánto se adelanta o atrasa cada
     línea);
   - sin Whisper, o si no entendió la voz: `sync::fit` (líneas que empiezan donde
     arranca la voz) y solo se adelanta (`onset_offset`).
   Una nota de Whisper siempre le gana a una de la melodía.
3. **Elegir** (`pick::choose`): la de mejor nota, salvo que la de ahora califique
   casi igual (otra tiene que sacar **+0,05** con Whisper o **+0,1** con la
   melodía): así no se cambia por ruido.
4. **Alinearla**, lo que antes había que hacer a mano:
   - **calza** (`Rating::good`: se oye ≥ 60 % de las palabras y ≥ 75 % de las
     líneas salen a tiempo ya corrida): se guarda corrida (desfase en 0);
   - **las palabras están pero los tiempos no** (`needs_resync`): se resincroniza
     como «Sincronizar con el audio» (ver
     [Sincronizar la letra](lyrics-sync.md#resincronizar-una-letra-de-otra-versión));
   - un corrimiento de más de 10 s solo se aplica si con él calza.
5. **Ninguna calza** (casi nada se oye, `wrong`) **o no hay letra con tiempos**:
   se saca del audio (`audio_lyrics_with`, abajo), con la mejor versión de
   referencia para corregir palabras. Se queda con esa si tiene al menos 3 líneas
   y la mitad de las que se cantan (hasta 40) y calza **claramente mejor** con la
   voz (`fit` + **0,1**, `FIT_MARGIN`); si la mejor versión era de otra canción,
   basta con que salga.
6. Si nada funcionó (`Kept`), queda la que había y se marca para revisar.

Después, `review::after_fix` (servidor) revisa la letra que quedó con lo que ya
oyó Whisper y la guarda con `by = autofix`; sin Whisper, si fue `Kept`, guarda
«no calza» con `by = melody`. Con eso:

- **«Letra por revisar» en la sala** (`QueueItem::lyrics_doubt`, `admin::lyrics_doubt`):
  sin letra, sin tiempos, de otra versión o canción, a medias, corrida, o
  informada en la noche como «no calza» o «es de otra canción» (`Issue::is_lyrics`,
  `AdminRow::reported_lyrics`). «Whisper no entendió» no cuenta. Se calcula al
  agregarla, al terminar de prepararla, después de `fix_lyrics` y cada vez que
  la biblioteca la cambia (`admin::refresh_room`); al que la agregó el celular le
  sugiere quitarla de la cola.
- **«Arreglar todas»** (`review::fix_for`): una corrida se corre al instante; las
  demás con problemas de letra pasan por `fix_lyrics` (`AutoFix::Choose`). No
  repite las `autofix` (ya se probaron con la voz) ni toca las `user`, `manual` o
  `audio`; las `melody` se vuelven a probar cuando Whisper está instalado.

Medido el 25-12-2026 con `cargo run -p taki-media --example lyrics_eval` contra 12
letras corregidas a mano (`TRUTH=1`): la elección acierta o empata en casi todas
(*Cuando Llora Mi Guitarra*: 350 ms de error típico contra 650 ms de la primera;
*Mi Joven Profesor de Amor*: de 3,2 s a 0,3 s al correrla) y resincronizar ayuda
cuando la marca `needs_resync` (*Ay Amor*: de 500 a 120 ms), pero empeora un poco
una letra que ya calza (por eso solo se hace entonces). Sin Whisper casi nunca se
cambia de versión: la melodía no distingue bien entre versiones parecidas.

Con otras 11 canciones con problemas (sin comparar con letra a mano): 5 cambian a
otra versión de LRCLIB que calza (*Shiva*, *Entre dos tierras*, *Amor a la
Mexicana*, *Odiame*, *Corazón Valiente*), 5 se quedan con la que tenían porque ya
calza y en 1 (*Este Corazón*) ninguna calza y se intenta sacar del audio. Whisper
tardó de 12 a 38 s por canción.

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
