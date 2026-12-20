# Taki 🎤

Karaoke para la casa. La compu se conecta a la TV, cada quien entra desde su
celular escaneando un QR, pega links de YouTube y canta con la letra en
pantalla. *Taki* es «canción» en kichwa.

- **TV** (la compu): Doctor, sala con QR, turnos y letra sincronizada.
- **Celulares**: entrar con nombre y color, agregar canciones, cantar a dúo,
  reaccionar (Fuego, Aplausos, ¡Dale!, Buh) y, si eres anfitrión, manejar la noche.
- **Debug**: logs en vivo de la compu y de todos los celulares, y un botón que
  copia un reporte completo para mandárselo al desarrollador.

## Probarlo rápido

### Opción 1: en tu Mac (recomendado)

```bash
bash scripts/bootstrap.sh       # instala Rust, Bun, dependencias, yt-dlp y ffmpeg
bash scripts/dev.sh --demo      # canciones de prueba, sin internet
```

Abre <http://localhost:7777/tv> en la compu y escanea el QR con el celular
(tiene que estar en el mismo WiFi). Para usar YouTube de verdad:

```bash
bash scripts/dev.sh             # luego pega cualquier link de YouTube desde el celular
```

### Opción 2: Docker (modo demo)

```bash
TAKI_PUBLIC_HOST=<ip-de-tu-compu> docker compose -f docker/compose.yml up --build
```

### Opción 3: la app de escritorio

```bash
cd apps/desktop && bun run dev        # ventana de Taki (Tauri)
cd apps/desktop && bun run build      # instalador .dmg (Mac) o .exe (Windows)
```

## ¿Todo está bien?

```bash
bash scripts/check.sh          # formato, lint, tests, build, Doctor y prueba en navegador
bash scripts/check.sh --quick  # lo mismo sin la prueba en navegador
cargo run -p taki-server -- doctor            # revisa la compu
cargo run -p taki-server -- doctor --fix-all  # instala lo que falte
```

## Si algo falla

Abre **/debug** (en la TV aprieta `D`) → **Copiar reporte** y pégalo en el chat.
Detalle en [docs/DEBUGGING.md](docs/DEBUGGING.md).

## Mapa del repo

| Carpeta | Qué hay |
| --- | --- |
| `crates/taki-core` | Reglas del juego: sala, jugadores, cola, turnos, permisos, reacciones. Sin red ni disco. |
| `crates/taki-media` | yt-dlp, letras (LRCLIB), pista sin voz (ffmpeg), biblioteca SQLite, modo demo. |
| `crates/taki-doctor` | Revisiones de la compu y arreglos con un clic. |
| `crates/taki-logging` | Logs (consola, archivo, memoria), info del sistema y reporte de debug. |
| `crates/taki-server` | Servidor (axum): WebSocket, API, audio, web. Binario `taki`. |
| `apps/web` | Web en React: `/tv`, `/join` y `/phone`, `/debug`. Prueba e2e con Playwright. |
| `apps/desktop` | App de escritorio (Tauri 2) que arranca el servidor y muestra la TV. |
| `packages/protocol` | Tipos del WebSocket generados desde Rust y cliente con reconexión. |
| `packages/design-tokens` | Colores y tipografía del design system (`tokens.json` → CSS y TS). |
| `scripts/install` | Instaladores de yt-dlp y ffmpeg (`.sh` y `.ps1`) que usa el Doctor. |
| `scripts` | `bootstrap.sh`, `dev.sh`, `check.sh`. |
| `docker` | Imagen y compose (modo demo). |
| `docs` | Arquitectura, debugging y hoja de ruta. |

Más detalle técnico en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Lo que
viene después: [docs/ROADMAP.md](docs/ROADMAP.md).
