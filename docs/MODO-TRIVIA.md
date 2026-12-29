---
title: "Modo Trivia"
---

Preguntas con las canciones de tu biblioteca: suena un pedacito, sale una
pregunta y cada uno responde en su celular. Las pantallas están diseñadas en el
canvas «Taki · Modo Trivia (flujo)»; este documento dice qué hace cada parte y
cómo se arma por dentro. Si algo de aquí no calza con el canvas, manda el canvas.

Fase 1: preguntas de plantilla, sin IA. Fase 2: preguntas y datos curiosos con
IA (Groq), la elección de modelo por tarea, el tope de gasto y el registro de
cada consulta. Sin clave de Groq todo sigue funcionando con plantillas.

## Reglas

**Quiénes juegan**
- **Equipos** o **cada uno** (versus = un equipo de una persona).
- Si la noche ya tenía equipos (del Modo Equipos o de una trivia anterior), se
  usan esos. Si no, se arman con la misma pantalla de Equipos («Elige tu
  equipo»), de 1 a 4 por equipo.
- Empezar una trivia vacía la cola de canciones.
- Quien llega tarde entra al equipo más chico (en versus, a la siguiente).

**Preguntas** (`QuestionKind`)
| Tipo | Qué suena | Qué se pregunta |
| --- | --- | --- |
| Intro | El inicio de la canción | ¿Quién la canta? / ¿Cómo se llama? |
| Solo voz | La voz separada, desde el coro (solo canciones con voz separada) | ¿Qué canción es? |
| Completa la letra | Hasta justo antes de la línea | ¿Qué sigue? |
| ¿De qué año? | El coro | El año (con la regla) |
| Portada borrosa | — (la portada se va aclarando) | ¿Qué canción es? |
| Verdadero o falso | — (luego otra del mismo artista desde el coro) | Una frase con un dato real o cambiado |

- Las opciones falsas salen de canciones parecidas de tu biblioteca (mismo
  género o década). Las líneas instrumentales («♪», «(coro)») no se usan.
- «¿De qué disco?» se salta los recopilatorios.

**Puntos**
- Acierto: de 1000 (al instante) a 500 (al final del tiempo). Error: 0.
- Año: 1000 − 100 por año de diferencia, y también baja con el tiempo.

**Voto del equipo**
- El equipo va con la opción más votada; si hay empate, la que respondieron
  más rápido en promedio. El tiempo del equipo es el promedio de quienes
  votaron esa opción.
- Año: la mediana; con dos personas, el promedio (redondeado).

**Tiempo**
- 15 s por pregunta por defecto (admin → Banco de preguntas → «Tiempo para
  responder», se guarda solo). La del año tiene 5 s más.
- El anfitrión elige al armar: rápido (−5 s), normal o con calma (+5 s).

**Etapas** (`TriviaStage`)
`setup` → (`forming`) → `loading` → por cada pregunta `question` → `answer` →
`blame` → `standings` → … → `final`.
- La respuesta se revela sola cuando responden todos o se acaba el tiempo.
- «¿Quién tuvo la culpa?» (`blame`): equipo por equipo, quién votó qué y las
  etiquetas «La culpa», «Tenía razón», «La salvaron» (año: «El más cerca»,
  «El más lejos»). No sale en versus; se apaga al armar o desde el celular del
  anfitrión, que también puede saltarla.
- Anfitrión: Pausar / Seguir y Saltar (cierra la pregunta o pasa al siguiente
  paso). En la compu de la TV: espacio pausa, S salta.
- El final usa el de Equipos (`TvFinal`); «Otra partida» vuelve a «Arma la
  trivia» con los mismos equipos.

**Música**
- Si la pregunta tenía canción, sigue sonando durante la respuesta, la culpa y
  «Así van» (de la voz sola pasa a la canción completa en el mismo punto).
- En V o F suena otra del mismo artista desde el coro.

**Sin repetir**
- Primero las que nunca salieron; nunca dos preguntas de la misma canción en
  una partida; una canción no repite tipo en 5 partidas.
- Cuando un filtro tiene menos de 30 sin salir, se vuelven a armar (otra
  variante) las que más salieron. Las canciones nuevas traen sus preguntas.
