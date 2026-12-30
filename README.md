<a id="readme-top"></a>

<div align="center">

<img src="docs/assets/logo.png" alt="Logo de Taki" width="112" height="112">

# Taki

**Karaoke para la casa.** La compu se conecta a la TV, cada quien entra desde su celular con un QR,
pega un link de YouTube y canta con la letra a tiempo y su voz puntuada en vivo.

_Taki_ es «canción» en kichwa.

[![Versión](https://img.shields.io/badge/versión-0.2.8-FF4FA3?style=flat-square)](CHANGELOG.md)
[![Licencia](https://img.shields.io/badge/licencia-AGPL--3.0-B892FF?style=flat-square)](LICENSING.md)
[![CI](https://img.shields.io/github/actions/workflow/status/CristianRonda/taki/ci.yml?branch=main&style=flat-square&label=CI)](.github/workflows/ci.yml)
![Plataformas](https://img.shields.io/badge/compu-macOS%20·%20Windows%20·%20Linux-3FD8FF?style=flat-square)
![Celulares](https://img.shields.io/badge/celulares-iPhone%20·%20Android-B892FF?style=flat-square)

[![Rust](https://img.shields.io/badge/Rust-1.80+-000000?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![axum](https://img.shields.io/badge/axum-0.8-DEA584?style=flat-square)](https://github.com/tokio-rs/axum)
[![Tokio](https://img.shields.io/badge/Tokio-1-463A8E?style=flat-square)](https://tokio.rs)
[![SQLite](https://img.shields.io/badge/SQLite-rusqlite_0.44-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org)
<br>
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-1.3-FBF0DF?style=flat-square&logo=bun&logoColor=black)](https://bun.sh)
[![Astro](https://img.shields.io/badge/Astro_Starlight-5.18-BC52EE?style=flat-square&logo=astro&logoColor=white)](https://starlight.astro.build)
[![Playwright](https://img.shields.io/badge/Playwright-1.63-2EAD33?style=flat-square&logo=playwright&logoColor=white)](https://playwright.dev)

[**taki.de-ley.com**](https://taki.de-ley.com) · [**Bajar Taki**](https://github.com/CristianRonda/taki/releases/latest) · [Instalar Taki](docs/INSTALACION.md) · [Manual de usuario](docs/MANUAL.md) · [Cómo funciona por dentro](docs/README.md) · [Arquitectura](docs/ARCHITECTURE.md) · [Hoja de ruta](docs/ROADMAP.md)

</div>

<details>
<summary><b>Índice</b></summary>

1. [Qué hace](#qué-hace)
2. [Capturas](#capturas)
3. [Tecnologías](#tecnologías)
4. [Requisitos](#requisitos)
   - [La compu](#la-compu)
   - [Para desarrollar](#para-desarrollar)
   - [Celulares: iPhone y Android](#celulares-iphone-y-android)
5. [Empezar](#empezar)
6. [Empaquetar la app](#empaquetar-la-app)
7. [Comandos](#comandos)
8. [Pruebas y calidad](#pruebas-y-calidad)
9. [Mapa del repo](#mapa-del-repo)
10. [Documentación](#documentación)
11. [Versiones](#versiones)
12. [Si algo falla](#si-algo-falla)
13. [Licencia](#licencia)
14. [Apoya a Taki](#apoya-a-taki)

</details>

## Qué hace

- **Pegas un link y en uno o dos minutos está lista.** Taki baja el audio, identifica
  artista y canción, busca la letra con tiempos, le quita la voz con IA y comprueba que
  la letra calce con lo que se canta (si no, la arregla escuchando el audio).
- **La TV es el escenario.** Turnos, cola, letra sincronizada, reacciones, Los Premios y
  pantallas de espera.
- **El celular es el control y el micrófono.** Entrar con nombre y color, agregar
  canciones, cantar a dúo y ver tu nota en vivo. Tu voz no se graba ni sale de la casa:
  solo viaja el número de la nota.
- **Modos de juego.** Noche libre, **Modo Equipos** (todos cantan a la vez) y **Modo
  Trivia** (preguntas sobre las canciones y los artistas).
- **Biblioteca en la compu.** Canciones, letras (con editor y revisión), géneros,
  personas y avatares, y banco de preguntas con exportar e importar.
- **Doctor.** Revisa la compu (yt-dlp, ffmpeg, IA, red, puerto, disco) e instala lo que
  falte con un clic.
- **Debug.** Logs en vivo de la compu y de todos los celulares, con un botón que copia un
  reporte completo.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Capturas

<div align="center">
  <img src="docs/assets/tv-sala.webp" alt="La TV con el QR para entrar a la sala" width="48%">
  <img src="docs/assets/tv-cantando.webp" alt="La TV mientras alguien canta, con la letra a tiempo" width="48%">
  <br>
  <img src="docs/assets/cel-escenario.webp" alt="El celular durante la canción" width="24%">
</div>

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Tecnologías

| Capa          | Qué se usa                                                                                      | Para qué                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Servidor      | **Rust** (edición 2021, 1.80+), **axum 0.8**, **Tokio**, `tower-http`, `axum-server` con rustls | HTTP en el 7777, HTTPS en el 7443 (micrófono), WebSocket de la sala, audio con `Range`                           |
| Reglas        | `taki-core`                                                                                     | La sala, la cola, los turnos y el puntaje, sin red, disco ni reloj real: todo con tests                          |
| Datos         | **SQLite** (`rusqlite` 0.44, incluido)                                                          | Biblioteca, letras, personas, preguntas                                                                          |
| Protocolo     | `ts-rs` 10                                                                                      | Los tipos del WebSocket se generan desde Rust a TypeScript                                                       |
| Web           | **React 19**, **Vite 7**, **TypeScript 5**                                                      | La TV (`/tv`), los celulares (`/join`, `/phone`), el admin y `/debug`                                            |
| Diseño        | `packages/design-tokens`                                                                        | Colores y tipografía (Space Grotesk + Inter) desde `tokens.json`                                                 |
| Escritorio    | **Tauri 2**                                                                                     | La app de Mac, Windows y Linux que arranca el servidor, muestra la TV y queda en la bandeja al cerrar la ventana |
| Audio y letra | **yt-dlp**, **ffmpeg**, **LRCLIB**, iTunes, MusicBrainz                                         | Bajar, convertir, letra con tiempos, disco y portada                                                             |
| IA (opcional) | **audio-separator** (Mel-Band RoFormer), **whisper.cpp** o **Groq**, SpeechBrain (ECAPA)        | Quitar la voz, escribir la letra escuchando, separar varias voces                                                |
| Docs          | **Astro 5.18** + **Starlight 0.37**                                                             | Manual de usuario y wiki técnica, con buscador Pagefind                                                          |
| Pruebas       | `cargo test`, `bun test`, **Playwright 1.63**                                                   | Unidades, integración y la noche de punta a punta en el navegador                                                |
| Gestor JS     | **Bun 1.3** (workspaces)                                                                        | Dependencias y scripts                                                                                           |

El detalle de cada paquete y por qué se eligió está en
[Herramientas y paquetes](docs/internals/tools.md).

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Requisitos

### La compu

La compu hace de servidor: conéctala a la TV (HDMI o AirPlay) y al mismo WiFi que los
celulares.

|          | Mínimo                                       | Recomendado                              |
| -------- | -------------------------------------------- | ---------------------------------------- |
| Sistema  | macOS, Windows 10/11 (con WebView2) o Linux  | macOS con Apple Silicon                  |
| Disco    | 1 GB libre (cada canción ocupa ~5 MB)        | 5 GB, con ~2 GB para la IA de separación |
| Red      | El mismo WiFi que los celulares              | Cable o WiFi de 5 GHz                    |
| Internet | Solo para bajar canciones, letras y portadas | —                                        |

Herramientas que usa la app. El **Doctor** las revisa y las instala solo
(`taki doctor --fix-all` o el botón de la TV):

| Herramienta                         | ¿Obligatoria?           | Sin ella…                                                                                                                            |
| ----------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `yt-dlp`                            | Sí (salvo en modo demo) | No se pueden bajar canciones                                                                                                         |
| `ffmpeg`                            | Muy recomendada         | Las canciones suenan con la voz original                                                                                             |
| `audio-separator`                   | Recomendada             | La voz se quita con un filtro simple y suena robótica. Se instala con `uv` y su propio Python 3.11, sin tocar el del sistema (~2 GB) |
| `whisper.cpp` o una key de **Groq** | Opcional                | Las canciones que no están en LRCLIB salen sin letra. La key se guarda en el llavero del sistema                                     |

### Para desarrollar

| Herramienta            | Versión          | Cómo                                                                                                                                                                                                                |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust + Cargo           | 1.80 o más nueva | `rustup` (lo instala `bootstrap.sh`)                                                                                                                                                                                |
| Bun                    | 1.3 o más nueva  | `bun.sh` (lo instala `bootstrap.sh`)                                                                                                                                                                                |
| Chromium de Playwright | 1.63             | Lo instala `bootstrap.sh`; solo para las pruebas e2e                                                                                                                                                                |
| Homebrew (macOS)       | —                | Para instalar whisper.cpp                                                                                                                                                                                           |
| Docker                 | Opcional         | Para el modo demo en contenedor                                                                                                                                                                                     |
| Para empaquetar        | —                | macOS: Xcode Command Line Tools (`xcode-select --install`). Windows: Visual Studio Build Tools con C++ y WebView2. Linux: los [requisitos de Tauri](https://v2.tauri.app/start/prerequisites/) (`webkit2gtk`, etc.) |

### Celulares: iPhone y Android

Los celulares **no instalan ninguna app**: Taki es una página web que se abre al escanear
el QR de la TV. No hay app de App Store ni de Play Store.

|           | iPhone y iPad (iOS)                                                                                                                                                                | Android                                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Navegador | Safari actualizado (o cualquiera, que en iOS usa el mismo motor)                                                                                                                   | Chrome actualizado                                                                                                           |
| Red       | El mismo WiFi que la compu                                                                                                                                                         | El mismo WiFi que la compu                                                                                                   |
| Entrar    | Cámara → QR de la TV                                                                                                                                                               | Cámara o Google Lens → QR de la TV                                                                                           |
| Micrófono | Se usa por **HTTPS** (puerto 7443) con un certificado de la casa. La primera vez Safari dice «Esta conexión no es privada»: toca **Mostrar detalles** → **visitar este sitio web** | Igual: Chrome dice «La conexión no es privada»: toca **Avanzado** → **Continuar**                                            |
| Permiso   | Permite el micrófono cuando lo pida                                                                                                                                                | Permite el micrófono cuando lo pida                                                                                          |
| Detalles  | Con cancelación de eco, para que no se cuele la música de la TV                                                                                                                    | Sin cancelación de eco (en Android pone a Chrome en «modo llamada» y baja la voz); el volumen se mide con un umbral más bajo |

Sin el micrófono igual se puede cantar; solo no hay puntaje de voz.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Empezar

### En tu Mac o Linux (recomendado)

```bash
git clone https://github.com/CristianRonda/taki.git
cd taki
bash scripts/bootstrap.sh       # Rust, Bun, dependencias, Playwright, yt-dlp y ffmpeg
bash scripts/dev.sh --demo      # canciones de prueba, sin internet
```

Abre <http://localhost:7777/tv> en la compu y escanea el QR con el celular. Para usar
YouTube de verdad:

```bash
bash scripts/dev.sh             # luego pega cualquier link de YouTube desde el celular
```

### Con Docker (modo demo)

```bash
TAKI_PUBLIC_HOST=<ip-de-tu-compu> docker compose -f docker/compose.yml up --build
```

### La app de escritorio en desarrollo

```bash
cd apps/desktop && bun run dev  # ventana de Taki con Tauri
```

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Empaquetar la app

El empaquetador es el **bundler de Tauri 2** (`tauri build`). Primero compila la web
(`apps/web/dist`), la mete como recurso de la app y genera el instalador del sistema en
el que corres el comando:

```bash
cd apps/desktop && bun run build
```

| Sistema | Lo que sale                                          | Dónde                                                               |
| ------- | ---------------------------------------------------- | ------------------------------------------------------------------- |
| macOS   | `Taki.app` y `Taki_0.2.8_*.dmg`                      | `apps/desktop/src-tauri/target/release/bundle/macos/` y `…/dmg/`    |
| Windows | Instalador NSIS `Taki_0.2.8_x64-setup.exe`           | `apps/desktop/src-tauri/target/release/bundle/nsis/`                |
| Linux   | `Taki_0.2.8_amd64.deb` y `Taki_0.2.8_amd64.AppImage` | `apps/desktop/src-tauri/target/release/bundle/deb/` y `…/appimage/` |

- Identificador `app.taki.karaoke`, categoría Música. Los íconos se rehacen con
  `bun run icons` desde `apps/desktop/app-icon.png`.
- No hay compilación cruzada: el `.dmg` se arma en una Mac, el `.exe` en Windows y el
  `.deb` y el `.AppImage` en Linux (necesita `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`,
  `librsvg2-dev` y `patchelf`).
- yt-dlp, ffmpeg y la IA no van dentro del instalador: el Doctor los baja la primera vez.
- **Release automático**: al subir un tag `vX.Y.Z`, [`release.yml`](.github/workflows/release.yml)
  compila la app para Mac (universal: Apple Silicon e Intel), Windows y Linux y la sube al
  Release de GitHub de ese tag. Las apps aún no están firmadas: la primera vez, en Mac
  ábrela con clic derecho → **Abrir**; en Windows, **Más información** → **Ejecutar de
  todas formas**.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Comandos

| Comando                                               | Qué hace                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `bash scripts/dev.sh [--demo]`                        | Servidor y Vite con recarga en vivo                           |
| `bun run build`                                       | Tokens de diseño y web de producción                          |
| `bun run tokens`                                      | Regenera el CSS y el TS desde `tokens.json`                   |
| `cargo run -p taki-server`                            | El servidor solo (binario `taki`)                             |
| `cargo run -p taki-server -- doctor [--fix-all]`      | Revisa la compu e instala lo que falte                        |
| `bun run manual` · `manual:build` · `manual:capturas` | Manual de usuario (puerto 4331, en `/manual/`) y sus capturas |
| `bun run wiki` · `wiki:build` · `wiki:diagramas`      | Wiki técnica (puerto 4332, en `/wiki/`) y sus diagramas       |
| `bun run wiki:una-pagina`                             | La wiki entera en un solo HTML para verla fuera de la compu   |

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Pruebas y calidad

```bash
bash scripts/check.sh           # formato, clippy, tests Rust y JS, build web, Doctor y e2e
bash scripts/check.sh --quick   # lo mismo sin la prueba en navegador
cargo test --workspace          # tests Rust (también regenera los tipos TS del protocolo)
bun test packages apps/web/src  # tests JS
cd apps/web && ./node_modules/.bin/playwright test --trace off   # e2e en modo demo
```

La integración continua ([`ci.yml`](.github/workflows/ci.yml)) corre lo mismo en cada push a
`main`.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Mapa del repo

| Carpeta                               | Qué hay                                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `crates/taki-core`                    | Reglas del juego: sala, jugadores, cola, turnos, permisos, reacciones, puntaje, Equipos y Trivia. Sin red ni disco.                              |
| `crates/taki-media`                   | yt-dlp, catálogo, letras (LRCLIB, Whisper), separación de voz, melodía, voces, biblioteca SQLite, modo demo.                                     |
| `crates/taki-doctor`                  | Revisiones de la compu y arreglos con un clic.                                                                                                   |
| `crates/taki-logging`                 | Logs (consola, archivo, memoria), info del sistema y reporte de debug.                                                                           |
| `crates/taki-server`                  | Servidor (axum): WebSocket, API, audio, web. Binario `taki`.                                                                                     |
| `apps/web`                            | Web en React: `/tv`, `/join` y `/phone`, `/admin`, `/debug`. Prueba e2e con Playwright.                                                          |
| `apps/desktop`                        | App de escritorio (Tauri 2) que arranca el servidor y muestra la TV.                                                                             |
| `apps/site`                           | La landing pública (historia en 3D con los clips reales, música propia con `scripts/music.py --final`) y el sitio unido con el manual y la wiki. |
| `apps/manual`                         | Manual de usuario (Astro Starlight) con capturas generadas por Playwright.                                                                       |
| `apps/wiki`                           | Wiki técnica (Astro Starlight): publica los `.md` de `docs/` con sus diagramas.                                                                  |
| `packages/site-kit`                   | Piezas compartidas del sitio: ruta base y revisión de enlaces.                                                                                   |
| `packages/protocol`                   | Tipos del WebSocket generados desde Rust y cliente con reconexión.                                                                               |
| `packages/design-tokens`              | Colores y tipografía del design system (`tokens.json` → CSS y TS).                                                                               |
| `scripts/install`                     | Instaladores de yt-dlp, ffmpeg, whisper.cpp y la separación de voz (`.sh` y `.ps1`) que usa el Doctor.                                           |
| `scripts`                             | `bootstrap.sh`, `dev.sh`, `check.sh`.                                                                                                            |
| `docker`                              | Imagen y compose (modo demo).                                                                                                                    |
| `docs`                                | La wiki técnica: arquitectura, algoritmos (`docs/internals`), debugging, hoja de ruta, registro de uso y textos legales (`docs/legal`).          |
| `AGENTS.md` · `CLAUDE.md`             | Reglas para agentes de IA que trabajan en el repo.                                                                                               |
| `LICENSE` · `LICENSING.md` · `CLA.md` | Licencia AGPL-3.0, licencia comercial aparte y acuerdo para contribuir.                                                                          |

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Documentación

- [**Cómo funciona, fácil**](docs/how-it-works.md): todo el camino de una canción con
  dibujos, sin código.
- [**Taki por dentro**](docs/README.md): la wiki técnica (pipeline, letra y su sincronía,
  voz y puntaje, tiempo real, herramientas). Como sitio: `bun run wiki` →
  <http://localhost:4332/wiki/>.
- [**Arquitectura**](docs/ARCHITECTURE.md): piezas, principios, variables de entorno y
  carpeta de datos.
- [**Instalar Taki**](docs/INSTALACION.md): bajar el instalador de Mac, Windows o Linux, el
  Doctor la primera vez, entrar desde los celulares y qué hacer si algo falla.
- [**Manual de usuario**](docs/MANUAL.md): para quien solo usa Taki.
- [**Logs y debugging**](docs/DEBUGGING.md) · [**Hoja de ruta**](docs/ROADMAP.md) ·
  [**Modo Equipos**](docs/MODO-EQUIPOS.md) · [**Modo Trivia**](docs/MODO-TRIVIA.md)
- [**Guía para agentes de IA**](AGENTS.md): qué es Taki, módulos y hacia dónde van las
  dependencias, estilo de código, pruebas, seguridad y git. `CLAUDE.md` la importa.
- [**Contribuir**](CONTRIBUTING.md) · [**Licencias**](LICENSING.md) ·
  [**Código de conducta**](CODE_OF_CONDUCT.md) · [**Seguridad**](SECURITY.md) ·
  [**Términos**](docs/legal/terminos.md) · [**Privacidad**](docs/legal/privacidad.md) ·
  [**Registro de uso**](docs/ANALYTICS.md)
- [**El sitio de Taki**](apps/site): la landing con el manual y la wiki. `bash scripts/build-site.sh` lo arma en `dist-site/`.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Versiones

Taki sigue [versionado semántico](https://semver.org/lang/es/). La versión vive en
`Cargo.toml` (`[workspace.package]`) y en cada `package.json`; cada versión tiene un tag
`vX.Y.Z`. Los cambios de cada una están en [CHANGELOG.md](CHANGELOG.md).

Versión actual: **0.2.8**.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Si algo falla

Abre **/debug** (en la TV aprieta `D`) → **Copiar reporte** y pégalo en el chat o en un
issue. Detalle en [docs/DEBUGGING.md](docs/DEBUGGING.md).

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Licencia

Taki es **código abierto** con la licencia [AGPL-3.0](LICENSE): puedes usarlo, cambiarlo y
compartirlo, siempre que tu versión también publique su código con la AGPL. Para usarlo en
un producto cerrado hay una **licencia comercial**: detalle en [LICENSING.md](LICENSING.md).
Para contribuir, mira [CONTRIBUTING.md](CONTRIBUTING.md). Las herramientas de terceros que
usa Taki mantienen sus propias licencias.

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>

## Apoya a Taki

Taki es gratis y lo hago en mis ratos libres. Si te alegró una noche, invítame un café:

- **Desde cualquier país:** con [PayPal](https://www.paypal.com/ncp/payment/WVJ367YGSZPW8).
- **Desde Ecuador:** con Deuna, escaneando el QR de [taki.de-ley.com/apoyar](https://taki.de-ley.com/apoyar/).

También ayuda contarle a alguien, reportar un error o [proponer un cambio](CONTRIBUTING.md).

<p align="right">(<a href="#readme-top">volver arriba</a>)</p>
