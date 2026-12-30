# Fase 2b: el hero y la historia 3D. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La landing muestra lo que se aprobó en el prototipo, ahora con los colores y las pantallas reales de Taki:
- el logo «taki» hecho de puntos, que al bajar se deshace en notas;
- notas que salen del cursor;
- el botón de descarga para el sistema de quien visita;
- la sección «Cómo funciona», con una TV y un celular en 3D (Three.js) que giran con el scroll en tres pasos y muestran clips reales de la app en modo demo.

**Architecture:**
- La lógica pura vive en `apps/site/src/lib/*.ts`, con tests de `bun test`: detección del sistema, cuándo activar el 3D, paso y pose de la historia según el scroll.
- El HTML de cada sección se ve completo sin JS: textos, pósteres y clips normales.
- Si el equipo aguanta, los módulos `hero-notes.ts` (canvas 2D) y `story3d.ts` (Three.js + Lenis) se cargan después del primer pintado con `import()`.
- Los clips se graban con un script propio, `apps/site/scripts/clips.mjs`, contra el servidor en modo demo y en vista clásica, sin el escenario 3D. Se pasan a WebM y MP4 de 720p y se commitean en `apps/site/public/clips/`.

**Tech Stack:** Astro 5.18.2, Three.js 0.170.0 (la misma versión de `apps/web`), Lenis 1.3.32 (MIT), Playwright 1.63.0, ffmpeg (libvpx-vp9, libx264) y avifenc.

Spec: `docs/superpowers/specs/2026-12-29-landing-open-source-design.md`, Fase 2, secciones «La landing, en orden» (1 y 2), «Clips» y «Rendimiento y accesibilidad». Prototipo aprobado: `.superpowers/brainstorm/15240-1798603070/content/prototipo-notas.html`.

## Global Constraints

- **Rama y merge.** Todo va en la rama `abrir-repo`. No hagas merge a `main` ni push.
- **Licencias de las dependencias.** Solo MIT, BSD, Apache-2.0 o ISC (AGENTS.md).
  - **No uses GSAP**: su licencia no es de código abierto.
  - El pin de la historia se hace con `position: sticky` y la cuenta propia de `story.ts`.
  - El scroll suave se hace con Lenis, que es MIT.
- **Nada de los personajes de Taki** (ni los 3D ni sus versiones 2D), porque van a cambiar.
  - Los clips se graban en vista **clásica**, no en el escenario 3D.
  - En las tomas del celular no se elige personaje, y la toma empieza después del selector.
  - Si un personaje igual aparece en algún cuadro, anótalo en el informe con el nombre del clip y el segundo.
- **Colores y tipografía** solo desde `packages/design-tokens`:
  - en CSS, `var(--…)`;
  - en TS, `color` de `@taki/design-tokens`.
  - Nunca un hex suelto.
- **Textos y código.** Los textos de la página van en español ecuatoriano con tuteo (nunca voseo). El código va en inglés. Los comentarios explican el porqué.
- **Commits.** Formato convencional, en español, **sin `Co-Authored-By`**. Usa `git add` con rutas explícitas y nunca agregues `marketing/`.
- **Respeta `prefers-reduced-motion`.** Con él, o con `saveData`, o con `deviceMemory ≤ 4` en un equipo de puntero grueso:
  - no hay 3D, partículas ni notas del cursor;
  - se ve el logo fijo y los tres pasos como pósteres con su clip normal.
- **Rendimiento.**
  - El canvas reserva su tamaño, para que no haya CLS.
  - El render se pausa fuera de pantalla y con la pestaña oculta.
  - El scroll solo escribe variables; el dibujo va en `requestAnimationFrame`.
  - JS del 3D, sin comprimir: ≤ 1,5 MB.
  - Cada clip: ≤ 600 KB (WebM y MP4 por separado).
- **Diseño.**
  - Las piezas copian el look de la TV de Taki (vidrio, brillo), porque la landing es la cara pública. El admin sigue con su estilo plano.
  - Todo cabe sin scroll de lado en un iPhone 14.
  - Contraste AA y foco visible.
  - Los botones que solo tienen ícono llevan `aria-label`.
- **Versiones fijas.** `three` 0.170.0, `@types/three` 0.170.0 y `lenis` 1.3.32.

---

### Task 1: Lógica pura de la landing