- Las corregidas a mano no se vuelven a armar solas.

**Filtros** (al armar)
- Todo / Década / Género / Artista / Cantadas (todo lo cantado o con récord),
  con cuántas canciones tiene cada uno. Con menos de 15 no se puede elegir.
- 8, 12 o 20 preguntas.

## Cómo está armado

- **Reglas** (`taki-core/src/trivia.rs`, pruebas en `trivia_tests.rs`):
  plantillas, puntos, voto del equipo, etiquetas de la culpa, selección sin
  repetir y la máquina de etapas `TriviaGame` (recibe `now`). La sala
  (`room/trivia.rs`) la conecta: `room.trivia`, mensajes `triviaStart`,
  `triviaNext`, `triviaAnswer`, `triviaPause`, `triviaSkip`, `triviaBlame`.
- **Secretos**: `RoomView` se manda a todos, así que mientras se responde la
  pregunta va sin respuesta (`Question::hidden`) y los votos no viajan (solo
  quién ya respondió).
- **Banco** (`taki-media/src/trivia_bank.rs`, esquema v10): tablas
  `trivia_questions`, `trivia_games`, `trivia_asked`.
- **Servidor** (`taki-server/src/trivia.rs`): arma las preguntas en un hilo
  aparte cuando la partida entra en `loading`, guarda los resultados de cada
  pregunta y las rutas `/api/trivia/filters` y
  `/api/admin/trivia/{questions,generate,settings}`.
- **Web**: TV en `apps/web/src/tv/trivia/` (tableros de 1280×720 copiados del
  canvas, música en `audio.ts`), celular en `apps/web/src/phone/trivia/`,
  admin en `apps/web/src/admin/TriviaBank.tsx`, textos y cálculos compartidos
  en `apps/web/src/lib/trivia.ts`.

### Cuando cambia la letra

La letra cambia al editarla, sincronizarla, sacarla del audio, elegir otra
versión o correrla. Lo que depende de ella se pone al día solo:

- **Tiempos**: al jugarse (y al verse en el banco) cada pregunta pasa por
  `trivia::retime`. Ahí se recalculan el pedazo de «Completa la letra», el coro
  de «Solo voz», «Año», «Dato curioso», «Verdadero o falso» y lo que suena al
  revelar. Con la letra corrida suena igual que si se armara hoy.
- **«Completa la letra»** que ya no encuentra su línea, o cuya línea ya no
  sigue con la respuesta, se vuelve a armar con la letra nueva. Cuenta como
  nueva. Si la letra ya no da para una, se borra del banco.
- **«Letra contada raro»** cuya línea ya no está se olvida, junto con su
  pregunta, y la cola de la IA la vuelve a pedir. Si la línea sigue, se
  conserva y no se gasta otra consulta. Las que no tenían una línea buena se
  vuelven a intentar si la letra nueva sí la tiene (`trivia::retold_is_stale`).
- **Cuándo**: apenas cambia desde el administrador (`trivia::lyrics_changed`) y,
  antes de armar cualquier partida, para todas las canciones
  (`follow_lyrics` dentro de `ensure_bank`). Eso cubre lo que cambia sin
  pasar por el editor, como «Arreglar todas» o una importación.
- **Partida en curso**: las preguntas de esa canción que todavía no salen toman
  la letra nueva. La que está en pantalla no se toca.
- **No se tocan**: las editadas a mano y las descartadas. Tampoco las opciones
  falsas de «Completa la letra», que son líneas de otras canciones.

## IA (fase 2)

La IA nunca inventa la respuesta: solo transforma algo cuya respuesta ya
sabemos (el título en emojis, una línea de la letra «contada raro») o resume un
texto de Wikipedia citando la frase exacta.

- **Tipos nuevos**: `Emoji`, `Retold` (letra contada raro) y `Fact` (dato
  curioso: una pregunta corta con cuatro opciones; los datos guardados antes de
  la 0.2.8, sin pregunta, salen como verdadero o falso). En la respuesta, la TV muestra la tarjeta
  «Dato curioso»; si no está aprobado dice «Según Wikipedia».
