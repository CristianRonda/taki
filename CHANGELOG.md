# Cambios

Todos los cambios importantes de Taki. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa
[versionado semántico](https://semver.org/lang/es/).

## [Sin publicar]

### Nuevo

- En el sitio, el aviso de cookies también sale si el navegador tiene «Do Not Track»; con
  «Global Privacy Control» se sigue tomando como «Rechazar».
- **El sitio cuenta adónde va la gente, si aceptas las cookies.** La landing, el manual y la
  wiki miden los enlaces que tocas (a otra parte del sitio, a GitHub, a las descargas, también
  desde el manual, o a otro sitio, del que solo sale el dominio), qué secciones de la landing
  ves, qué preguntas abres, hasta dónde bajas y cuántos resultados da una búsqueda en el manual
  o la wiki, nunca lo que escribes. La política del sitio lo cuenta.
- En la landing, «Apoyar» arriba (una taza de la que salen notas) y «Ponle música» con un
  ecualizador que respira apagado y salta cuando suena. El cursor es un micrófono.
- **El sitio de Taki está en [taki.de-ley.com](https://taki.de-ley.com)**: la landing, el manual
  y la wiki, en Cloudflare, con cabeceras de seguridad. Se publica solo al cambiar algo del sitio en `main`.
- **Taki es de código abierto.** El código se publica con la licencia AGPL-3.0: puedes
  usarlo, cambiarlo y compartirlo. Para usarlo en un producto cerrado hay una licencia
  comercial ([LICENSING.md](LICENSING.md)). Para contribuir, mira
  [CONTRIBUTING.md](CONTRIBUTING.md).
- **La página de Taki.** Una landing que cuenta qué es Taki, con el logo que se vuelve
  música, «Cómo funciona» en 3D, los modos, la privacidad, las descargas y las preguntas
  frecuentes; el manual y la wiki van en el mismo sitio y llevan de vuelta a ella. En un
  celular que no aguanta la 3D se ven la TV y el celular sin 3D, y todo se lee sin JavaScript.
- **Música en la página, si la quieres.** El botón «🔊 Ponle música» de arriba toca bajito
  un loop original con charango y quena, hecho con código, y la página late con los golpes.
  Nunca suena solo y la música no se baja hasta que lo tocas; cuando lo tocas, suena al toque.
- **El manual y la wiki, listos para la IA.** Cada página tiene el botón «Copiar para IA»,
  que copia la página en Markdown, y un menú para verla en Markdown o preguntarle a ChatGPT
  o a Claude sobre ella. Para los agentes están `/llms.txt` y `/llms-full.txt`, también en el
  pie de la landing.
- **Cookies del sitio, solo si aceptas.** La página, el manual y la wiki preguntan con un
  aviso abajo («Aceptar» o «Rechazar»); sin aceptar no se mide nada ni se guarda ninguna
  cookie, y con «Do Not Track» o «Global Privacy Control» ni siquiera pregunta. Se cambia en
  «Preferencias de cookies», al final de cada página. La política, con la sección del sitio,
  se lee en `/privacidad/`.
- **Invítame un café.** Al final de la página y en `/apoyar/` puedes apoyar a Taki con
  Deuna desde Ecuador (con su QR) o con PayPal desde cualquier país, cada uno con su logo
  oficial. El repo trae el botón
  «Sponsor» de GitHub y el README, la sección «Apoya a Taki».
- **Nuevo correo de contacto: taki@de-ley.com.** Los términos y la política de
  privacidad lo usan para dudas, quejas y pedidos sobre tus datos. Como cambió el texto,
  Taki te pide aceptarlos otra vez.

## [0.2.8] · 2026-12-29

### Nuevo

- **Preguntas de trivia más humanas.** Los datos curiosos ya no salen como una oración
  larga de Wikipedia con un detalle cambiado: la IA arma una pregunta corta con cuatro
  opciones, como en un concurso («¿Con quién la cantó a dúo?»), y al revelar la TV
  cuenta el dato. En el admin puedes corregir la pregunta y cada opción. Los datos de
  antes siguen como «¿verdadero o falso?».
- **Aprobar o descartar varios datos curiosos a la vez.** Marca los que quieras (o
  todos los de la página) y apruébalos o descártalos de una vez.

### Arreglos

- **La compu se pone menos lenta mientras Taki prepara canciones.** Quitar la voz con IA
  y Whisper llenan la tarjeta gráfica por un par de minutos en cada canción, y corrían
  con prioridad normal. Ahora corren con prioridad baja: tardan lo mismo si la compu
  está libre y, si la estás usando, tus apps van primero.
- **Menos datos curiosos perdidos por respuestas raras de la IA.** Cuando la IA devolvía
  el JSON revuelto, cortado o con un dato vacío, Taki botaba la respuesta entera («La
  respuesta no era JSON»). Ahora la arregla sola y se queda con lo que sirve; las
  canciones que habían fallado así se vuelven a buscar.
- **La key de Groq ya no se pierde al actualizar en Linux.** Se guardaba en un llavero
  que se borra al reiniciar; ahora queda también en el llavero del escritorio (GNOME
  Keyring o KWallet).
- **El «¡Gracias!» de informar una canción se ve.** Si pedías saltarla, el celular pasaba
  a la votación antes de mostrarlo; ahora sale primero y la canción se salta después.

## [0.2.7] · 2026-12-29

### Nuevo

- **Agentes de IA con MCP.** Claude, Codex, OpenCode, Cursor o Gemini CLI se pueden
  conectar a Taki y ayudarte con la biblioteca: buscar, agregar canciones desde
  YouTube, corregir datos, sincronizar y arreglar letras, correr el Doctor y leer los
  logs. Se conectan con `Taki mcp` (el mismo programa de la app; `taki mcp` en la
  consola) y solo desde la compu donde corre Taki. No pueden borrar canciones ni sacar
  a nadie. Cómo conectarlo, en el manual: Biblioteca › Agentes de IA (MCP).

## [0.2.6] · 2026-12-28

### Nuevo

- **Cerrar la ventana no apaga Taki.** La app de escritorio queda en la bandeja del
  sistema (la barra de menú en la Mac, junto al reloj en Windows y Linux) y el
  servidor sigue para la TV en el navegador y los celulares. Desde el ícono:
  **Abrir Taki**, **Abrir la TV en el navegador** y **Salir de Taki**. Si se abre
  Taki otra vez, se muestra la ventana que ya estaba abierta.
- **¿Dónde va la TV?** Después del Doctor, la app pregunta si la TV va en su ventana
  (para HDMI o AirPlay) o en el navegador (Chrome, Safari o Edge, en pantalla
  completa). Con la TV en el navegador, la ventana queda con «Taki está corriendo»,
  con botones para abrir el navegador otra vez o volver a la ventana.
- **La TV con navegador entra sin cables.** En esa pantalla sale la dirección para
  una TV con navegador (Android TV, Smart TV) en la misma WiFi, siempre con `http://`
  y la IP de la compu (por ejemplo `http://192.168.0.10:7777/tv`): nunca `localhost`
  ni un nombre como `taki.local`, que en otra TV no abren. Sin red no se muestra.

### Arreglos

- **Las preguntas de «¿Seguro?» salen en la app de escritorio.** Saltar, empezar de
  nuevo, terminar la noche, pasar el control, sacar a alguien y borrar canciones,
  géneros o personas usaban la ventana del navegador, que en la app no aparecía (y
  la acción no se hacía). Ahora es una ventana de Taki, igual en la TV, el celular
  y la biblioteca.
- **El menú angosto de la biblioteca se despliega por grupo.** Con «Solo íconos»
  salían todas las vistas sueltas, sin saber cuál era cuál; ahora hay un ícono por
  grupo y al tocarlo se abren sus vistas al lado, con su nombre.
- **El menú de la biblioteca en el celular se ve como en la compu**: el mismo vidrio
  con la luz rosada arriba, no un gris oscuro.

## [0.2.5] · 2026-12-25

### Nuevo

- **Taki elige solo la letra que calza con la canción.** Con la voz separada,
  califica la letra de ahora y hasta 10 versiones de LRCLIB contra lo que se canta
  de verdad (la primera de la lista no siempre es la mejor: a veces es la tercera o
  la séptima). A la ganadora la corre lo que haga falta o, si es de otra versión, la
  sincroniza con el audio, como el botón «Sincronizar con el audio» pero sin
  tocarlo. Si ninguna calza o no hay letra, la saca del audio con whisper.cpp.
- **«Letra por revisar» al agregar una canción.** Si al final ninguna versión
  calza (o no hay letra), la canción queda marcada en la cola y a quien la agregó le
  sale una hoja que sugiere no cantarla ahora, con **Quitarla de la cola** o
  **Dejarla igual**, en cualquier modo (en Equipos, quitarla retira la propuesta).
  En «¡Te toca!» se recuerda que puede pasar su turno. La marca se quita sola cuando
  el anfitrión la arregla o la marca bien en la biblioteca.
- **«Arreglar todas» en Con problemas → Letras elige la versión que calza**: a las
  que no calzan, son de otra canción o no tienen letra les prueba las versiones de
  LRCLIB, alinea la ganadora con la voz o la saca del audio. Las que ya se probaron
  y no calzaron no se repiten; las que sin Whisper solo se compararon con la
  melodía se vuelven a probar cuando está instalado.
- **El Doctor ofrece instalar whisper.cpp aunque tengas key de Groq**: es lo que
  escucha la voz para revisar y alinear las letras.

### Arreglos

- **Las animaciones de Equipos y Trivia se quedaban quietas en la app de
  escritorio** (en el navegador sí se movían). En la app el audio arranca en pausa y
  a los pocos milisegundos suena: el reloj de la animación se quedaba en el primer
  cuadro.
- **Con «Solo público» el celular de quien canta parecía dañado**: sin micrófono,
  sin puntaje y sin decir por qué. Ahora lo explica y el anfitrión puede volver a
  contar la voz desde ahí; al elegir «Solo público» se avisa que apaga el micrófono.
- **Canciones con hashtag en el título** («Nadie Como Tú #NadieComoTu») no
  encontraban su letra: ahora el hashtag no cuenta para buscarla.
- **«Thank you.» al principio de una letra sacada del audio**: era Whisper
  inventando en el silencio; ya no se guarda.

## [0.2.4] · 2026-12-24

### Nuevo

- **Botón «Biblioteca» en la TV** (y la tecla **A**): abre el admin en la misma
  ventana, desde el Doctor o con la sala abierta (no mientras se canta). «Volver a
  la TV» regresa y la sala sigue abierta. Antes, en la app de escritorio no había
  cómo llegar al admin.

### Arreglos

- **Quitar la voz con IA no se instalaba**: audio-separator 0.49.2 usa `packaging` sin
  pedirlo. Ahora el instalador (Mac, Linux y Windows) prueba que abra y, si le falta
  un módulo de Python, lo instala solo y vuelve a probar. Una instalación que quedó a
  medias se termina sola, en segundo plano, al abrir Taki.
- **«FFmpeg is not installed» al quitar la voz** con la app abierta desde el Finder:
  macOS le da un PATH mínimo y audio-separator no veía el ffmpeg de Taki. Ahora todo
  lo que Taki lanza recibe la carpeta de Taki (y la de Homebrew) en el PATH.
- **whisper.cpp no se instalaba en Windows**: sus binarios ya no están en «latest»;
  ahora se busca el release más nuevo que los trae, y el modelo baja más rápido.
- **La key de Groq parecía perdida**: si el llavero daba un error (o tocabas
  «Denegar»), Taki seguía sin key hasta cerrarse. Ahora vuelve a probar a los 5 min.
- **El Mac ya no pide el llavero en cada versión**: la app sale firmada con un
  certificado propio de Taki, así «Permitir siempre» sigue valiendo al actualizar.
  (La primera vez con esta versión lo pide una vez más.)
- **La ventana de error de la app de escritorio salía en blanco**: ahora se ve el
  mensaje (por ejemplo, que otro Taki ya usa el puerto 7777) y dónde están los logs.

## [0.2.3] · 2026-12-24

### Arreglos

- **La app de Mac ya no se cierra de golpe si no puede arrancar** (por ejemplo, si
  otro Taki ya usa el puerto 7777): muestra la ventana con el error y dónde están los
  logs. Si el puerto está ocupado, dice que cierres el otro Taki y vuelvas a abrir.

## [0.2.2] · 2026-12-24

### Nuevo

- **Términos de uso y privacidad** (`docs/legal/`): el Doctor los muestra al abrir
  Taki por primera vez, con un resumen y los dos textos completos. Hasta aceptarlos
  no se instala nada (ni desde la TV, ni con `taki doctor --fix`, ni al arrancar) y no
  se abre la sala. Si los textos cambian, se piden otra vez.
- **Registro de uso con PostHog** (obligatorio al aceptar los términos): salas
  abiertas, canciones cantadas, letras transcritas, modos de juego, trivia, premios,
  arreglos del Doctor y, cada minuto, cuántas personas hay conectadas (para ver
  cuántas cantan a la vez). Los avisos y errores de los logs van a PostHog Logs.
  Sin nombres, títulos, letras ni audio; los logs se limpian de rutas, IP y correos.
  Eventos y tablero en `docs/ANALYTICS.md`.
- **Opinar o reportar un error**: un botón al final de la noche, de la trivia y de
  equipos (TV y celular), siempre en el admin y en el Doctor. Lo que se escribe (y el
  correo, si lo pones) llega a la encuesta «Feedback de Taki» de PostHog.
- **Informar una canción**: en los controles de la canción hay una bandera. Quien
  canta (o el anfitrión) elige qué pasa (la letra no calza, es de otra canción, el
  audio está mal u otra cosa) y, si quiere, la salta de una vez. En la biblioteca
  queda en rojo como «Informada», primero en la pestaña «Letras», con quién lo dijo;
  se quita con «Ya está bien», y lo de la letra se olvida solo cuando la letra cambia.
- **El admin en el celular**: barra arriba con el menú, buscar y feedback; el menú
  se abre encima y se cierra al elegir; todo a lo ancho de la pantalla, y la ficha
  de una canción a pantalla completa.
- **Editor de letra en el celular**: un interruptor para ver la onda en horizontal o
  en vertical (se recuerda), acercar y alejar pellizcando con dos dedos en las dos,
  y los controles que se usan poco detrás de un botón.
- **Licencia** (`LICENSE.md`): Taki es privado, todos los derechos reservados, y está
  prohibido usarlo para entrenar IA (`NO-AI-TRAINING.md`, y `robots.txt` en el manual y
  la wiki contra los rastreadores de IA). **Guía para agentes de IA** (`AGENTS.md`):
  módulos, estilo de código, pruebas, seguridad y git; `CLAUDE.md` la importa.
- **Instaladores para Linux** (`.deb` y `.AppImage`) además de Mac y Windows.
- **Hoja de ruta** nueva por versiones (`docs/ROADMAP.md`): animaciones, encontrar
  mejor las canciones, elegir la IA y Taki distribuido.

### Arreglos

- **Menú del admin** en acordeón: «Canciones» (todas, con problemas, artistas, discos,
  décadas, por género), «Organizar» (agregar, exportar e importar, géneros), «Trivia»
  (IA, preguntas, datos curiosos) y «Personas». Se recuerda qué grupos dejaste
  abiertos y el de lo que estás viendo se abre solo.
- **Editor de letras** más compacto: los controles son íconos con tooltip, las
  explicaciones largas pasaron a un «?», y la velocidad es un riel con bolita
  (0,5× · 1× · 1,5× · 2×). **Ctrl (⌘) + arrastrar** una línea mueve también todas
  las de abajo; Ctrl + clic sigue eligiendo varias.
- **Hoja del anfitrión** más compacta: grupos con su ícono (La noche, Personas,
  La TV), cada ajuste en una fila con su color, la vista y la voz guía en la misma
  fila, y «Los Premios» y «Terminar la noche» lado a lado.
- **Fondos al cantar**: el Neón Taki (el de las canciones sin género) y el de cumbia
  y tropical estaban quietos; ahora se mueven como los demás. Al terminar la noche,
  la tribuna muestra las carátulas de lo que se cantó subiendo por detrás.
- **Trivia**: el puntaje grande del final ya no se corta (13.544 salía como 544) y
  la pantalla de después de cada pregunta ordena a los equipos por lo que ganaron
  en esa pregunta.
- **Votar ya no es obligatorio**: «No votar» en Los Premios, «Saltar votación» y
  «Terminar la noche» para el anfitrión (vacía la cola y va a los resultados), en
  el karaoke libre y en Equipos. El ajuste «Votación del público» la apaga toda.
- **Batalla a dúo**: el celular de la segunda persona mostraba a quien eligió la
  canción; ahora cada quien se ve a sí mismo. En la batalla los dos cantan toda la
  canción, y la hoja de agregar arranca en «Batalla».
- **Personas que no están**: el anfitrión puede quitar a alguien desde Personas,
  también a quien ya cantó (sale de la sala y sus canciones quedan en los
  resultados; si vuelve con su nombre, recupera su lugar). Un celular oculto o sin
  conexión deja de contar a los 10 s y, si era el último que faltaba por votar, la
  votación se cierra sin esperar al reloj.
- **Hoja del anfitrión más clara**: la noche, las personas (con su estado y la
  corona o la ✕ en cada una) y los botones de la noche, sin amontonarse.
- **El celular ya no se recarga al deslizar** (jalar para actualizar), así no
  vuelve a pedir el micrófono en plena canción. Los controles de la canción (voz
  guía, desde el inicio, pausa, ajustar letra y saltar) pasan arriba como íconos,
  y la barra de desplazamiento ya no se ve.
- **Dúo en modo libre**: solo cuenta tu voz en tus líneas. Cuando le toca a la
  otra persona sale «Espera tu turno» con los segundos que faltan.
- **Trivia**: el año se elige en un panel grande deslizando el dedo (arriba o a
  la derecha sube), con «−» y «+». Pausa y siguiente pregunta van arriba.
- Vibración corta al votar y doble cuando salen los resultados (en Android).
- **Compartir desde «Mi noche»**: la imagen para redes se abría detrás de la
  hoja y no se veía. Ahora sale encima.
- **IA con Groq más pareja**: lo de segundo plano iba sin freno hasta la mitad
  del día (con ráfagas que Groq frenaba con «429») y después a una consulta cada
  86 s. Ahora va al ritmo de «Consultas por hora en segundo plano» (30 por
  defecto, de 1 a 600) en Ajustes de IA. La reserva del día sigue intacta.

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

[0.2.8]: https://github.com/CristianRonda/taki/releases/tag/v0.2.8
[0.2.7]: https://github.com/CristianRonda/taki/releases/tag/v0.2.7
[0.2.6]: https://github.com/CristianRonda/taki/releases/tag/v0.2.6
[0.2.5]: https://github.com/CristianRonda/taki/releases/tag/v0.2.5
[0.2.4]: https://github.com/CristianRonda/taki/releases/tag/v0.2.4
[0.2.3]: https://github.com/CristianRonda/taki/releases/tag/v0.2.3
[0.2.2]: https://github.com/CristianRonda/taki/releases/tag/v0.2.2
[0.2.1]: https://github.com/CristianRonda/taki/releases/tag/v0.2.1
[0.2.0]: https://github.com/CristianRonda/taki/releases/tag/v0.2.0