**Files:**
- Create: `apps/site/src/lib/os.ts`, `apps/site/src/lib/os.test.ts`
- Create: `apps/site/src/lib/enhance.ts`, `apps/site/src/lib/enhance.test.ts`
- Create: `apps/site/src/lib/story.ts`, `apps/site/src/lib/story.test.ts`

**Interfaces:**
- Produces:
  - `type Os = "mac" | "windows" | "linux"`
  - `detectOs(ua: string, platform?: string): Os | null`, `OS_LABEL: Record<Os, string>` (`{ mac: "Mac", windows: "Windows", linux: "Linux" }`)
  - `interface DeviceHints { reducedMotion: boolean; saveData: boolean; deviceMemory?: number; coarsePointer: boolean; webgl: boolean }`, `canEnhance(h: DeviceHints): boolean` y `canUseCursorNotes(h: DeviceHints): boolean`
  - `STEPS = 3`, `storyProgress(scrollY: number, top: number, height: number, viewport: number): number` (0..1, sujeto), `storyStep(progress: number): 0 | 1 | 2`, `interface Pose { tv: { x: number; y: number; z: number; ry: number; rx: number; opacity: number }; phone: { x: number; y: number; z: number; ry: number; rz: number; opacity: number } }`, `storyPose(progress: number): Pose`, `ease(t: number): number`

- [ ] **Step 1: Tests que fallan.**

`apps/site/src/lib/os.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { detectOs } from "./os";

describe("detectOs", () => {
  test("reconoce Mac, Windows y Linux por el user agent", () => {
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15")).toBe("mac");
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")).toBe("windows");
    expect(detectOs("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")).toBe("linux");
  });
  test("en un celular o tablet no ofrece instalador (Taki va en la compu)", () => {
    expect(detectOs("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBeNull();
    expect(detectOs("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile")).toBeNull();
    expect(detectOs("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)")).toBeNull();
  });
  test("un iPad que se hace pasar por Mac se detecta por la plataforma táctil", () => {
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "iPad")).toBeNull();
  });
  test("lo desconocido da null", () => {
    expect(detectOs("")).toBeNull();
    expect(detectOs("curl/8.0")).toBeNull();
  });
});
```

`apps/site/src/lib/enhance.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { canEnhance, canUseCursorNotes, type DeviceHints } from "./enhance";

const ok: DeviceHints = { reducedMotion: false, saveData: false, deviceMemory: 8, coarsePointer: false, webgl: true };

describe("canEnhance", () => {
  test("una compu normal con WebGL ve el 3D", () => expect(canEnhance(ok)).toBe(true));
  test("sin WebGL, con movimiento reducido o ahorro de datos, no", () => {
    expect(canEnhance({ ...ok, webgl: false })).toBe(false);
    expect(canEnhance({ ...ok, reducedMotion: true })).toBe(false);
    expect(canEnhance({ ...ok, saveData: true })).toBe(false);
  });
  test("un celular con poca memoria no; uno con memoria, sí; sin dato de memoria, sí", () => {
    expect(canEnhance({ ...ok, coarsePointer: true, deviceMemory: 4 })).toBe(false);
    expect(canEnhance({ ...ok, coarsePointer: true, deviceMemory: 8 })).toBe(true);
    expect(canEnhance({ ...ok, coarsePointer: true, deviceMemory: undefined })).toBe(true);
  });
  test("una compu con poca memoria igual lo ve (el límite es para celulares)", () => {
    expect(canEnhance({ ...ok, deviceMemory: 4 })).toBe(true);
  });
});

describe("canUseCursorNotes", () => {
  test("solo con puntero fino y sin movimiento reducido", () => {
    expect(canUseCursorNotes(ok)).toBe(true);
    expect(canUseCursorNotes({ ...ok, coarsePointer: true })).toBe(false);
    expect(canUseCursorNotes({ ...ok, reducedMotion: true })).toBe(false);
  });
});
```

