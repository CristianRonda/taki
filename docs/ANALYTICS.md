---
title: "Registro de uso (PostHog)"
---

Taki manda a PostHog (región EE. UU., `us.i.posthog.com`) **eventos de uso** y
**avisos y errores de los logs**. Solo después de aceptar los términos
(`docs/legal/`), y sin nombres de personas, títulos, letras, audio ni rutas.
Código: `crates/taki-server/src/telemetry.rs` y `terms.rs`.

## La clave

Es la _Project API key_ del proyecto (empieza con `phc_`). Se busca en este orden:

1. `POSTHOG_API_KEY` o `TAKI_POSTHOG_KEY` en el entorno.
2. La que se metió al compilar: el workflow de la versión la toma del secreto
   `POSTHOG_API_KEY` de GitHub.
3. En desarrollo (build `debug`), el `.env` de la raíz del repo: `POSTHOG_API_KEY=phc_…`.
   El `.env` está en `.gitignore`: **nunca se commitea**.

Va apagado cuando no hay clave, en las pruebas, con `TAKI_TELEMETRY=0` y en el modo
demo (para probarlo en el demo: `TAKI_TELEMETRY=1`). `TAKI_POSTHOG_HOST` cambia el servidor.

Prueba real contra el proyecto (manda un `taki_test` y un aviso de log):

```bash
POSTHOG_API_KEY="$(grep '^POSTHOG_API_KEY=' .env | cut -d= -f2-)" \
  cargo test -p taki-server --lib -- posthog_real --ignored
```

## Quién es quién

- Cada **compu** es una persona de PostHog: `distinct_id` es un código al azar que
  se crea la primera vez (`<datos>/install-id`). Sale en el Doctor, en «Términos de Taki»,
  para pedir que se borren sus datos.
- Las personas de la sala **no** se identifican: solo se cuentan (`players`).
- Todos los eventos llevan `app_version`, `os`, `arch`, `build` (`debug`/`release`) y
  `demo`. **Filtra `build = release`** en los tableros para no mezclar el desarrollo.

## Eventos

| Evento               | Cuándo                                                | Propiedades                                                                                                                                    |
| -------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `terms_accepted`     | Se aceptaron los términos                             | `version`                                                                                                                                      |
| `app_started`        | Abrió Taki (con términos aceptados)                   | `library_songs`                                                                                                                                |
| `night_opened`       | El anfitrión abrió la sala                            | `mode` (`free`, `battle`, `teams`, `trivia`), `categories`, `scoring`, `voting`, `players`                                                     |
| `night_started`      | Empezó a sonar la primera canción                     | `mode`, `players`                                                                                                                              |
| `player_joined`      | Alguien entró a la sala                               | `players` (cuántos hay)                                                                                                                        |
| `song_added`         | Se agregó una canción a la cola                       | `source` (`youtube`/`library`), `cached`, `duet`                                                                                               |
| `song_sung`          | Terminó (o se saltó) una canción que sonó             | `mode`, `battle`, `duet`, `singers`, `skipped`, `genre`, `duration_s`, `synced_lyrics`, `reactions`, `reactions_fire/clap/dale/boo`, `players` |
| `lyrics_found`       | La letra salió de LRCLIB                              | `via`, `synced`                                                                                                                                |
| `lyrics_transcribed` | Se sacó la letra del audio                            | `via` (`groq`/`whisper`), `ok`, `seconds`                                                                                                      |
| `voice_separated`    | Se separó la voz con IA                               | `ok`, `background`, `seconds`, `model`                                                                                                         |
| `trivia_started`     | Se armó una trivia                                    | `versus`, `questions`, `secs`, `filter`                                                                                                        |
| `trivia_finished`    | La trivia llegó al final                              | `questions`, `total`, `teams`, `versus`                                                                                                        |
| `awards_started`     | Empezaron Los Premios                                 | `players`, `songs`                                                                                                                             |
| `song_reported`      | Se informó una canción con problemas                  | `reason`, `skip`                                                                                                                               |
| `night_ended`        | El anfitrión terminó la noche                         | `songs`, `skipped`, `players`, `mode`                                                                                                          |
| `doctor_fix`         | Se usó un arreglo del Doctor                          | `fix`, `ok`, `all`                                                                                                                             |
| `survey sent`        | Alguien mandó feedback («Opinar o reportar un error») | Respuestas de la encuesta «Feedback de Taki», `feedback_kind` (`idea`/`bug`), `feedback_from` (pantalla)                                       |
| `room_heartbeat`     | Cada minuto mientras hay alguien conectado            | `players`, `phase`, `mode`, `open`, `songs_sung`                                                                                               |

Los avisos y errores van a **PostHog Logs** (`service.name = taki`), con
`taki.install_id` y `service.version`. Antes de salir se quitan los campos con
nombres, títulos, rutas o claves, y en el texto se tapan la carpeta del usuario,
las IP y los correos.

## Sitio web

