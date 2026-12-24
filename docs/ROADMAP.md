---
title: "Hoja de ruta"
---

## v0.1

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

## v0.2 (diseño v1 completo)

- [x] Bienvenida «¿Quién manda?» con el último anfitrión, y «¿A qué jugamos hoy?» en la TV mientras el anfitrión arma la noche (modo, categorías, puntaje). Sin anfitrión, la compu elige con las flechas y Enter.
- [x] Modos **Karaoke libre** y **Batalla a dúo** (Equipos y Trivia se ven como «Próximamente»).
- [x] «¡Hola de nuevo!» en el celular que ya vino; estadísticas por jugador (canciones, mejor voz).
- [x] Agregar solo o a dúo con alguien; buscar en la biblioteca por Todo / Artistas / Canciones / Géneros con récords y veces cantada.
- [x] Repetidas por canción (no solo por link): unirse a dúo, cantarla después, usar la ya lista o «No es la misma».
- [x] Tu turno: «¡Estoy listo!», «Dame un momento» y «Pasar mi turno»; «Te toca en N» y pasos de «Preparando tu canción».
- [x] **Puntaje de voz**: el celular es el micrófono (HTTPS con certificado propio en el puerto 7443), detector de tono YIN, guía de notas en la TV, combo y pistas «Sube/Baja un poco», voz guía baja/alta.
- [x] Partes del dúo (Ana / Diego / Juntos) en la letra y en la guía.
- [x] **Voto secreto** (1–5 estrellas), resultados con ranking de la noche (General / Mejor voz / Público) y **revelación** opcional (en la TV o solo en tu celular).
- [x] **Los Premios de la noche** (5 categorías votadas) y **Los premios de la tribuna**.
- [x] **Escenario 3D** con los avatares «Peluche», cámaras que maneja el anfitrión, baile al ritmo en las partes instrumentales y efectos de reacciones (fuego, estrellas, nube con lluvia).
- [x] **Temas por género** (detectados con YouTube y MusicBrainz; el anfitrión los corrige).
- [x] **Letras con IA** cuando LRCLIB no tiene la canción: Groq (key opcional en el llavero) o whisper.cpp local (lo instala el Doctor).
- [x] Menú del anfitrión: arrastrar para ordenar, vista y cámara, voz guía, puntaje, pasar el control, Los Premios.

## v0.2 «Vidrio» (esta versión)

- [x] Look nuevo en toda la app: atmósfera de noche rosa y ciruela, tarjetas, hojas y controles de vidrio esmerilado (tokens `glass-*` y `atmo-*`).
- [x] **Cuatro personajes** para elegir al entrar (oso de anteojos, alpaca, monstruo flaquito y zorro andino), pintados con el color del jugador, en 3D (pelo en capas y fieltro) y en 2D (celular y listas).
- [x] Baile suave y orgánico: resortes amortiguados por parte del cuerpo, coreografía por género (rock, urbano, balada, salsa, cumbia, pop), tempo medido de la música y coro detectado por energía.
- [x] Boca que sigue la voz de la pista de referencia, con la vocal de la letra (A, E, I, O, U).
- [x] Turno siguiente con el personaje al centro y el conteo alrededor, en la TV y en «¡Te toca!».

## Siguiente

- [x] Separación de voz con IA opcional (audio-separator + Mel-Band RoFormer, se instala desde el Doctor): pista sin voz limpia, guía de tono y letra alineadas con la voz separada. Sin instalar, queda el filtro rápido de ffmpeg.
- [ ] Separación de voz dentro de Taki, sin Python (Rust + ONNX Runtime + MDX-Net).
- [x] Modo Equipos.
- [x] Modo Trivia musical, fase 1 (plantillas, sin IA).
- [x] Modo Trivia, fase 2: preguntas y datos curiosos con IA, con tope de gasto y registro de consultas.
- [ ] Detectar las partes del dúo desde la letra (hoy se reparten por líneas: A, B, juntos).
- [ ] Animaciones propias para géneros sin tema (se guardan para revisar en `/api/library/genres`).
- [ ] Panel de administración.