`apps/site/src/lib/story.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { ease, storyPose, storyProgress, storyStep } from "./story";

describe("storyProgress", () => {
  test("va de 0 a 1 mientras la sección fija recorre su alto", () => {
    // Sección en top=1000, alto 4000, ventana 1000: recorre 3000 px.
    expect(storyProgress(0, 1000, 4000, 1000)).toBe(0);
    expect(storyProgress(1000, 1000, 4000, 1000)).toBe(0);
    expect(storyProgress(2500, 1000, 4000, 1000)).toBeCloseTo(0.5);
    expect(storyProgress(4000, 1000, 4000, 1000)).toBe(1);
    expect(storyProgress(9000, 1000, 4000, 1000)).toBe(1);
  });
  test("una sección no más alta que la ventana no divide por cero", () => {
    expect(storyProgress(500, 0, 800, 1000)).toBe(1);
  });
});

describe("storyStep", () => {
  test("tres pasos iguales", () => {
    expect(storyStep(0)).toBe(0);
    expect(storyStep(0.32)).toBe(0);
    expect(storyStep(0.34)).toBe(1);
    expect(storyStep(0.66)).toBe(1);
    expect(storyStep(0.67)).toBe(2);
    expect(storyStep(1)).toBe(2);
  });
});

describe("storyPose", () => {
  test("al empezar la TV llega de lejos y girada; el celular está fuera", () => {
    const p = storyPose(0);
    expect(p.tv.opacity).toBeLessThan(0.5);
    expect(p.tv.ry).toBeLessThan(-0.3);
    expect(p.phone.opacity).toBe(0);
  });
  test("en el paso 2 los dos se ven y el celular está casi de frente", () => {
    const p = storyPose(0.5);
    expect(p.tv.opacity).toBe(1);
    expect(p.phone.opacity).toBe(1);
    expect(Math.abs(p.phone.ry)).toBeLessThan(0.4);
  });
  test("la pose cambia de forma continua (sin saltos al cruzar de paso)", () => {
    for (const edge of [1 / 3, 2 / 3]) {
      const a = storyPose(edge - 0.001), b = storyPose(edge + 0.001);
      expect(Math.abs(a.tv.ry - b.tv.ry)).toBeLessThan(0.02);
      expect(Math.abs(a.phone.x - b.phone.x)).toBeLessThan(0.02);
    }
  });
  test("fuera de 0..1 se queda en los extremos", () => {
    expect(storyPose(-1)).toEqual(storyPose(0));
    expect(storyPose(2)).toEqual(storyPose(1));
  });
});

describe("ease", () => {
  test("empieza en 0, termina en 1 y no se pasa", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    for (let t = 0; t <= 1; t += 0.1) expect(ease(t)).toBeGreaterThanOrEqual(0);
  });
});
```

Run: `bun test apps/site/src/lib`. Expected: FAIL, porque los módulos no existen.

- [ ] **Step 2: Implementación.**

`apps/site/src/lib/os.ts`:

```ts
// Qué instalador ofrecer en el botón principal. Taki corre en la compu, así que en un
// celular o tablet no se ofrece ninguno (el botón lleva a la página de descargas).
export type Os = "mac" | "windows" | "linux";
export const OS_LABEL: Record<Os, string> = { mac: "Mac", windows: "Windows", linux: "Linux" };

export function detectOs(ua: string, platform = ""): Os | null {
  if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua) || /iPad|iPhone/i.test(platform)) return null;
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Windows NT/i.test(ua)) return "windows";
  if (/Linux|X11|CrOS/i.test(ua)) return "linux";
  return null;
}
```

`apps/site/src/lib/enhance.ts`:

```ts
// Cuándo vale la pena el 3D y las partículas. Con movimiento reducido o ahorro de datos,
// nunca. En celulares con poca memoria tampoco, porque el 3D los calienta y traba el scroll.
// La compu siempre lo ve si tiene WebGL.
export interface DeviceHints {
  reducedMotion: boolean;
  saveData: boolean;
  deviceMemory?: number;
  coarsePointer: boolean;
  webgl: boolean;
}

export function canEnhance(h: DeviceHints): boolean {
  if (!h.webgl || h.reducedMotion || h.saveData) return false;
  if (h.coarsePointer && h.deviceMemory !== undefined && h.deviceMemory <= 4) return false;
  return true;
}

export function canUseCursorNotes(h: DeviceHints): boolean {
  return !h.reducedMotion && !h.coarsePointer;
}
```