La landing, el manual y la wiki (`apps/site`, `apps/manual`, `apps/wiki`) mandan al **mismo
proyecto**, pero solo si la persona toca «Aceptar» en el banner de cookies
(`packages/site-kit/src/ConsentBanner.astro`). Antes, o si rechaza, o con _Do Not Track_ o
_Global Privacy Control_, no se baja `posthog-js` ni se guarda ninguna cookie. La elección va en
`localStorage` (`taki-consent`, con la versión del sitio de `docs/legal/privacidad.md`); si esa
versión cambia, se pregunta otra vez. Se usa la librería «slim» sin scripts externos y sin
autocaptura, grabación, encuestas, mapas de calor, errores ni rendimiento
(`packages/site-kit/src/events.ts`). Todo pasa por `track()` (`analytics.ts`), que no hace nada
sin consentimiento y clave.

Todos los eventos llevan `surface = site`: **filtra por `surface`** para no mezclarlos con la
app (que no la lleva). Las visitas son anónimas (`person_profiles: identified_only`).

| Evento                  | Cuándo                                                  | Propiedades                                                                                      |
| ----------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `$pageview`             | Se abrió una página (tras aceptar, o ya aceptado)       | Las de PostHog (URL, referente, navegador, pantalla)                                             |
| `$pageleave`            | Se salió de la página                                   | Las de PostHog                                                                                   |
| `site_consent`          | Tocó «Aceptar» (si rechaza no se manda nada)            | `accepted` (`true`)                                                                              |
| `site_download_clicked` | Tocó un «Descargar»                                     | `os`, `arch` (`x64`/`arm64`/`unknown`), `version`, `from` (`hero`, `nav`, `downloads`, `footer`) |
| `site_github_clicked`   | Tocó un enlace al repositorio                           |                                                                                                  |
| `site_music_toggled`    | Prendió o apagó «Ponle música»                          | `on`                                                                                             |
| `site_story_step`       | Llegó a un paso de «Cómo funciona» (una vez por página) | `step` (1 a 3)                                                                                   |
| `site_copy_for_ai`      | Usó «Copiar para IA» en el manual o la wiki             | `page` (la ruta), `action` (`copy`/`markdown`/`chatgpt`/`claude`)                                |
| `site_support_clicked`  | Tocó «Invitar con PayPal» o «Guardar QR» de Deuna       | `via` (`paypal`/`deuna`)                                                                         |
| `site_support_opened`   | Tocó «Apoyar» de la barra de arriba (va a `/apoyar/`)   | `from` (`nav`)                                                                                   |

**La clave del sitio** entra en el build como `PUBLIC_POSTHOG_KEY`: en la CI sale del secreto
`POSTHOG_API_KEY`; en local, `bash scripts/build-site.sh` la toma de `POSTHOG_API_KEY` del
entorno y, solo con `SITE_ANALYTICS=1`, del `.env`. Sin clave el banner sale igual, pero
«Aceptar» no carga PostHog: es lo normal en local y en las pruebas. La e2e
(`apps/site/e2e/consent.spec.ts`) usa una clave falsa en `window.__TAKI_POSTHOG_KEY__` e
intercepta todo pedido a `*.posthog.com`.

## Tablero sugerido

Crea un tablero «Taki» con estos _insights_ (todos con el filtro `build = release`):

- **Compus activas** (Trends): `app_started`, _Unique users_, por día, semana y mes.
- **Personas cantando ahora** (SQL): la suma del último latido de cada compu en los
  últimos 2 minutos.

  ```sql
  SELECT sum(players) AS personas, count() AS salas
  FROM (
    SELECT distinct_id, argMax(toInt(properties.players), timestamp) AS players
    FROM events
    WHERE event = 'room_heartbeat' AND timestamp > now() - INTERVAL 2 MINUTE
    GROUP BY distinct_id
  )
  ```

- **Máximo de personas a la vez por día** (SQL):

  ```sql
  SELECT day, max(personas) AS pico
  FROM (
    SELECT toDate(timestamp) AS day, toStartOfMinute(timestamp) AS minute,
           sum(toInt(properties.players)) AS personas
    FROM events
    WHERE event = 'room_heartbeat' AND timestamp > now() - INTERVAL 30 DAY
    GROUP BY day, minute
  )
  GROUP BY day ORDER BY day
  ```

- **Canciones cantadas** (Trends): `song_sung` con `skipped = false`, _Total count_.
- **Letras transcritas** (Trends): `lyrics_transcribed`, desglosado por `via` y `ok`.
- **Modos más usados** (Trends, gráfico de torta): `night_opened` desglosado por `mode`;
  y `song_sung` desglosado por `mode`.
- **Géneros** (Trends): `song_sung` desglosado por `genre`.
- **Arreglos del Doctor que fallan** (Trends): `doctor_fix` con `ok = false`, por `fix`.

En los ajustes del proyecto de PostHog activa **«Discard client IP data»**: la
política de privacidad dice que no se guarda la IP.

## Feedback

El botón «Opinar o reportar un error» (`apps/web/src/ui/Feedback.tsx`) está al final de
la noche (tribuna), al final de la trivia y de equipos (TV y celular), siempre en el
admin y en el Doctor. Manda `POST /api/feedback`, que lo envía al instante como
respuesta a la encuesta **«Feedback de Taki»** (tipo API) de PostHog: _Surveys →
Feedback de Taki → Responses_. El id de la encuesta y de sus tres preguntas está en
`telemetry.rs`; si se rehace la encuesta, hay que cambiarlos (o usar
`TAKI_FEEDBACK_SURVEY`). Para que te avise de cada respuesta: pestaña _Notifications_
de la encuesta.
