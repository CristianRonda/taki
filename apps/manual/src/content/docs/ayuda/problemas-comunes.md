---
title: "Problemas comunes"
description: "Lo que pasa más seguido, con el mensaje exacto que muestra Taki y qué hacer."
sidebar: { order: 1 }
keywords: [problema, error, no funciona, no carga, no se escucha, sin letra, micrófono, conexión no es privada, firewall, debug, reporte]
---

## Los celulares no cargan la página

- El celular tiene que estar en el **mismo WiFi** que la compu. Los datos móviles no
  sirven.
- En Mac o Windows, la primera vez el sistema pregunta si Taki puede recibir conexiones:
  permítelo. Si dijiste que no, búscalo en el firewall.
- El Doctor dice por dónde entran: «Los celulares entran por http://…». Escribe esa
  dirección en el navegador del celular.
- Algunas redes de invitados o de oficina no dejan que los equipos se vean entre sí. Usa
  la red principal de la casa.

## «La conexión no es privada» en el celular

Es el HTTPS del micrófono. Taki usa un certificado propio de la casa, que el celular no
conoce. Toca **Avanzado** y **Continuar**: es la compu de tu casa.

## Una canción no tiene letra

El servicio de letras (LRCLIB) no la tenía. Configura **Letras con IA** en el Doctor (una
key de Groq o whisper.cpp) y, en el admin, toca **Volver a analizar** en esa canción.

## La letra va adelantada o atrasada

Desde el celular de quien canta: **Ajustar letra** › **La letra va tarde** o **La letra va
antes**. Desde la compu: <kbd>←</kbd> y <kbd>→</kbd>. Queda guardado para la próxima vez.

## Se escucha la voz original

Falta **ffmpeg** o la **separación de voz con IA**. Mira el Doctor: «Sin IA la voz se quita
con un filtro simple: suena robótica y se oye la voz de fondo».

## Mensajes de la sala

| Mensaje                                                  | Qué pasa                                                         |
| -------------------------------------------------------- | ---------------------------------------------------------------- |
| «Eso solo lo puede hacer el anfitrión»                   | Pídele el control al anfitrión desde **Anfitrión**.              |
| «Ya hay anfitrión: pídele el control»                    | Alguien ya manda la noche.                                       |
| «Ese código de anfitrión ya no sirve»                    | El QR de anfitrión es de una sala anterior. Escanea el de la TV. |
| «Esa canción todavía se está preparando»                 | Espera a que diga **Lista**.                                     |
| «Ya está completa: no caben más personas en esa canción» | El dúo o grupo ya está lleno.                                    |
| «No es tu turno»                                         | Esa canción es de otra persona.                                  |
| «Algo falló en Taki. El detalle quedó en Debug.»         | Un error en la compu. Manda el reporte (abajo).                  |

## Mandar un reporte

En la compu, abre la TV y toca <kbd>D</kbd> (o el menú del anfitrión › **Debug y logs**).
Toca **Copiar reporte** y pégalo en un mensaje para quien te ayuda. Trae el sistema, el
Doctor, la sala y los últimos logs.