- **Datos curiosos**: se busca la página de la canción (o del disco) en
  Wikipedia en español, que debe nombrar al artista. La IA devuelve hasta 3
  datos, cada uno con su cita; `find_quote` comprueba que la cita esté en el
  texto (si ninguna está, la consulta se marca como fallida). Cada dato trae
  además su pregunta, al estilo de un concurso: `pregunta` (máximo 14 palabras,
  con tuteo), `respuesta` (1 a 5 palabras) y `otras` (3 falsas del mismo tipo).
  `check_quiz` la descarta si no termina en «?», pasa de 18 palabras, regala la
  respuesta en la pregunta o no trae tres opciones distintas; entonces el dato
  se guarda sin pregunta (esquema v14: `question`, `answer`, `wrong`, una opción
  por línea). Se revisan en el admin («Datos curiosos»): aprobar, corregir la
  pregunta y cada opción, descartar o deshacer, uno por uno o varios a la vez
  (`POST /api/admin/trivia/facts/bulk`). Editar o descartar borra la pregunta que
  salió de ese dato.
- **Respuestas que vienen mal** (`taki-core/src/ai_json.rs`): `repair` cierra
  comillas y llaves de una respuesta cortada y quita comas sobrantes y bloques
  ```` ```json ````; `items` encuentra los elementos de una tanda aunque vengan en
  una lista, dentro de `items` o partidos en pedazos (`"n", ":3", "datos", ":", […]`),
  como los devolvía `gpt-oss-20b`. Cada dato se lee por separado: uno vacío ya no
  tumba la respuesta. El esquema v15 vuelve a buscar las canciones que habían
  fallado con «La respuesta no era JSON».
- **Reglas puras** (`taki-core/src/ai.rs`): costos (`text_cost`, `audio_cost`),
  tope (`can_spend`), tabla de precios de Groq (`parse_price_table`), prompts y
  lectores de respuestas, búsqueda de la cita.
- **Groq y registro** (`taki-media/src/ai.rs`, esquema v11): tablas
  `ai_requests` (cada consulta con tokens, costo, duración y por qué falló),
  `ai_models`, `trivia_facts` y `trivia_ai`. Ajustes en `ai.settings`: modelo
  por tarea, dónde se saca la letra (`local` por defecto, con whisper.cpp; o
  `groq`), tope al mes (US$ 2; en 0 la IA se apaga) y los interruptores.
  «Actualizar modelos» lee `/openai/v1/models` y los precios de
  `console.groq.com/docs/models.md`.
- **Generadores** (`taki-media/src/trivia_ai.rs`) y **segundo plano**
  (`taki-server/src/ai.rs`): cada `TAKI_AI_TICK_S` (120 s) arma lo que falta,
  solo si nadie está cantando y queda saldo. Una canción que falló descansa una
  hora antes de reintentarse.
- **Admin**: «Trivia e IA» (`AiPanel.tsx`), «Datos curiosos»
  (`FactsReview.tsx`), el detalle de una consulta (`AiRequestDetail.tsx`) y el
  selector de modelo (`ModelPicker.tsx`). Rutas en `/api/admin/ai/*` y
  `/api/admin/trivia/facts`.

### La cola y los límites de Groq

Todo lo que se le pide a Groq pasa por una sola cola (`taki-server/src/ai_queue.rs`),
de una consulta a la vez. Lo que pide el administrador («Generar con IA» en
«Canciones», en «Trivia de esta canción» o en la del artista) va primero; lo de
segundo plano (canciones sin datos, artistas sin buscar, emojis y letra contada que
faltan) va después, intercalado.

- Groq dice en cada respuesta lo que queda: `x-ratelimit-*-tokens` es **por minuto**
  y `x-ratelimit-*-requests` **por día**. Se guarda en `Ai.rate` (`taki-media/src/ai.rs`).
- Antes de cada consulta se estima lo que gasta (`tokens_needed`). Si no alcanza, espera
  a que se renueve (hasta 65 s) o deja la cola en pausa hasta esa hora.
- Si igual llega un 429, **toda la cola** espera lo que diga `retry-after`. Si se acabó
  lo del día (`is_daily` en `taki-core/src/ai.rs`), sigue mañana. El trabajo no se pierde:
  un error con `retry` deja el ítem en la cola.
- Nunca corre mientras alguien canta, ni pasa del tope de gasto.
- **Tandas**: emojis y letra contada van **juntos** en una consulta, hasta `BATCH` (20)
  canciones (`trivia_batch_prompt`: cada canción pide solo lo que le falta). Los datos
  curiosos van de a `FACTS_BATCH` (3) (`facts_batch_prompt`). Primero entra lo pedido por
  el administrador y la tanda se completa con lo de segundo plano. Cada respuesta se valida
  por separado. Groq cuenta consultas por día (100 en el plan gratis con `gpt-oss-20b`).
- **Lo curioso, sin IA** (`taki_core::extract::pick_sentences`): el artículo se parte en
  oraciones, cada una gana puntos por años, cifras y palabras como «primer», «récord»,
  «inspiró» o «premio», o por nombrar la canción o al artista, y se saltan las listas,
  créditos y referencias. A la IA van solo las mejores, tal cual (≈1.800 caracteres por
  canción, 2.600 por artista), así que la cita se sigue comprobando contra el texto.
- **Goteo y reserva** (`background_pace`): con más de la mitad de las consultas del día, lo
  automático va sin freno; con menos, una cada `86400 / límite` s (lo que Groq tarda en
  renovar una), y el último 20 % queda para lo que pida el administrador.
- **Parecidas**: en la tanda de emojis, el modelo recibe hasta 60 títulos de la
  biblioteca y elige para cada canción 3 que podrían confundirse con esos emojis. Se
  guardan en `trivia_ai.extra` (uno por línea) y la plantilla las usa como opciones
  falsas. Si alguna ya no está en la biblioteca, se completa con las de siempre.
- Si Wikipedia falla, la cola también espera (1 min si fue un 429, 2 min si fue la red).
  «Intentar ahora» quita la espera; cambiar de modelo también, porque Groq pone el límite
  a cada modelo. Lo que pide el administrador se guarda en `settings.ai.queue` y no se
  pierde al reiniciar.
- `GET /api/admin/ai/queue` devuelve el estado (`run`, `wait`, `day`, `sing`, `paused`,
  `off` o `empty`), lo que espera y lo que queda en Groq. `POST` sirve para encolar,
  `/drop` para quitar algo y `/pause` para pausar.

### Por canción y por artista

- En «Canciones», la columna «Trivia» muestra lo que tiene cada canción. Viene de
  `trivia_per_song`: preguntas, datos (y cuántos por revisar), emojis y letra contada.
  El filtro `?trivia=none|nofacts|review` deja solo las que no tienen nada, las que no
  tienen datos o las que tienen datos por revisar. Las casillas sirven para mandar varias
  canciones a la cola.
- «Preguntas» abre «Trivia de esta canción» (`GET /api/admin/trivia/song/{id}`). Muestra
  el banco filtrado (`?song=`), los datos curiosos (`?song=`) y «Generar con IA», donde
  se puede rehacer lo que ya tiene (`redo`).
- Datos del artista: salen de su página en Wikipedia y se guardan con
  `song_id = "artist:<nombre plegado>"` (esquema v12, columna `artist`). Salen en la
  respuesta de cualquier canción suya que no tenga dato propio, y como pregunta en una
  sola de sus canciones. «Trivia del artista» (`GET /api/admin/trivia/artist?name=`)
  resume sus canciones y deja completarlas con la IA.

## Probar sin internet

```bash
TAKI_DEMO_SONGS=24 bash scripts/dev.sh --demo
```

Con la biblioteca demo vacía, `TAKI_DEMO_SONGS` la llena con canciones
inventadas (artistas, años y géneros variados). La prueba e2e
`apps/web/e2e/trivia.spec.ts` usa lo mismo.

Con `TAKI_FAKE_AI=1` responde una IA de mentira (sin red ni costo real), con
una Wikipedia inventada y una falla de «límite por minuto» cada 9 consultas,
para ver cómo se ven los errores. `TAKI_AI_TICK_S=20` acelera el segundo plano.