`apps/site/src/lib/story.ts`: implementa la API de **Interfaces** para que pasen los tests.
- `ease` es la cúbica de salida del prototipo: `1 - (1 - t) ** 3`, sujeta a 0..1.
- `storyPose` sale de **interpolar entre cuatro poses clave**: en 0, 1/3, 2/3 y 1.
  - Usa `ease` dentro de cada tramo. Así el resultado es continuo y no salta al cruzar de paso.
  - Las unidades van en metros y radianes de la escena 3D.
  - Las poses clave se inspiran en el prototipo (TV que entra de lejos girada; celular que entra por la derecha), con valores de este estilo:
    - en 0: TV z −3, ry −0.65, rx 0.28, opacidad 0.2; celular x 3, ry 0.9, rz 0.2, opacidad 0;
    - en 1/3: TV de frente, apenas girada (ry −0.18, rx 0.06); celular entrando (x 1.6, ry 0.5, opacidad 0.6);
    - en 2/3: TV un poco atrás y a la izquierda; celular adelante y casi de frente (x 0.9, ry 0.15, rz −0.07);
    - en 1: TV al centro y grande; celular a un lado, de frente.
  - Exporta las poses clave como `KEYFRAMES` para que `story3d.ts` no las repita.

Run: `bun test apps/site/src/lib`. Expected: PASS.

- [ ] **Step 3: Commit.**

```bash
bunx prettier --write "apps/site/src/lib/*.ts"
git add apps/site/src/lib/os.ts apps/site/src/lib/os.test.ts apps/site/src/lib/enhance.ts apps/site/src/lib/enhance.test.ts apps/site/src/lib/story.ts apps/site/src/lib/story.test.ts
git commit -m "feat: la landing sabe qué sistema ofrecer, cuándo usar el 3D y cómo va la historia con el scroll"
```

---

### Task 2: Los clips reales de Taki

**Files:**
- Create: `apps/site/scripts/clips.mjs` (graba las tomas)
- Create: `apps/site/scripts/encode-clips.sh` (las pasa a WebM, MP4 y AVIF)
- Create: `apps/site/public/clips/*.webm`, `*.mp4`, `*.avif`
- Create: `apps/site/scripts/README.md` (cómo volver a grabarlas)
- Modify: `.gitignore` (`apps/site/scripts/takes/`)

**Interfaces:**
- Produces, en `apps/site/public/clips/`, cuatro clips. Cada uno con `<name>.webm`, `<name>.mp4` y `<name>.avif`:
  - `tv-welcome`: la TV al abrir la sala con el QR.
  - `phone-join`: entrar desde el celular escribiendo el nombre.
  - `phone-add`: pegar un link de YouTube y agregarlo a la cola.
  - `tv-sing`: la TV cantando, con la letra pintándose y el puntaje.
- También produce `apps/site/src/lib/clips.ts` con `CLIPS: Record<"tvWelcome" | "phoneJoin" | "phoneAdd" | "tvSing", { src: string; webm: string; mp4: string; poster: string; width: number; height: number }>`. Las rutas van desde `/clips/…`.

Cómo lo hace hoy `marketing/promo/tools/takes.mjs` (no se commitea; léelo como referencia): screencast por CDP en JPEG, que ffmpeg pasa a MP4 de 60 fps.
- Funciones `rec`, `join`, `addFromLibrary`.
- TV a 1920×1080 y celular con `devices["iPhone 15 Pro"]`.
- Usa la biblioteca demo y el servidor en el puerto 7801.

Ese script lo escribió este proyecto, así que se puede copiar. Adáptalo:

- [ ] **Step 1: `apps/site/scripts/clips.mjs`.**
  - Arranca el servidor solo:
    - comando: `cargo run -q -p taki-server -- serve --port 7811 --no-auto-update`, con `cwd` en la raíz del repo;
    - variables: `TAKI_DEMO=1`, `TAKI_DEMO_SONGS=8`, `TAKI_DEMO_DELAY_MS=600`, `TAKI_WEB_DIR=apps/web/dist`, `TAKI_PUBLIC_HOST=localhost`, `TAKI_HTTPS_PORT=8811`, `TAKI_GROQ_KEY=""`;
    - `TAKI_DATA_DIR` en una carpeta nueva de `os.tmpdir()`.
  - Espera `/api/health` y lo apaga al final, también si hay un error (`try/finally`).
  - Antes de grabar, revisa que `apps/web/dist` exista; si no, pide correr `bun run build`.
  - Graba las cuatro tomas de **Interfaces**, en la vista clásica (es la que trae la sala por defecto: `StageView::Classic`). No toques el botón del escenario 3D.
  - En las tomas del celular:
    - no elijas personaje: el selector es opcional;
    - empieza a grabar después del selector, escribiendo el nombre si hace falta.
  - `phone-add`: escribe un link de YouTube de ejemplo con `pressSequentially`. En modo demo el servidor no sale a internet. Si el modo demo no acepta links, usa la búsqueda en la biblioteca, como `addFromLibrary` del script de referencia, y anótalo.
  - `tv-sing`: graba de 6 a 8 s mientras la letra se pinta. Si la canción demo tiene intro, adelanta el audio, como hace el script de referencia con `currentTime`.
  - Las tomas crudas van en `apps/site/scripts/takes/` (ignorada por git). Usa `import { chromium, devices } from "@playwright/test"` desde `apps/site`, que ya lo tiene como devDependency.

