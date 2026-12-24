---
title: "Modo Equipos"
---

Equipos que compiten cantando la misma canción, ronda por ronda. Las
pantallas están diseñadas en el canvas «Taki · Modo Equipos (flujo)»
(claude.ai/artifact/EdV8d8iKDW652YsGFWum2h); este documento dice qué hace
cada parte y cómo se arma por dentro. Las pantallas se copian tal cual: si
algo de aquí no calza con el canvas, manda el canvas.

## Reglas

**Equipos**
- De 2 a 4 equipos, de 2 a 4 personas cada uno. Pueden quedar disparejos.
- Colores fijos por puesto: Rojo `--coral`, Azul `--brand-2`,
  Verde `--lime`, Dorado `--gold` (los nombres se pueden cambiar).
- Cómo se arman (lo elige el anfitrión): «Cada quien elige» desde su celular o
  «Mezclar solos» (al azar y parejo; «Mezclar otra vez»). En los dos casos el
  anfitrión puede mover a cualquiera de equipo.
- Quien no está en ningún equipo es **tribuna**: no canta, pero vota.
- Quien llega tarde entra al equipo más chico. Si un equipo queda con menos de
  2 personas conectadas, la TV lo avisa y el anfitrión decide (mover a alguien
  o seguir así).

**Canciones**
- Cada equipo propone desde la biblioteca o pegando un link (el mismo flujo de
  «Agregar»): hasta **2 por persona**, máximo 8 por equipo (32 en total).
- Un equipo puede no proponer nada: canta igual en todas las rondas.
- Si dos equipos proponen la misma canción queda una sola, con los dos colores,
  y cuenta para los dos.

**Rondas y sorteo**
- De 1 a 8 rondas. Sugerido: las necesarias para que todos canten al menos una
  vez (el tamaño del equipo más grande), como mínimo una por equipo que propuso.
- Sorteo parejo: los equipos que propusieron se turnan (en orden al azar) y
  dentro de cada equipo sale una al azar entre las que le quedan. Una canción
  con dos equipos cuenta como de cualquiera de los dos.
- El anfitrión puede reordenar las rondas antes de empezar.
- En cada ronda canta **una persona de cada equipo**, la misma canción. Los
  integrantes se turnan solos (ronda 1: el primero de cada equipo, ronda 2: el
  segundo…; los equipos más chicos repiten desde el principio).

**Cómo se canta** (lo elige el anfitrión, por partida)
- **Todos a la vez**: cada quien canta la canción completa con su celular.
- **Relevo por frases**: la canción suena una vez y las líneas de la letra se
  reparten entre los equipos, parejo por tiempo cantado. Solo se ofrece si la
  canción tiene letra con tiempos; si la que sale no la tiene, esa ronda se
  canta «todos a la vez» y la TV lo dice.
- Largo: «Completa» o «Un pedazo (1:30)» que empieza en el coro. Por defecto,
  completa con 2 equipos y pedazo con 3 o 4.

**Puntaje de cada ronda**
- 70 % voz + 30 % público, de 0 a 100 por equipo.
  - Voz: el puntaje del micrófono (0–10.000) de quien cantó, dividido para 100.
    En el relevo, la afinación de sus frases (sin castigar las que no le tocaron).
  - Público: «¿Quién lo hizo mejor?», voto secreto por una persona. Se
    vota por cualquiera que cantó, también de tu equipo, pero no por ti; se puede
    «Omitir» (cuenta para cerrar antes, no para los puntos). Cada equipo recibe
    `votos / votos totales × 100`. Sin votos: cuenta solo la voz (al 100 %).
- El total de la noche es la suma de las rondas.
- Empate al final: ronda de desempate entre los empatados con una canción que
  no salió en el sorteo (o la primera de la noche si no queda ninguna); cuenta
  solo la voz.

## El micrófono cuando cantan varios a la vez

Probado con una simulación (voz separada y pista de «Lo Dudo», el mismo YIN de
la app, eco de cuarto): sin filtros, cuando callas el celular «oye» al vecino
del 5 al 32 % del tiempo; con los filtros, del 0 al 5 %. Mientras cantas, el
vecino casi nunca se cuela. Si el celular está en el pecho y no en la boca,
ningún filtro lo salva: por eso se pide y se avisa.

