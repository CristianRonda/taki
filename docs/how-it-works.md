---
title: "Cómo funciona, fácil"
---

Taki explicado sin código, para cualquier persona. Hay una versión **interactiva**,
donde puedes correr la letra, emparejar palabras y simular el puntaje: en la wiki
local está en [/como-funciona.html](/como-funciona.html).

## Quién hace qué

La compu conectada a la TV es el cerebro. Los celulares son los controles y el
micrófono de cada invitado; la TV es el escenario.

![Quién hace qué en una noche de Taki](diagramas/facil-noche.svg)

## Cuando pegas un link

En uno o dos minutos la canción pasa por seis pasos. Desde el primero ya aparece en
la cola.

![Qué pasa cuando pegas un link](diagramas/facil-link.svg)

Detalle: [De un link a una canción lista](internals/song-pipeline.md).

## Quitar la voz

Una IA aprendió a reconocer qué parte del sonido es voz. Deja dos pistas: la música,
que suena, y la voz, que Taki usa para entender la canción.

![Cómo se quita la voz de una canción](diagramas/facil-separar.svg)

Detalle: [El audio](internals/audio.md).

## ¿La letra va a tiempo?

Con la voz sola, Taki sabe cuándo se canta. Cada línea de la letra debería empezar
justo ahí.

![¿Cómo sabe Taki si la letra va a tiempo?](diagramas/facil-calza.svg)

Detalle: [Sincronizar la letra](internals/lyrics-sync.md).

## Una letra de otra versión

Si la letra es de otra grabación (un en vivo, un dúo), Taki la empareja palabra por
palabra con lo que oye la IA y le pone la hora nueva.

![Cómo se arregla una letra de otra versión](diagramas/facil-version.svg)

Detalle: [La letra](internals/lyrics.md).

## Tu voz y tu puntaje

![Cómo se mide tu voz](diagramas/facil-voz.svg)

Detalle: [Voz y puntaje](internals/voice-score.md).

## Cómo sigue el celular la canción

![Cómo sabe tu celular por dónde va la canción](diagramas/facil-reloj.svg)

Detalle: [Tiempo real](internals/realtime.md).
