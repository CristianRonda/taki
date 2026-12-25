---
title: "Sincronizar la letra"
---

Una letra puede tener las palabras correctas y salir a destiempo. Pasa por dos
motivos, y cada uno tiene su arreglo:

| Problema | Ejemplo | Arreglo |
| --- | --- | --- |
| **Toda corrida lo mismo** | Otro master, otra intro: cada línea sale 1,2 s tarde. | Un **desfase** (`lyrics_offset_ms`) que se suma a todas las líneas al servirlas. |
| **Otros tiempos** | Un en vivo, un dúo, un remix: pausas distintas, estrofas repetidas, otro orden. | **Resincronizar**: tiempos nuevos línea por línea, sacados del audio. |

Las dos cosas necesitan la **voz separada**: con la canción mezclada, los
instrumentos parecen voz y no se toca nada.

## La materia prima: dónde arranca la voz

`taki_core::sync::voice_onsets(melodía)`: los momentos en que la voz arranca
**después de al menos 300 ms de silencio** (`GAP_MS`). La melodía es la de la voz
separada (una nota cada 100 ms, ver [El audio](audio.md#la-melodía-de-referencia-yin)).
Cada línea de la letra debería empezar en uno de esos arranques.

## El desfase automático

La primera vez que una canción se sirve (`AppState::lyrics_for`), se calcula su
desfase y queda guardado en `songs.lyrics_offset_ms`:

1. Si Whisper ya escuchó la canción (por «Revisar letras»), lo que mide él
   (`review::whisper_offset`): la mediana de cuánto antes o después se canta la
   primera palabra de cada línea.
2. Si no, los arranques de voz (`sync::onset_offset`), que **solo sirven para
   adelantar** la letra.
3. Sin voz separada: 0, y sin guardar. Se calcula cuando llegue la separación.

La letra se manda ya corrida (`sync::shift`, sin tiempos negativos). Si alguien la
corre a mano, el desfase nuevo va a la sala (`LyricsShifted`) y la TV y el celular
la mueven al instante.

### `estimate_offset`

Para cada línea con texto, la distancia al arranque de voz más cercano, si está a
menos de **2 s** (`MAX_SHIFT_MS`). Con al menos **8** líneas así (`MIN_MATCHES`), la
**mediana**: unas pocas líneas mal marcadas no tuercen el resultado. Se redondea a
50 ms (más fino no tiene sentido con cuadros de 100 ms) y menos de **150 ms**
(`MIN_SHIFT_MS`) no se nota: no se mueve.

### ¿Por qué solo adelantar?

Se midió contra Whisper en 78 canciones reales: cuando los arranques de voz decían
«atrasa la letra», empeoraba en **39 de 40**; cuando decían «adelántala», mejoraba
en **9 de 13**. La razón: la voz se detecta cuando ya hay una nota afinada, después
de las consonantes, y eso la hace parecer ~0,4 s más tarde de lo que empieza la
palabra. Por eso `onset_offset` solo acepta desfases negativos.

### `fit`: ¿la letra calza?

La parte (0–1) de las líneas que, **después del desfase automático**, empiezan a
menos de **600 ms** (`FIT_MS`) de un arranque de voz. Una letra corrida pero en
orden calza (el desfase la arregla). Una de otra versión no: sus pausas no tienen
nada que ver con la voz.

| `fit` | Qué suele ser |
| --- | --- |
| 0,6 – 0,85 | Bien sincronizada. |
| ~0,4 | De otra versión (o una canción con mucho canto seguido, sin pausas: por eso nunca se decide solo con `fit`, siempre se compara). |
| < 0,5 | No calza (`pick::MELODY_GOOD`): sin Whisper, otra versión puede [ganarle](lyrics.md#fix_lyrics-elegir-la-versión-que-calza-y-alinearla). |

## Resincronizar una letra de otra versión

`taki-media/src/resync.rs`. Las mismas palabras, otros tiempos: hay que saber
**dónde se canta cada línea en este audio**.

![Resincronizar una letra de otra versión](../diagramas/resync.svg)

### 1. Whisper, palabra por palabra

```text
whisper-cli -m ggml-large-v3-turbo-q5_0.bin -f voz.wav
  -l es            # el idioma de la letra; sin él a veces oye portugués
  -ml 1 -sow       # un segmento por palabra, cortando en palabras
  -nfa             # sin flash attention: con ella no hay DTW
  --dtw large.v3.turbo  # tiempos por token con DTW sobre la atención
  -ojf -of palabras     # JSON completo: trae t_dtw de cada token
```

DTW no funciona con *flash attention* y whisper.cpp la apaga sin avisar: por eso
va `-nfa`. Sin DTW, whisper.cpp con `-ml 1` hace que cada palabra empiece donde terminó la
anterior: después de una intro, «Dime» va de 0:00 a 0:26,7 cuando se canta en
0:26. Con **DTW** (*dynamic time warping* sobre las cabezas de atención del
modelo), el inicio es donde empieza a sonar la palabra.

`parse_words` toma el `t_dtw` del primer token de verdad de cada palabra (× 10:
viene en centésimas) y le resta **300 ms** (`DTW_LEAD_MS`): DTW la marca cuando ya
sonó la primera sílaba. Medido en 25 canciones contra letras hechas a mano, el error
típico de cada línea baja de **0,42 s a 0,20 s**.

Sin DTW (archivos viejos, o si falla) se usa `tighten`: el final de cada palabra sí
es confiable, así que si el tramo es claramente más largo que la palabra (más de
2 × su duración estimada y más de 1,5 s), empieza en el final menos lo que dura
(150 ms + 75 ms por letra, entre 300 ms y 1 s).

### 2. Alinear las dos listas de palabras: Needleman–Wunsch

Las palabras de la letra y las que oyó Whisper se parecen pero no son iguales:
faltan, sobran, están mal escritas. Es el mismo problema que comparar dos
secuencias de ADN, o que un `diff` entre dos textos. `resync::align` usa
[Needleman–Wunsch](https://es.wikipedia.org/wiki/Algoritmo_Needleman-Wunsch), con
programación dinámica: una tabla con una fila por palabra de la letra y una
columna por palabra oída (más una de cada lado para el comienzo):

| Paso | Puntos |
| --- | --- |
| Las dos palabras calzan | +2 |
| No calzan (se emparejan igual) | −1 |
| Saltarse una palabra de la letra o del audio | −1 |
| Empezar más adelante en el audio (la intro) | 0: la primera fila queda en 0 |
| Terminar antes en el audio (el final) | 0: se toma el mejor de la última fila |

Después se recorre la tabla de atrás para adelante y cada palabra de la letra queda
emparejada con una palabra oída (o con ninguna). `matched` es la parte de las
palabras de la letra que se encontraron.

#### Palabras parecidas

Antes de comparar, todo pasa por `fold` (minúsculas, sin tildes) y se parte en
palabras. Dos palabras calzan si son iguales o, si las dos tienen al menos 3
letras, si su distancia de **Levenshtein** es como mucho el **34 %** de la más
larga. Whisper escribe «amarcharme» por «a marcharme» o «sinanles» por «sin antes»:
basta con que se parezcan.

### 3. Dónde empieza cada línea: `line_starts`

Cada línea tiene varias palabras encontradas, cada una con su tiempo. ¿Cuál vale?

- La **primera encontrada entre las tres primeras** de la línea, menos 300 ms por
  cada palabra de antes que no se encontró.
- Salvo que no cuadre con el resto: Whisper a veces «oye» la primera palabra en la
  intro o en otra parte. Si está a más de **1,5 s** de la mediana de todas las
  palabras de la línea (cada una menos 350 ms por su posición), vale la mediana.

Medido contra 86 letras de LRCLIB: las canciones con la primera línea lejos (más de
3 s) bajaron de 38 a 19.

### 4. En orden

Las líneas se recorren en orden y cada una tiene que empezar al menos **400 ms**
(`MIN_GAP_MS`) después de la anterior:

- Si su tiempo es válido, ese.
- Si quedó **amontonada** con la anterior (Whisper a veces junta una estrofa en el
  mismo segundo), el **siguiente arranque de voz** antes de la próxima línea conocida.
- Si **no se encontró**, se reparte entre las vecinas según su posición (o 2 s
  después de la anterior, o 2 s por línea antes de la siguiente).

¿Por qué no pegar cada línea al arranque de voz más cercano? Se probó: con los
tiempos DTW cada línea ya cae donde se canta, y pegarla al arranque la **empeoraba**
(26 canciones contra letras hechas a mano: de 0,19 s a 0,30 s de error típico). La
voz solo ayuda con las amontonadas.

### 5. ¿Se guarda?

Solo si `matched ≥ 35 %` (`MIN_MATCH`). Con menos, la letra no es de esta canción y
mejor no tocarla. Se guarda con origen `resync` y desfase 0, y no se vuelve a
resincronizar sola.

## Cómo sale a tiempo en las pantallas

La TV reproduce el `<audio>` y dibuja la línea cuyo `t_ms` es el último menor o igual
a `audio.currentTime`. El celular no tiene el audio: estima por dónde va con la
posición que manda la TV cada 1,5 s y el reloj del servidor. Ver
[Voz y puntaje](voice-score.md#en-qué-parte-de-la-canción-va).

## Para medir

Los números de esta página salieron de pruebas con canciones reales que no van en
el repo (`#[ignore]`):

```bash
# Desfase y fit de cada canción: <id>.melody2.json + <id>.lyrics.json en la carpeta
TAKI_SYNC_DIR=/ruta/a/canciones cargo test -p taki-core real_songs -- --ignored --nocapture
```

Si cambias un umbral, vuelve a medir y anota contra qué en el comentario de la
constante.
