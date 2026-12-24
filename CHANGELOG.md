# Cambios

Todos los cambios importantes de Taki. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa
[versionado semántico](https://semver.org/lang/es/).

## [0.2.1] · 2026-12-23

### Arreglos

- El menú de clic derecho de una canción en el admin ya no se cierra solo: se
  cerraba con un scroll de justo antes de abrirlo o de otro panel (por ejemplo, la
  burbuja de actividad). Ahora solo se cierra si la fila se movió.
- La app de escritorio compila con las dependencias al día (`Cargo.lock`).
- La prueba de punta a punta ya no depende de que la compu sea rápida.

## [0.2.0] «Vidrio» · 2026-12-23

### Nuevo

- **Look de vidrio** en toda la app y cuatro personajes para elegir.
- **Modo Equipos**: todos cantan a la vez, con calibración del micrófono y modos de canto.
- **Modo Trivia**: preguntas sobre la canción y el artista, banco de preguntas con IA,
  cola, exportar e importar, y vista previa en el admin.
- **Letra que calza con la voz**: desfase automático, «Revisar letras» con Whisper,
  resincronizar letras de otra versión (Needleman–Wunsch + DTW) y «Arreglar todas».
- **Editor de letra** a pantalla completa con onda vertical, zoom, atajos y duplicar líneas.
- **Biblioteca** en tabla con semáforo, artista → discos → disco, géneros, personas y
  avatares, paquetes `.taki` y repertorio para cargar.
- **Buscar canciones por nombre** en YouTube, con muestra, desde el celular y el admin.
- **Celular nuevo**: escenario, cola en hoja deslizable y botón flotante; «Mi noche».
- **TV**: pantallas de espera, imágenes para compartir y burbuja de actividad.
- **Doctor**: llavero del sistema para la key de Groq y revisión del puerto.
- **Seguridad**: el servidor solo acepta pedidos de la casa (revisa `Host` y `Origin`).
- **Documentación**: manual de usuario con capturas generadas, wiki técnica con diagramas
  y la página «Cómo funciona, fácil».

### Arreglos

- Los tiempos de cada palabra usan DTW: la letra ya no se adelanta en notas largas.
- El desfase automático ya no atrasa la letra.
- La canción queda lista solo cuando la IA ya quitó la voz.
- yt-dlp arranca en 0,2 s en vez de 10 s.
- Sin parpadeos en el editor de letra, el detalle de la canción y las listas.

## 0.1.0 · 2026-12-21

### Nuevo

- Núcleo del juego (sala, jugadores, cola, turnos, permisos, reacciones) y logs.
- Canciones con yt-dlp, LRCLIB y ffmpeg, biblioteca SQLite y modo demo.
- Servidor con WebSocket de la sala, API, Doctor y reporte de debug.
- Web de la TV, los celulares y `/debug` con el design system.
- App de escritorio con Tauri 2, Docker, scripts de chequeo y CI.
- Diseño v1, puntaje de voz, separación de voz con IA y voces de la canción.

[0.2.1]: https://github.com/CristianRonda/taki/releases/tag/v0.2.1
[0.2.0]: https://github.com/CristianRonda/taki/releases/tag/v0.2.0
