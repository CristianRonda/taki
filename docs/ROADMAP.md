---
title: "Hoja de ruta"
---

Qué trae cada versión de Taki y hacia dónde va. Lo marcado ya está hecho; lo demás
es el plan, en el orden en que pensamos hacerlo. Lo que ya salió en detalle está en
el [CHANGELOG](../CHANGELOG.md).

**Cómo leer las versiones.** Taki usa versionado semántico mientras está en 0.x: el
segundo número (0.**3**) es una versión con algo nuevo grande y un nombre; el tercero
(0.2.**2**) son arreglos y mejoras chicas. La 1.0 llega cuando se instale y se use sin
ayuda en cualquier casa.

## En resumen

| Versión | Nombre       | De qué se trata                                                      |
| ------- | ------------ | -------------------------------------------------------------------- |
| 0.1     | —            | Lo básico: sala, cola, letra y Doctor ✅                             |
| 0.2     | «Vidrio»     | Diseño v1, puntaje de voz, Equipos, Trivia y personajes ✅           |
| 0.2.2   | —            | Términos, registro de uso, feedback y admin en el celular (en curso) |
| 0.3     | «Movimiento» | Animaciones y UI/UX pulida en todas las pantallas                    |
| 0.4     | «Detective»  | Encontrar y reconocer mejor las canciones (local y con IA)           |
| 0.5     | «Muchas IAs» | Elegir la IA: Groq, ChatGPT, Claude, Gemini o una local              |
| 0.6     | «Red»        | Distribuido: varias compus de la casa y bibliotecas entre casas      |
| 1.0     | «Para todos» | Instalar y usar sin ayuda en Mac, Windows y Linux                    |

## v0.1 · 2026-12-21 ✅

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

## v0.2 · diseño v1 completo ✅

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

## v0.2.0 «Vidrio» · 2026-12-23 ✅

- [x] Look nuevo en toda la app: atmósfera de noche rosa y ciruela, tarjetas, hojas y controles de vidrio esmerilado (tokens `glass-*` y `atmo-*`).
- [x] **Cuatro personajes** para elegir al entrar (oso de anteojos, alpaca, monstruo flaquito y zorro andino), pintados con el color del jugador, en 3D (pelo en capas y fieltro) y en 2D (celular y listas).
- [x] Baile suave y orgánico: resortes amortiguados por parte del cuerpo, coreografía por género (rock, urbano, balada, salsa, cumbia, pop), tempo medido de la música y coro detectado por energía.
- [x] Boca que sigue la voz de la pista de referencia, con la vocal de la letra (A, E, I, O, U).
- [x] Turno siguiente con el personaje al centro y el conteo alrededor, en la TV y en «¡Te toca!».

## v0.2.1 · 2026-12-23 ✅

- [x] El menú de clic derecho del admin ya no se cierra solo.
- [x] La app de escritorio compila con las dependencias al día.
- [x] La prueba de punta a punta no depende de que la compu sea rápida.

## v0.2.2 (en curso)

- [x] Separación de voz con IA opcional (audio-separator + Mel-Band RoFormer, desde el Doctor).
- [x] Modo Equipos y Modo Trivia (fase 1 con plantillas, fase 2 con IA, tope de gasto y registro de consultas).
- [x] Panel de administración: biblioteca, problemas, artistas, discos, géneros, trivia, personas, exportar e importar.
- [x] Menú del admin en acordeón con categorías.
- [x] **Términos de uso y privacidad** obligatorios en el Doctor antes de instalar o abrir la sala.
- [x] **Registro de uso con PostHog**: salas, canciones, letras transcritas, modos, personas conectadas y errores.
- [x] **Opinar o reportar un error** al final de la noche, de la trivia y de equipos, en el admin y en el Doctor.
- [x] **Informar una canción** mientras se canta (letra, audio, otra canción).
- [x] **Admin en el celular**: menú que se abre encima, todo a lo ancho, ficha de canción a pantalla completa.
- [x] **Editor de letra en el celular**: vista horizontal o vertical de la onda y zoom pellizcando.
- [x] Votar ya no es obligatorio; personas que no están se pueden quitar.
- [ ] Subir la versión a GitHub y sacar el instalador.

## v0.3 «Movimiento» · animaciones y UI/UX

Que todo se sienta vivo y claro, sin que nadie tenga que adivinar qué tocar.

- [ ] **Sistema de movimiento** en `packages/design-tokens`: duraciones, curvas y resortes con nombre
      (`motion-fast`, `motion-sheet`…), para que la TV, el celular y el admin se muevan igual.
- [ ] **Transiciones entre pantallas** de la TV (espera → turno → canción → resultados) sin cortes en seco.
- [ ] **Hojas y menús del celular** que siguen al dedo (arrastrar para cerrar, con rebote).
- [ ] **Resultados y premios con más fiesta**: conteo de puntos, confeti por equipo, la corona que cae.
- [ ] **Animaciones propias para géneros sin tema** (hoy se guardan para revisar en `/api/library/genres`).
- [ ] **Estados vacíos y de carga** con esqueletos en vez de «Cargando…».
- [ ] **Vibración** en momentos clave (te toca, votaste, ganaste) donde el celular lo permita.
- [ ] Revisar todo con «Reducir movimiento» del sistema y con lector de pantalla.
- [ ] Medir: ninguna animación por debajo de 60 cuadros por segundo en una TV o compu modesta.

## v0.4 «Detective» · encontrar y reconocer canciones

