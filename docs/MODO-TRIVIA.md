# Modo Trivia

Preguntas con las canciones de tu biblioteca: suena un pedacito, sale una
pregunta y cada uno responde en su celular. Las pantallas están diseñadas en el
canvas «Taki · Modo Trivia (flujo)»; este documento dice qué hace cada parte y
cómo se arma por dentro. Si algo de aquí no calza con el canvas, manda el canvas.

Fase 1 (esta): solo preguntas de plantilla, sin IA. La fase 2 suma preguntas y
datos curiosos con IA (Groq), la elección de modelo y el tope de gasto.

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

## Probar sin internet

```bash
TAKI_DEMO_SONGS=24 bash scripts/dev.sh --demo
```

Con la biblioteca demo vacía, `TAKI_DEMO_SONGS` la llena con canciones
inventadas (artistas, años y géneros variados). La prueba e2e
`apps/web/e2e/trivia.spec.ts` usa lo mismo.
