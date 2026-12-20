# Hoja de ruta

## v0.1 (esta versión)

- [x] Monorepo, logs en todos lados, pantalla Debug y reporte para copiar.
- [x] Doctor con arreglos de un clic (yt-dlp, ffmpeg) y `taki doctor` en consola.
- [x] yt-dlp se revisa y actualiza al abrir Taki.
- [x] Sala con QR, QR de anfitrión, nombre + color + avatar (mujer/hombre).
- [x] Jugadores frecuentes (autocompletar) y biblioteca de canciones (buscar por canción o artista).
- [x] Cola con links de YouTube, detección de repetidas → dúo, quitar/mover.
- [x] Turnos con «¡Estoy listo!» (20 s, baja un puesto si no responde).
- [x] Pausa/saltar: anfitrión, TV y quien canta.
- [x] Vista «Clásica» con letra sincronizada en el color de quien canta.
- [x] Reacciones anónimas (1 por segundo) con efectos: estrellitas / nube con lluvia.
- [x] Modo demo, Docker, tests (Rust + Bun) y prueba e2e (TV + 3 celulares).
- [x] App de escritorio (Tauri 2).

## Siguiente

- [ ] **Escenario 3D** con los avatares «Peluche» (ya diseñado), cámaras que mueve el anfitrión y bailes que siguen la música.
- [ ] **Puntaje de voz**: celular como micrófono (necesita certificado HTTPS local), detector de tono, guía de notas.
- [ ] **Votación anónima** al final de cada canción y revelación opcional.
- [ ] **«Los premios de la tribuna»** en pantalla (la API `/api/awards` ya existe).
- [ ] Separación de voz con IA (Demucs) en vez de la versión rápida de ffmpeg.
- [ ] Letras con IA (Whisper / Groq) cuando LRCLIB no tiene la canción.
- [ ] Temas por género y modos de juego.
- [ ] Panel de administración.
