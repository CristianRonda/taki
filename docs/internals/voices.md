---
title: "Varias voces"
---

En «Aventura & Don Omar», ¿quién canta cada línea? Con eso la TV pinta cada línea
del color de quien la canta, y en un dúo cada uno sabe cuándo le toca. Todo corre en
la compu, sin internet, en `taki-media/src/voices.rs` y `voices.py`. Lo que salga
mal se corrige a mano en la Biblioteca.

## ¿Cuántas voces?

Las que digan los créditos (ver
[Quiénes cantan](identification.md#quiénes-cantan-credits)): el campo de artistas de
YouTube Music, el «ft.» del título o el artista de iTunes. Entre 2 y **4**
(`MAX_VOICES`): más que eso es un coro.

## La huella de cada línea

`voices.py` corre con el mismo Python de la separación y usa
[ECAPA-TDNN](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb) de
SpeechBrain: una red entrenada para reconocer personas por la voz (VoxCeleb). Por
cada tramo de audio da un vector (la «huella», un *embedding*); dos tramos de la
misma persona dan vectores que apuntan para el mismo lado.

1. Los tramos: cada línea desde que empieza hasta la siguiente, máximo 6 s
   (`segments`).
2. Sobre la **voz separada** (sin instrumentos), mono de 16 kHz.
3. Un tramo de menos de 0,6 s o casi en silencio no tiene huella (`null`).
4. Se instala con la separación, ~80 MB. El modelo queda dentro de la carpeta de
   Taki (`LocalStrategy.COPY`, sin enlaces a otra caché). Tiene un límite de 5 minutos.

## Agrupar: `assign`

Un **agrupamiento jerárquico aglomerativo** con enlace promedio y similitud coseno:

1. Cada línea con huella empieza en su propio grupo.
2. Se juntan los dos grupos más parecidos (el promedio de la similitud entre todos
   sus pares), hasta que quedan `voces + 2` grupos.
3. Se quedan los `voces` **más grandes**, numerados por orden de aparición.

¿Por qué dos grupos de más? Lo hablado de la intro, los coros y los gritos también
tienen huella. Con un solo grupo de más, lo hablado se quedaba con un grupo y las
dos voces cantadas terminaban juntas en el otro.

Las líneas de los grupos chicos van a la voz más parecida (contra el promedio de
cada grupo), **si se nota la diferencia** (al menos 0,08 de similitud entre la
primera y la segunda). Si no, quedan como «todos» (`ALL = -1`). Una línea sin huella
toma la voz de la anterior.

Con menos de `(voces + 2) × 2` líneas con huella no hay cómo opinar: todo queda como
«todos».