1. **Calibración** (en el celular, antes de la primera ronda): 2 s cantando
   «aaa» y 2 s callado con la TV sonando. Se guarda tu nivel de voz y el del
   cuarto. Si tu voz no llega al menos 12 dB por encima del cuarto: «Acerca el
   celular a tu boca, como un micrófono».
2. **Volumen en cada nota**: `PitchFrame` lleva `level` (RMS del micrófono).
   El celular no analiza lo que queda 10 dB por debajo de tu voz calibrada ni
   6 dB por encima del cuarto.
3. **Comparar celulares** (servidor, `taki_core::score::attribute`): en el
   mismo instante de la canción, si dos celulares oyeron la misma nota (±100
   cents) y uno la oyó 8 dB más fuerte **relativo a su propia calibración**, la
   nota es de ese; en el otro cuenta como silencio. Comparar el volumen crudo
   no sirve: un celular más sensible ganaría siempre.

## Flujo y pantallas

| Etapa (`TeamsStage`) | TV (canvas) | Celular (canvas) |
| --- | --- | --- |
| `forming` | 1 · Arma los equipos | 2 · Elige tu equipo |
| `proposing` | 3 · Las canciones de cada equipo | 4 · Propón canciones |
| `draw` | 5 · Sorteo animado (con sonido) | lo que ve la TV, en chico |
| `rounds` | 6 · Las rondas de la noche | quién canta en cada ronda |
| ronda: `Phase::UpNext` → `Playing` | 7 · Empieza la canción y podio en vivo | micrófono (el de siempre) |
| ronda: `Phase::Results` | 7, al terminar: «ahora vota el público» | 8 · ¿Quién lo hizo mejor? |
| `scoreboard` | 9 · Marcador entre rondas | marcador |
| `final` | 10 · ¿Quién ganó? (tarjetas y carátulas) | resultado de tu equipo |

Calibración: una pantalla de celular nueva con el estilo de 8 · ¿Quién lo hizo
mejor? (vidrio, un solo botón).

## Por dentro

**`taki-core::teams`** (sin red, disco ni reloj; con tests):
- `TeamsSettings { teams, assign, rounds, length, sing }` dentro de
  `NightSettings` (`teams: Option<TeamsSettings>`).
- `TeamGame`: equipos (`Team { name, color, members }`), propuestas,
  rondas (`Round { item_id, team_of_song, singers }`), puntajes por ronda
  (`RoundScore { team, voice, public, points }`), etapa.
- Funciones puras: `suggested_rounds`, `shuffle_teams`, `draw` (con semilla),
  `singers_for_round`, `relay_parts` (reparto parejo de líneas), `round_points`,
  `standings`, `winners`, `late_joiner_team`.
- `Room` guarda `teams: Option<TeamGame>` y lo expone en `RoomView.teams`.
  Las canciones propuestas son ítems de la cola marcados con sus equipos
  (`QueueItem.teams`), así que se preparan con el mismo pipeline. En modo
  equipos `advance()` no arranca solo: arranca cada ronda.
- Una ronda es un ítem de la cola con `singers` = una persona por equipo y
  `relay = true` en el relevo. Al terminar, `Results` usa el voto de equipos
  (`TeamVote`) en vez de estrellas, y después pasa a `scoreboard`.

**Protocolo** (`ClientMsg`): `teamJoin`, `teamMove` (anfitrión),
`teamsShuffle`, `teamRename`, `teamsStartProposals`, `teamsDraw`,
`teamsReorder`, `teamsStartRound`, `teamVote`, `teamsNext`, `calibrate`.
`PitchFrame.level` es opcional para no romper celulares viejos.

**TV**: `tv/teams/` con un componente por pantalla, copiados del canvas
(medidas, textos y animaciones `seek(t)` iguales). El sonido del sorteo y del
final es Web Audio generado (sin archivos).

**Celular**: `phone/teams/`, mismas reglas.