- [ ] **Step 2: `apps/site/scripts/encode-clips.sh`.** Por cada toma cruda:
  - Recorta el tramo útil (2 a 6 s; los cortes se definen en una tabla al inicio del script).
  - Escala a 1280 de ancho en la TV y a 405 de ancho en el celular. Sin audio, a 30 fps.
  - Genera:
    - `<name>.webm`: VP9 con `-b:v 0 -crf 38 -row-mt 1 -deadline good`;
    - `<name>.mp4`: H.264 con `-crf 28 -preset slow -pix_fmt yuv420p -movflags +faststart`;
    - `<name>.avif`: el primer cuadro útil, sacado como PNG y pasado con `avifenc -q 55`.
  - Al final imprime el tamaño de cada archivo y **falla si algún video pasa de 600 KB**. Si pasa, sube el CRF de ese clip en la tabla.
  - Que el loop no salte: cierra con un fundido o elige cortes en los que el primer y el último cuadro se parezcan.

- [ ] **Step 3: Grabar y codificar.**

```bash
bun run --cwd apps/web build
cd apps/site && node scripts/clips.mjs && bash scripts/encode-clips.sh
ls -la public/clips
```

Expected: 12 archivos en total, cada video de 600 KB o menos.

- [ ] **Step 4: Revisar los clips a ojo.**
  - Arma una hoja de contactos: `ffmpeg -i public/clips/<name>.mp4 -vf "fps=1,scale=320:-1,tile=6x1" -frames:v 1 ../../.superpowers/sdd/tmp/<name>-hoja.jpg`.
  - Mírala con la herramienta Read. Confirma:
    - que no hay personajes;
    - que el texto se lee;
    - que no hay errores ni pantallas en blanco.
  - Anota lo que veas en el informe.

- [ ] **Step 5: `apps/site/src/lib/clips.ts`** con las rutas y medidas reales (léelas con `ffprobe`). Escribe también `apps/site/scripts/README.md`: qué graba, cómo volver a grabar, y que los clips son la app en modo demo con canciones inventadas.

- [ ] **Step 6: Commit.**

```bash
git add apps/site/scripts/clips.mjs apps/site/scripts/encode-clips.sh apps/site/scripts/README.md apps/site/public/clips apps/site/src/lib/clips.ts .gitignore
git commit -m "feat: clips reales de Taki en modo demo para la landing"
```

---

### Task 3: El hero: logo de notas, notas del cursor y descarga para tu sistema

**Files:**
- Create: `apps/site/src/components/Nav.astro`, `apps/site/src/components/Hero.astro`
- Create: `apps/site/src/scripts/hero-notes.ts` (canvas 2D)
- Create: `apps/site/src/scripts/boot.ts` (decide qué cargar)
- Create: `apps/site/src/styles/hero.css`
- Modify: `apps/site/src/pages/index.astro`, `apps/site/src/layouts/Base.astro` (carga `boot.ts`)

**Interfaces:**
- Consumes: `detectOs`, `OS_LABEL`, `canEnhance`, `canUseCursorNotes`, `DeviceHints` (Task 1); `RELEASES_URL`, `REPO_URL`, `MANUAL_PATH`, `WIKI_PATH` (`apps/site/src/lib/links.ts`); `color` de `@taki/design-tokens`.
- Produces:
  - `boot.ts` arma un `DeviceHints` real:
    - `matchMedia("(prefers-reduced-motion: reduce)")`;
    - `navigator.connection?.saveData`;
    - `navigator.deviceMemory`;
    - `matchMedia("(pointer: coarse)")`;
    - un `canvas.getContext("webgl2") ?? getContext("webgl")` de prueba.
  - Con eso, después del primer pintado (`requestIdleCallback` o `setTimeout` como respaldo), hace `import("./hero-notes")` y, más adelante (Task 4), `import("./story3d")`.
  - Expone el resultado en `<html data-enhance="on|off">`.
  - data-testids:
    - `hero-title` (se mantiene);
    - `download`: el botón principal; su texto dice «Descargar para Mac, Windows o Linux» según `detectOs`, o «Descargar gratis» sin sistema, y su `href` es siempre `RELEASES_URL`;
    - `github`;
    - `hero-canvas`;
    - `nav`.

