---
title: "Tiempo real"
---

La noche es **una sala** (`taki_core::Room`) en la memoria del servidor, y cada
pantalla la mira por un WebSocket. Esta página cuenta cómo viajan los cambios; las
reglas de la sala están en [Arquitectura](../ARCHITECTURE.md#principios) y en
`taki-core/src/room.rs`.

## Un estado, muchos espectadores

- El servidor guarda una `Room` detrás de un `Mutex`. Cada mensaje que la cambia la
  bloquea **una vez**, aplica la regla y la suelta. Nada de bloquearla dos veces en
  la misma expresión (`st.room()` dentro de algo que ya la tiene): ya causó un
  deadlock.
- Tras cada cambio, `broadcast_room` manda la **sala completa** (`RoomView`) a
  todos. Es más simple que mandar diferencias y no hay forma de que una pantalla se
  desincronice: el próximo mensaje la deja al día. Después guarda en la biblioteca lo
  que vale la pena recordar (anfitrión, canciones cantadas, récords).
- Lo puntual va solo a quien corresponde: el error a quien lo pidió, «agregada» a
  quien la agregó, las reacciones anónimas (se sabe a quién van, no quién las mandó).
- Las reglas reciben `now` (ms) del servidor. En los tests se simula el tiempo.

## El protocolo

`taki-core/src/protocol.rs`: `ClientMsg` (lo que mandan las pantallas) y `ServerMsg`
(lo que responde el servidor), en JSON con un campo `type` en camelCase:

```json
{ "type": "addSong", "url": "https://youtu.be/…" }
{ "type": "room", "room": { … } }
```

Los tipos se definen **una vez**, en Rust, y `ts-rs` los exporta a TypeScript
(`packages/protocol/src/generated`) cuando corre `cargo test`. La web los importa
de `@taki/protocol`. Si cambias el protocolo, commitea los `.ts` generados.

### Entrar y volver a entrar

1. La pantalla abre `/ws` y manda `hello { role: "tv" | "phone", token? }`.
2. El servidor responde `welcome { me, room, info, hostToken? }`. La TV recibe el
   token del QR de anfitrión; el celular, su `token` si ya estaba en la sala.
3. El celular guarda su token: si recarga la página o se le corta el wifi, con
   `hello { token }` vuelve a ser la misma persona, con su lugar en la cola.
4. `join { name, color, character }` para entrar; `claimHost { hostToken }` con el
   QR de anfitrión.

El cliente (`packages/protocol/src/client.ts`) manda `ping` cada 20 s para que la
conexión no se duerma. Si se corta, reintenta con espera creciente (300 ms × 2ⁿ,
hasta 5 s) y guarda en una fila lo que se quiso mandar mientras tanto: al volver lo
manda todo, empezando por el `hello` con el token.

## La seguridad de la red de la casa

Taki no tiene usuarios ni contraseñas: confía en la red de la casa. Lo que cuida
`taki-server/src/guard.rs`:

- **Host**: solo se responde a una IP, `localhost`, `*.localhost`, `*.local` o
  `TAKI_PUBLIC_HOST`. Así una página de internet no puede usar el truco del DNS
  (*DNS rebinding*) para hablarle a Taki desde el navegador de alguien de la casa.
- **Origin**: los pedidos que cambian algo (todo menos GET, HEAD y OPTIONS) y los
  WebSocket, si traen `Origin`, tienen que venir del mismo Taki, de `localhost` o de
  una IP privada. Una página ajena no puede borrar la biblioteca con un `fetch`.
- Los arreglos del Doctor (instalar programas) solo se aceptan desde la misma compu
  (`127.0.0.1`).
- Cabeceras: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`.
- Los errores del admin llegan a la pantalla como un mensaje amable; el detalle
  técnico va solo al log.

## El audio

`/media/*` sirve los archivos de `songs/` con soporte de `Range`: el navegador de
la TV pide pedazos y puede saltar a cualquier parte sin bajar todo.
