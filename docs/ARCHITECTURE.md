# Arquitectura

```
 Celulares (navegador)          Compu conectada a la TV
 ┌──────────────┐         ┌──────────────────────────────────────────┐
 │ /join /phone │◀──WS───▶│ taki-server (axum, puerto 7777)          │
 └──────────────┘  HTTP   │  ├─ /ws        sala en vivo (JSON)        │
                          │  ├─ /api/*     Doctor, logs, biblioteca…  │
 ┌──────────────┐         │  ├─ /media/*   audio (con Range)          │
 │ /tv  (ventana│◀──WS───▶│  └─ /*         web compilada (apps/web)   │
 │ Tauri o nav.)│         │                                          │
 └──────────────┘         │ taki-core   reglas (Room)                │
                          │ taki-media  yt-dlp · LRCLIB · ffmpeg · SQLite
                          │ taki-doctor revisiones + scripts/install │
                          │ taki-logging logs + reporte              │
                          └──────────────────────────────────────────┘
```

## Principios

- **Las reglas viven en `taki-core`** y no tocan red, disco ni reloj: todo
  recibe `now` y se prueba con tests (32 tests cubren turnos, permisos,
  dúos, reacciones, reconexión…).
- **Un solo estado, muchos espectadores.** El servidor guarda una `Room`; cada
  cambio manda `RoomView` completo a todos. Simple y sin desincronizaciones.
  Mensajes puntuales (error, duplicado, «agregada») van solo a quien los pidió.
- **Tipos compartidos.** `ClientMsg`, `ServerMsg` y los modelos se definen en
  Rust y se exportan a TypeScript con `ts-rs` (`cargo test` los regenera en
  `packages/protocol/src/generated`). Si cambias el protocolo, commitea esos archivos.
- **Logs en todos lados.** Ver [DEBUGGING.md](DEBUGGING.md).

## Flujo de una canción

1. El celular manda `addSong { url }`.
2. `taki_core::youtube::video_id` reconoce el link (youtu.be, watch, shorts, music…).
3. Si ya está en la cola → `duplicate` y el celular ofrece **cantar a dúo**.
4. `Pipeline::lookup`: metadatos (biblioteca o `yt-dlp --dump-single-json`).
5. Entra a la cola como `preparing` y en segundo plano `Pipeline::prepare`:
   descarga (con %), letra de LRCLIB, pista sin voz con ffmpeg. Si algo
   secundario falla (letra, ffmpeg) sigue igual y lo deja en el log.
6. `ready` → si la noche empezó y no suena nada, `UpNext` con 20 s para
   «¡Estoy listo!». Si no responde, baja **un** puesto (solo una vez) y pasa el siguiente.
7. `Playing`: la TV pide `/api/songs/{id}` (letra + audio) y reproduce. Al
   terminar manda `songEnded` y la canción pasa al historial con sus reacciones.

## Permisos

| Acción | Quién |
| --- | --- |
| Empezar la noche, mover canciones, pasar el anfitrión | Anfitrión o TV |
| Quitar una canción | Quien la agregó, anfitrión o TV |
| Pausar, seguir, saltar | Quien canta, anfitrión o TV |
| Reaccionar | Cualquiera que no esté cantando (1 por segundo) |

El anfitrión es quien escanea el **QR de anfitrión** de la TV (el QR cambia
después de usarse). Si se desconecta más de 30 s, pasa a quien llegó primero.

## Modo demo

`TAKI_DEMO=1` cambia `YoutubeSource` por `DemoSource`: tres canciones
inventadas que se generan en el momento (WAV con melodía y letra
sincronizada). Cualquier link de YouTube válido «funciona». Lo usan los tests,
Docker y la prueba e2e.

## Variables de entorno

| Variable | Para qué |
| --- | --- |
| `TAKI_PORT` | Puerto (7777). |
| `TAKI_DEMO` | `1` = modo demo. |
| `TAKI_DATA_DIR` | Carpeta de datos (por defecto la del sistema: `~/Library/Application Support/Taki`, `%APPDATA%\Taki`). |
| `TAKI_WEB_DIR` | Web compilada (por defecto la busca junto al binario o en `apps/web/dist`). |
| `TAKI_PUBLIC_HOST` | Dirección que se pone en el QR (útil en Docker). |
| `TAKI_LOG` | Filtro de logs estilo `RUST_LOG` (ej. `debug`). |
| `TAKI_YTDLP`, `TAKI_FFMPEG` | Ruta a esos programas si no están en la carpeta de Taki ni en el PATH. |
| `TAKI_ROOM_CODE` | Fijar el código de la sala (tests). |
| `TAKI_DEMO_DELAY_MS` | Cuánto tarda la «descarga» en modo demo. |

## Carpeta de datos

```
Taki/
├── bin/        yt-dlp y ffmpeg instalados por el Doctor
├── songs/      audio bajado (<id>.m4a) y pista sin voz
├── logs/       taki.log.AAAA-MM-DD (JSON, 14 días) y crash-*.txt
└── taki.db     biblioteca SQLite (canciones y jugadores frecuentes)
```
