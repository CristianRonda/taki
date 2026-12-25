---
title: "Taki por dentro"
---

<span class="cover-badge">Rust + axum</span>
<span class="cover-badge">React + Vite</span>
<span class="cover-badge">Tauri</span>
<span class="cover-badge">v0.2</span>

Taki es un karaoke para la casa: la compu conectada a la TV hace de servidor y los
celulares de los invitados entran por un QR. Esta wiki cuenta **cómo funciona por
dentro**: qué pasa desde que alguien pega un link hasta que la letra sale a tiempo
en la TV, con qué herramientas, con qué números y por qué.

Las páginas viven en `docs/` y se leen igual en el editor y aquí
(`bun run wiki`, en <http://localhost:4332>). Para quien solo usa Taki está el
[manual](MANUAL.md).

![Las piezas de Taki y cómo se conectan](diagramas/arquitectura.svg)

## Por dónde empezar

| Para entender…                                       | Lee                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------ |
| Todo, sin código y con dibujos                       | [Cómo funciona, fácil](how-it-works.md)                      |
| Las piezas, los principios y la carpeta de datos     | [Arquitectura](ARCHITECTURE.md)                              |
| Qué programa, servicio o paquete hace cada cosa      | [Herramientas y paquetes](internals/tools.md)                |
| El camino de una canción, paso a paso                | [De un link a una canción lista](internals/song-pipeline.md) |
| Cómo se adivina artista, título, disco, año y género | [Identificar la canción](internals/identification.md)        |
| La separación de voz, el filtro rápido y la melodía  | [El audio](internals/audio.md)                               |
| De dónde sale la letra y cuándo se cambia            | [La letra](internals/lyrics.md)                              |
| Cómo se pone la letra a tiempo                       | [Sincronizar la letra](internals/lyrics-sync.md)             |
| Quién canta cada línea en un dúo                     | [Varias voces](internals/voices.md)                          |
| Cómo se mide la voz y se calcula el puntaje          | [Voz y puntaje](internals/voice-score.md)                    |
| La sala, el WebSocket y la seguridad                 | [Tiempo real](internals/realtime.md)                         |
| Qué mirar cuando algo falla                          | [Logs y debugging](DEBUGGING.md)                             |

## Las reglas de la casa

- **Las reglas del juego van en `taki-core`**: sin red, disco ni reloj. Todo recibe
  `now` y tiene tests. Lo que toca el mundo (procesos, HTTP, SQLite) está en
  `taki-media` y `taki-server`.
- **Nada es obligatorio.** Si falla el catálogo, la canción queda sin portada; si
  falta la separación, suena con el filtro rápido; si no hay letra, se canta igual.
  Cada falla queda en el log con su detalle.
- **Los números están medidos.** Casi cada umbral de esta wiki (el 0,5 de
  `MELODY_GOOD`, los 300 ms de `DTW_LEAD_MS`, el 35 % de `MIN_MATCH`…) salió de comparar
  contra canciones reales o letras hechas a mano. El comentario junto a la
  constante en el código dice contra qué.
- Código en inglés; comentarios, logs y textos en español con tuteo.

## Licencia

Taki es privado: todos los derechos reservados, y está prohibido usar esta wiki o el
código para entrenar IA ([LICENSE.md](../LICENSE.md), [NO-AI-TRAINING.md](../NO-AI-TRAINING.md)).
Los agentes de IA que trabajan en el repo siguen [AGENTS.md](../AGENTS.md).

## Comandos de la wiki

| Comando                  | Qué hace                                                                   |
| ------------------------ | -------------------------------------------------------------------------- |
| `bun run wiki`           | La wiki en modo desarrollo (puerto 4332).                                  |
| `bun run wiki:build`     | La compila en `apps/wiki/dist` con su buscador (Pagefind).                 |
| `bun run wiki:diagramas` | Vuelve a dibujar `docs/diagramas/*.svg` desde `apps/wiki/diagramas/*.mjs`. |

Los diagramas se dibujan a mano con `apps/wiki/diagramas/lib.mjs` (cajas, rombos,
secuencias), sin Mermaid: cada `.mjs` fija sus coordenadas. Si cambias uno, corre
`bun run wiki:diagramas` y commitea el `.svg`.
