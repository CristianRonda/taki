---
title: "Abrir Taki y el Doctor"
description: "Qué revisa el Doctor al abrir Taki, qué significa cada color y cómo arreglar lo que falta."
sidebar: { order: 3 }
keywords: [abrir, empezar, doctor, revisar, no funciona, instalar yt-dlp, ffmpeg, groq, firewall, puerto ocupado]
---

:::note[Dónde]
En **la compu**. Taki abre su ventana (o la TV, si la compu está conectada a la TV) con
el Doctor.
:::

Cada vez que abres Taki, el Doctor revisa que todo esté listo para cantar: los
programas que bajan y preparan las canciones, la carpeta donde se guardan, el WiFi,
internet y el micrófono de los celulares.

![El Doctor de Taki con todas las revisiones y el botón Abrir la sala](../../../assets/capturas/tv-doctor.webp)

1. Cada fila es una revisión, con su resultado a la derecha. El círculo dice cómo está:
   - **verde**: todo bien;
   - **amarillo**: funciona, pero falta algo (por ejemplo, «No está instalado: las
     canciones sonarán con la voz original»);
   - **rojo**: hay que arreglarlo antes de empezar (por ejemplo, «No está instalado. Sin
     esto no se pueden bajar canciones»);
   - **gris**: un dato o un consejo.
2. **Abrir la sala** pasa a la bienvenida. Si algo está en rojo, primero toca el botón
   de arreglo que aparece en esa fila (**Instalar**, **Actualizar**, **Reinstalar**).
   **Revisar de nuevo** vuelve a hacer todas las revisiones.

## Lo que revisa

| Revisión                                     | Qué significa                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **yt-dlp (bajar de YouTube)**                | El programa que baja las canciones. Sin él no se pueden agregar canciones nuevas. Si dice «hay una nueva», conviene actualizar: YouTube cambia seguido. |
| **ffmpeg (quitar la voz)**                   | Quita la voz de las canciones. Sin él, suenan con la voz original.                                                                                      |
| **Carpeta de Taki**                          | Donde se guardan la biblioteca y las canciones. Tiene que poder escribirse.                                                                             |
| **Espacio en disco**                         | Cada canción ocupa unos 5 MB. Con menos de 1 GB libre avisa; con menos de 200 MB no deja seguir.                                                        |
| **Red WiFi**                                 | La dirección por la que entran los celulares («Los celulares entran por http://…»).                                                                     |
| **Internet (YouTube)** y **Letras (LRCLIB)** | Si se llega a YouTube y al servicio de letras. Sin internet se cantan solo las canciones ya bajadas.                                                    |
| **Puerto**                                   | Que Taki pueda abrir su puerto (el 7777). Si dice «ocupado», hay otro Taki abierto.                                                                     |
| **Letras con IA**                            | Si hay una key de Groq o whisper.cpp para sacar la letra cuando el servicio de letras no la tiene.                                                      |
| **Quitar la voz con IA**                     | La separación de voz con IA: la pista sale limpia en vez de sonar robótica. Baja unos 2 GB.                                                             |
| **Celular como micrófono**                   | El puerto HTTPS para que el celular de quien canta use su micrófono y haya puntaje de voz.                                                              |
| **Firewall**                                 | Un consejo: si los celulares no cargan la página, permite «Taki» cuando el sistema lo pregunte.                                                         |

## La key de Groq (opcional)

A la derecha está **Groq API key**. Con ella, cuando el servicio de letras no tiene una
canción, la IA saca la letra en segundos. Sigue los tres pasos del recuadro, pega la key
y toca **Probar y guardar**. Se guarda en el llavero del sistema, no en un archivo, y
solo se puede guardar desde la compu.

## Preguntas frecuentes

**¿Puedo arreglar algo del Doctor desde mi celular?** No. Los arreglos instalan
programas en la compu, así que se hacen desde la compu: desde otro equipo sale «Los
arreglos se hacen desde la compu donde corre Taki».

**macOS me pregunta si Taki puede usar el llavero.** Es para leer la key de Groq. Toca
**Permitir siempre**. Mientras no contestes, el Doctor dice «No pude leer la key de Groq
del llavero».

**Dice «El puerto 7777 está ocupado».** Hay otro programa usando ese puerto, casi siempre
otra ventana de Taki. Ciérrala y toca **Revisar de nuevo**. Si el Doctor dice «Taki ya
está abierto en el puerto 7777», está todo bien: es el mismo Taki.
