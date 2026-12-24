---
title: "Voz y puntaje"
---

El celular de quien canta es su micrófono: escucha, detecta la nota y la manda al
servidor, que la compara con la [melodía de referencia](audio.md#la-melodía-de-referencia-yin)
y responde con el puntaje en vivo. Ningún audio sale del celular: solo números, una
nota cada 100 ms.

![Cómo se mide la voz en vivo](../diagramas/secuencia-voz.svg)

## En qué parte de la canción va

El celular no reproduce la canción: suena en la TV. Para comparar «lo que cantas
ahora» con «lo que había que cantar ahora» necesita saber por dónde va el audio.

1. La TV manda `position { itemId, posMs }` cada **1,5 s** con
   `audio.currentTime` (solo la TV puede: el servidor rechaza a otros con
   `NotAllowed`).
2. El servidor guarda `PlaybackPos { pos_ms, at: now }` con **su** reloj y manda la
   sala a todos.
3. Cada `RoomView` trae `serverNow`. El celular guarda
   `clockOffset = serverNow − Date.now()`: cuánto está corrido su reloj del del
   servidor.
4. En cualquier momento, el celular calcula:

```ts
// phone/Night.tsx
songMs = pos.posMs + (paused ? 0 : Date.now() + clockOffset - pos.at)
```

Es decir: la última posición conocida, más lo que pasó desde entonces en el reloj
del servidor. Lo mismo usa la letra del celular para resaltar la línea actual. La
latencia de la red entra una sola vez (el viaje de la sala al celular) y no se
acumula, porque cada 1,5 s llega una posición nueva.

## El micrófono: `apps/web/src/lib/pitch.ts`

- **Solo por HTTPS**: los navegadores no dejan usar el micrófono en páginas que no
  son seguras. Por eso el servidor también escucha en el puerto 7443 con un
  certificado propio (`tls.rs`, `rcgen`; se rehace si cambia la IP). La primera vez el
  celular avisa que «no es privado» y hay que tocar «Continuar».
- `getUserMedia` **sin** supresión de ruido ni control de ganancia (cambian el volumen
  y el timbre). La cancelación de eco va solo en iPhone: en Android pone a Chrome en
  «modo llamada», baja la voz y entrega ceros en los silencios.
- Dos filtros **paso alto de 150 Hz** (`BiquadFilterNode`): sacan el bajo y el bombo
  de la TV, que el celular también oye. La voz se sigue detectando por sus
  armónicos.
- Cada **100 ms** se leen 2048 muestras del `AnalyserNode` y:
  - si el volumen pasa un umbral (RMS 0,01; 0,004 en Android, que llega más bajito),
    se busca la nota con **YIN**, el mismo algoritmo que en la compu, con umbral 0,15
    y un respaldo de 0,4 (más permisivo: el micrófono también oye la música);
  - Hz → cents (`6900 + 1200 · log₂(hz / 440)`);
  - se guarda `{ tMs: songMs(), cents }`.
- Cada ~**200 ms** se manda lo juntado: `voice { frames }`.

### Calibración (Modo Equipos)

En equipos todos cantan a la vez, con el celular en la boca. La calibración
(`lib/calib.ts`) mide tu «aaa» y el silencio de la sala, y desde ahí:

- una nota es tuya si suena a menos de **10 dB** por debajo de tu «aaa»
  (`OWN_FLOOR_DB`) y al menos **6 dB** sobre el ruido de la sala
  (`AMBIENT_MARGIN_DB`);
- si casi todo llega bajito pero sobre el ruido, el celular avisa que está lejos de
  la boca;
- cada cuadro lleva su volumen relativo (`level`), para que el servidor sepa de
  quién es cada nota. Ver [Modo Equipos](../MODO-EQUIPOS.md).

La calibración vale si la voz suena al menos 10 dB más que el silencio
(`MIN_SPREAD_DB`) y se guarda en el celular (`taki.mic.calib.v2`).

## El puntaje: `taki-core/src/score.rs`

`VoiceTracker::feed(frame, melodía, en_línea)` por cada cuadro. `en_línea` dice si
en ese momento hay una línea de letra cantándose (`score::line_active`: desde su
`t_ms` hasta la siguiente, máximo 6 s). Los cuadros repetidos o que vienen de atrás
se ignoran.

### Afinación sin importar la octava

```rust
pub fn interval(sung: i32, target: i32) -> i32 {
    let d = (sung - target).rem_euclid(1200);   // dentro de una octava
    if d > 600 { d - 1200 } else { d }           // −600 … 600
}
```

Un hombre puede cantar una octava abajo de una cantante y estar afinado.

### En cada cuadro

| Caso | Puntos | Racha |
| --- | --- | --- |
| A menos de **35 cents** de la nota (`PERFECT_CENTS`): «¡Perfecto!» | +25 | sube |
| A menos de **100 cents** (`IN_TUNE_CENTS`, un semitono) | +15 | sube |
| Más lejos | 0, y la pista dice «sube» o «baja» | se corta |
| Hay letra pero no cantas | 0, «No se te escucha» | se corta |
| Cantas en una parte sin nota clara (hablada, rapeada) | +5 | sube |

Cada **10 cuadros** seguidos de racha (1 s, `COMBO_FRAMES`) sube el combo y suma
50 × combo (máximo ×10); en las partes sin nota, 25 × combo. Los puntos en vivo
nunca pasan de 10 000.

### El puntaje final

De 0 a 10 000:

```text
afinación = cuadros afinados / cuadros con nota de referencia y voz
ritmo     = cuadros con voz dentro de líneas / cuadros dentro de líneas
bonus     = 1 % por cada combo del mejor, hasta 5 %

con melodía:  0,7 × afinación + 0,3 × ritmo + bonus
sin melodía:  0,9 × ritmo
```

Y **«Mejor momento»**: la ventana de 5 s con más cuadros afinados, si pasa del 60 %.

## La voz guía

La TV puede sonar la voz separada bajita, encima de la instrumental (`SetGuide`).
Son dos `<audio>`: si la guía se corre más de **0,15 s** de la instrumental, se
vuelve a poner en su lugar.