- [ ] **Step 1: Hero.**
  - El HTML es lo primero que pinta: título, bajada y los dos botones, sin depender de JS.
  - El título accesible sigue siendo «Karaoke gratis para tu casa» (h1, `data-testid="hero-title"`).
  - El logo grande «taki» se dibuja en el canvas. Sin JS o sin el canvas, se ve un logo fijo hecho con texto o SVG (Space Grotesk 700, `var(--ink)` con el punto en `var(--brand)`) en el mismo lugar y con el mismo tamaño, sin CLS.
  - El hero es una sección de unos 190vh con un `.pin` sticky, como el prototipo.
  - La bajada es la del prototipo: «El karaoke gratis para tu casa. Pega un link de YouTube y canten con la letra a tiempo, desde el celular.»
  - Los botones son «Descargar…» y «Ver en GitHub».
  - El aviso de abajo dice «Baja y mira cómo el logo se vuelve música ↓». Se oculta con `data-enhance="off"`.
  - Agrega el orbe de fondo del prototipo, con los colores de marca por `color-mix` y los tokens.
  - El texto del botón según el sistema lo cambia `boot.ts`. El HTML trae «Descargar gratis» para que funcione sin JS.

- [ ] **Step 2: `hero-notes.ts`.**
  - Porta del prototipo `build`, `draw` y la estela de notas del cursor, en TypeScript estricto.
  - Usa los colores de `color` (`brand`, `brand-3`, `brand-2`, `lime`, `gold`) y el blanco del logo de `color.ink`. Los nombres exactos de las claves están en `packages/design-tokens/tokens.ts`.
  - Respeta lo siguiente:
    - El canvas es `position: fixed`, ocupa toda la pantalla y tiene `pointer-events: none`.
    - `devicePixelRatio` va topado a 2.
    - Se reconstruye en `resize` con un *debounce* y cuando terminan de cargar las fuentes (`document.fonts.ready`).
    - Deja de dibujar cuando el hero y la estela ya no se ven (progreso ≥ 1 y sin notas vivas) y cuando `document.hidden`.
    - Las notas del cursor solo aparecen con `canUseCursorNotes`.
    - Lo que no usa el prototipo de prueba (el ritmo de Web Audio) **no** se porta: la música es la Fase 2d.
  - Deja un `setPulse(v: number)` exportado para que la música lo use después. Que no haga nada si nadie lo llama.

- [ ] **Step 3: `Nav.astro`.**
  - Una barra de vidrio arriba, como la del prototipo, con:
    - el logo «taki.», que lleva a `/`;
    - «Cómo funciona» (`#como-funciona`);
    - «Manual» (`MANUAL_PATH`);
    - «Wiki» (`WIKI_PATH`);
    - «GitHub» (`REPO_URL`);
    - un botón «Descargar» (`RELEASES_URL`).
  - En el celular (`max-width: 760px`) solo quedan el logo y «Descargar».
  - Lleva `data-testid="nav"`.

- [ ] **Step 4: Revisar a ojo.**
  - Ejecuta `bash scripts/build-site.sh` y levanta el sitio en el puerto 4350: `bun scripts/serve-site.ts dist-site 4350`.
  - Usa un script de Playwright temporal en `.superpowers/sdd/tmp/`. Que capture `/` en escritorio (1440×900) y en un iPhone 14, en scroll 0 y a 50% del hero, más una captura con `reducedMotion: "reduce"`.
  - Mira las capturas con Read. El logo de puntos tiene que verse nítido y centrado, y deshacerse en notas a medio scroll. Con movimiento reducido se ve el logo fijo.
  - Apaga solo el servidor que levantaste.

- [ ] **Step 5: Commit.**