Hoy, si LRCLIB no tiene la canción o el título de YouTube viene raro («(Video Oficial) HD
ft. …»), la letra o los datos fallan. La idea es probar en orden, de lo local y gratis a lo
que cuesta, y mostrar qué tan seguro está Taki.

- [ ] **Mejor limpieza del título** (ya existe `normalize_title` en `taki-core`): juntar los
      casos que hoy fallan (con «Informar una canción» y el registro de uso), volverlos tests
      y cubrirlos: separar artista y canción, «feat.», «ft.», «x», versiones en vivo y covers.
- [ ] **Búsqueda aproximada** en LRCLIB y MusicBrainz (con errores de tipeo y sin tildes) y
      probar varias combinaciones antes de rendirse.
- [ ] **Reconocer por el sonido**, sin internet: huella acústica (Chromaprint) y consulta a
      AcoustID / MusicBrainz para saber qué canción es aunque el título no diga nada.
- [ ] **Índice local** de lo que ya se cantó y se corrigió en esta casa: si alguien ya la
      arregló, la próxima vez sale bien sola.
- [ ] **La IA como último paso**: que adivine artista y canción desde el título y la descripción
      del video, y que la letra transcrita con Whisper se compare con la que se encuentre.
- [ ] **Confianza visible**: «Seguro», «Revisar» o «No la encontré», con un «¿Es esta?» para
      elegir entre las opciones en el celular y en el admin.
- [ ] **Detectar las partes del dúo desde la letra** (hoy se reparten por líneas: A, B, juntos).
- [ ] Separación de voz dentro de Taki, sin Python (Rust + ONNX Runtime + MDX-Net).

## v0.5 «Muchas IAs» · elegir la IA

Hoy la IA es Groq (y Whisper local para letras). La idea: un solo lugar para elegir quién
hace cada cosa, con su costo y su tope.

- [ ] **Una capa común de proveedores** en Rust: misma forma de pedir, reintentos, límites y
      registro de costo, sin importar quién responda.
- [ ] **ChatGPT (OpenAI)**, **Claude (Anthropic)** y **Gemini (Google)** además de Groq; la
      clave de cada uno en el llavero del sistema, como la de Groq.
- [ ] **IA local** con Ollama o LM Studio: trivia y datos curiosos sin internet ni costo.
- [ ] **Elegir modelo por tarea** (preguntas, datos curiosos, letras, títulos) y ver el precio
      estimado antes de gastar; tope de gasto por proveedor.
- [ ] **Si uno falla, el siguiente**: orden de respaldo (por ejemplo, local → Groq → Claude).
- [ ] Comparar calidad: el mismo lote de preguntas con dos IAs, lado a lado en el admin.

## v0.6 «Red» · Taki distribuido

Paso a paso, de lo más útil y seguro a lo más difícil.

- [ ] **Varias compus de la misma casa**: una conectada a la TV y otra (con mejor tarjeta de
      video) que baja canciones, quita la voz y transcribe. Se encuentran solas en la WiFi.
- [ ] **Bibliotecas entre casas**: compartir canciones ya listas con amigos (los paquetes
      `.taki` de hoy, pero con un link o un código, y solo lo que cada quien elige).
- [ ] **Respaldo** de la biblioteca y de las personas en otra compu o en una carpeta de la nube que elijas.
- [ ] **Noche entre dos casas** (experimental): cada casa en su TV, con turnos, votos y
      puntajes compartidos. El audio de cada casa queda en su casa; solo viajan los datos del juego.

## v1.0 «Para todos»

- [ ] Instaladores firmados para Mac, Windows y Linux, y actualización automática desde la app.
- [ ] Primera vez guiada: del Doctor a la primera canción en menos de 5 minutos, sin consola.
- [ ] Que funcione en una compu modesta (medido) y con la TV por HDMI, Chromecast o AirPlay.
- [ ] Manual y wiki al día, con video corto de cómo se usa.

## La página de Taki (landing, manual y wiki)

Lo que queda de la revisión de la landing, para después de abrir el repo:

- [ ] Una página de la wiki sobre el sitio (`apps/site`): cómo se arma la 3D, cuándo se
      carga (`lib/enhance.ts`, con la medida de cuadros en iPhone) y el presupuesto de peso.
- [ ] El favicon sale de `tokens.json` (hoy son tres copias con los colores a mano).
- [ ] Pósteres de los clips en un formato que abra Safari antes de la 16 (hoy `.avif`).
- [ ] Al publicar (fase 3), revisar que `og:image` empiece con `https://` y el dominio real.
- [ ] Durante el fundido de entrada de la 3D (0.6 s), el video puede ir en otro momento.
- [ ] Pendientes chicos de la fase 1 (código de conducta, `cla.yml`, notas de versión) y
      de `packages/site-kit` (`internalLinks`, `resolvePath`).

## Ideas para después

Sin fecha; se decide según lo que diga el feedback y el registro de uso.

- **MCP, segunda fase**: armar la cola de la noche y generar trivia desde el agente, y
  un botón en la app que copie la configuración para cada agente.

- **Torneos y temporadas**: varias noches que suman, con ranking histórico de la casa.
- **Logros** («Primera canción», «10 dúos», «Récord de la noche»).
- **Listas de la noche** armadas antes (cumpleaños, navidad, años 80).
- **Video del momento**: los mejores 15 segundos de la noche para compartir.
- **Micrófonos USB o inalámbricos** además del celular.
- **Otros idiomas** para la app (inglés, portugués).
- **App para Smart TV** que solo muestre la pantalla, con la compu haciendo el trabajo.