```bash
git add apps/site/src/components/Nav.astro apps/site/src/components/Hero.astro apps/site/src/scripts/hero-notes.ts apps/site/src/scripts/boot.ts apps/site/src/styles/hero.css apps/site/src/pages/index.astro apps/site/src/layouts/Base.astro
git commit -m "feat: el hero de la landing: el logo de Taki se deshace en notas al bajar"
```

---

### Task 4: «Cómo funciona», la TV y el celular en 3D con los clips

**Files:**
- Create: `apps/site/src/components/Story.astro`
- Create: `apps/site/src/scripts/story3d.ts`
- Create: `apps/site/src/styles/story.css`
- Modify: `apps/site/package.json` (`three` 0.170.0, `lenis` 1.3.32 y `@types/three` 0.170.0 en devDependencies), `apps/site/src/scripts/boot.ts`, `apps/site/src/pages/index.astro`

**Interfaces:**
- Consumes: `storyProgress`, `storyStep`, `storyPose`, `KEYFRAMES`, `ease` (Task 1); `CLIPS` (Task 2); `DeviceHints`, `canEnhance` (Task 1); `color` (tokens).
- Produces: la sección `<section id="como-funciona" data-testid="story">`, de unos 400vh, con un `.pin` sticky.
  - A la izquierda, los tres pasos (`data-testid="story-step-0|1|2"`, con `data-active="true"` en el actual):
    1. «Conecta la compu a la TV». Abre Taki y la TV se vuelve el escenario.
    2. «Escanean el QR». Los invitados entran desde el celular. No instalan nada.
    3. «Pegan un link y cantan». Taki quita la voz, pinta la letra a tiempo y puntúa cómo cantas.
  - A la derecha, el escenario:
    - **Sin 3D** (`data-enhance="off"`): una TV y un celular hechos con CSS. Cada uno tiene un `<video muted loop playsinline preload="none" poster=…>` con `<source>` WebM y MP4. El video cambia de clip según el paso, y se reproduce solo cuando entra en pantalla (`IntersectionObserver`). Con movimiento reducido, solo se muestra el póster.
    - **Con 3D**: `story3d.ts` monta un `<canvas data-testid="story-canvas">` en el escenario:
      - Three.js con `WebGLRenderer({ antialias: true, alpha: true })` y `devicePixelRatio` topado a 2.
      - Una TV: caja redondeada con `RoundedBoxGeometry` de `three/examples/jsm/geometries/RoundedBoxGeometry.js`, con la pantalla como plano con `VideoTexture`.
      - Un celular: caja redondeada más delgada, también con `VideoTexture`.
      - Luces suaves y un brillo de color de marca detrás de cada uno. Los colores vienen de `color`.
      - La TV muestra `tvWelcome` en los pasos 1 y 2, y `tvSing` en el 3. El celular muestra `phoneJoin` en el paso 2 y `phoneAdd` en el 3.
      - Las poses salen de `storyPose(progress)`.
      - Lenis suaviza el scroll de toda la página, solo con `canEnhance`.
      - El progreso se calcula en el evento de scroll, que solo escribe una variable; el render va en `requestAnimationFrame`.
      - Cuando la sección no se ve o `document.hidden`: se pausan el render y los videos.
      - En `resize` se ajustan la cámara y el renderer.
      - Si WebGL falla al crear el contexto, se queda la versión sin 3D (`data-enhance="off"`) y se anota con `console.warn`.
  - En los dos modos se actualizan los pasos activos de la izquierda según `storyStep`.

- [ ] **Step 1:** Ejecuta `bun add --cwd apps/site three@0.170.0 lenis@1.3.32` y `bun add --cwd apps/site -d @types/three@0.170.0`. Revisa que `bun.lock` no sume una segunda copia de `three`.
- [ ] **Step 2:** `Story.astro` y `story.css`: la versión sin 3D, completa y bonita por sí sola. Es la que ve quien no tiene WebGL.
- [ ] **Step 3:** `story3d.ts`, más su carga en `boot.ts` con `import("./story3d")` solo si `canEnhance`.
- [ ] **Step 4: Peso.** Después de `bun run --cwd apps/site build`, suma el tamaño de los chunks JS que carga `story3d`, con `ls -l apps/site/dist/_astro/*.js`, y anótalo. Tiene que ser ≤ 1,5 MB.
  - Si se pasa, importa de `three` solo lo que uses. Astro y Vite ya hacen tree-shaking con `import { … } from "three"`, pero no con `import * as THREE`.
- [ ] **Step 5: Revisar a ojo.** Con el mismo método de la Task 3, captura la historia en los progresos 0,1 / 0,5 / 0,9:
  - en escritorio con 3D;
  - en escritorio con `reducedMotion`;
  - en iPhone 14.

  Mira las capturas. La TV y el celular tienen que verse como objetos reales, con los clips dentro de las pantallas, y el texto de los pasos tiene que leerse. Si algo se ve roto, arréglalo antes de commitear.
- [ ] **Step 6: Commit.**

```bash
git add apps/site/package.json bun.lock apps/site/src/components/Story.astro apps/site/src/scripts/story3d.ts apps/site/src/styles/story.css apps/site/src/scripts/boot.ts apps/site/src/pages/index.astro
git commit -m "feat: «Cómo funciona» con la TV y el celular en 3D que giran con el scroll y muestran Taki de verdad"
```

---

### Task 5: Pruebas en el navegador

**Files:**
- Create: `apps/site/e2e/landing.spec.ts`
- Create: `scripts/check-site-budget.ts` (peso de los clips y del JS)
- Modify: `scripts/check.sh` (agrega el presupuesto después de «Build del sitio»)

- [ ] **Step 1: `landing.spec.ts`.** Corre en los dos proyectos que ya existen, escritorio y celular. Revisa que:
  - el hero tenga `hero-title` visible y `download` con `href` igual a `RELEASES_URL`;
  - en escritorio con un user agent de Mac (usa `test.use({ userAgent })` en un `describe`), el botón diga «Descargar para Mac»;
  - la historia, al bajar hasta ella, tenga el paso 0 activo; a la mitad de la sección, el paso 1; casi al final, el paso 2. Para bajar usa `window.scrollTo` con la posición calculada desde el `offsetTop` y el `offsetHeight` de `story`, y espera con `expect.poll`;
  - con `reducedMotion: "reduce"` (en un `describe` con `test.use`), `<html data-enhance="off">` no tenga `story-canvas`, y los videos se queden en su póster;
  - en escritorio con WebGL, exista `story-canvas`. Si Chromium headless no tiene WebGL, salta esa prueba con `test.skip` y un motivo claro: no la fuerces;
  - no haya errores de página (`pageerror`) en ningún caso;
  - no haya scroll de lado en ningún punto de la página: mídelo arriba, en la historia y al final.
- [ ] **Step 2: `scripts/check-site-budget.ts`.** Falla si:
  - algún archivo de `dist-site/clips/*.{webm,mp4}` pasa de 600 KB;
  - la suma de los `.js` de `dist-site/_astro/` pasa de 1,5 MB.

  Imprime los tamaños. Agrégalo a `check.sh` como un paso «Peso del sitio (clips y JS)», después de «Build del sitio».
- [ ] **Step 3:** Ejecuta `bash scripts/build-site.sh`, luego `cd apps/site && ./node_modules/.bin/playwright test --trace off` y luego `bash scripts/check.sh --quick`. Todo tiene que pasar. Corre la e2e del sitio dos veces: no puede fallar a veces sí y a veces no.
- [ ] **Step 4: Commit.**

```bash
bunx prettier --write apps/site/e2e/landing.spec.ts scripts/check-site-budget.ts
git add apps/site/e2e/landing.spec.ts scripts/check-site-budget.ts scripts/check.sh
git commit -m "test: la landing se prueba con y sin 3D, en la compu y en el celular, y cuida su peso"
```

---

### Task 6: Documentación y verificación completa

- [ ] **Step 1:** En `README.md` («Documentación» o el mapa), menciona en una línea que la landing tiene clips reales y cómo regrabarlos (`apps/site/scripts/README.md`).
- [ ] **Step 2:** En `AGENTS.md`, en la fila de `apps/site`, agrega: «Three.js y Lenis se cargan con `import()` solo si `canEnhance`; nada de GSAP (licencia) ni de los personajes de Taki». Después ejecuta `bunx prettier --write AGENTS.md README.md`.
- [ ] **Step 3:** Ejecuta `bash scripts/check.sh` completo. Tiene que terminar en «Todo bien ✓».
- [ ] **Step 4:** Commit:

```bash
git add README.md AGENTS.md
git commit -m "docs: la landing, sus clips y por qué carga el 3D solo cuando conviene"
```
