// Graba las tomas reales de Taki (modo demo, canciones inventadas) para la historia 3D de la landing.
// Arranca su propio servidor, graba con screencast de CDP y deja los crudos en scripts/takes/.
// Después: bash scripts/encode-clips.sh. Uso: node scripts/clips.mjs
import { chromium, devices, expect } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const OUT = fileURLToPath(new URL("./takes/", import.meta.url));
const PORT = 7811;
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(join(repo, "apps/web/dist/index.html"))) {
  console.error("Falta apps/web/dist: corre primero `bun run --cwd apps/web build`.");
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

const stopServer = (child) => {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
};

async function startServer() {
  const child = spawn("cargo", ["run", "-q", "-p", "taki-server", "--", "serve", "--port", String(PORT), "--no-auto-update"], {
    cwd: repo,
    stdio: "ignore",
    // Propio grupo de procesos: cargo no apaga al servidor hijo al morir, así que se mata todo el grupo.
    detached: true,
    env: {
      ...process.env,
      TAKI_DEMO: "1",
      TAKI_DEMO_SONGS: "8",
      TAKI_DEMO_DELAY_MS: "600",
      TAKI_DATA_DIR: mkdtempSync(join(tmpdir(), "taki-clips-")),
      TAKI_WEB_DIR: "apps/web/dist",
      TAKI_PUBLIC_HOST: "localhost",
      TAKI_HTTPS_PORT: "8811",
      TAKI_GROQ_KEY: "",
    },
  });
  for (let i = 0; i < 600; i++) {
    if (child.exitCode !== null) throw new Error("El servidor se cerró al arrancar.");
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false)) return child;
    await sleep(500);
  }
  stopServer(child);
  throw new Error("El servidor no respondió a tiempo.");
}

/** Empieza a grabar una página y devuelve `stop()`, que arma takes/<name>.mp4 a 30 fps. */
async function rec(page, name) {
  const dir = OUT + name + "/";
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize();
  const dpr = await page.evaluate(() => devicePixelRatio);
  const frames = [];
  cdp.on("Page.screencastFrame", (f) => {
    const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(dir + file, Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 90,
    maxWidth: Math.round(vp.width * dpr),
    maxHeight: Math.round(vp.height * dpr),
    everyNthFrame: 1,
  });
  console.log(`grabando ${name}`);
  return async () => {
    await cdp.send("Page.stopScreencast").catch(() => {});
    const end = Date.now() / 1000;
    await sleep(150);
    if (!frames.length) throw new Error(`${name}: sin cuadros`);
    let txt = "ffconcat version 1.0\n";
    frames.forEach((f, i) => {
      const next = i + 1 < frames.length ? frames[i + 1].t : end;
      txt += `file ${f.file}\nduration ${Math.max(0.001, next - f.t).toFixed(4)}\n`;
    });
    txt += `file ${frames.at(-1).file}\n`;
    writeFileSync(dir + "frames.txt", txt);
    const r = spawnSync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", dir + "frames.txt",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p", OUT + name + ".mp4"],
      { stdio: "inherit" },
    );
    if (r.status) throw new Error(`${name}: ffmpeg falló`);
    rmSync(dir, { recursive: true, force: true });
    console.log(`  ${name}.mp4 · ${frames.length} cuadros`);
  };
}

/**
 * Los personajes de Taki van a cambiar: no salen en los clips. Se esconden el selector
 * (con su título) y todos los avatares; el espacio se conserva para no mover el diseño.
 */
function hideCharacters() {
  const css = ".col:has(.chars) { display: none !important; } .avatar { visibility: hidden !important; }";
  const add = () => {
    const st = document.createElement("style");
    st.textContent = css;
    document.documentElement.append(st);
  };
  if (document.documentElement) add();
  else document.addEventListener("DOMContentLoaded", add);
}

/** Micrófono de mentira que se inyecta en el celular de Ana: un tono que `window.__hz(hz)` va moviendo. */
function fakeVoice() {
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain);
    const dest = ctx.createMediaStreamDestination();
    gain.connect(dest);
    osc.start();
    window.__hz = (hz) => {
      if (hz > 0) osc.frequency.value = hz;
      gain.gain.value = hz > 0 ? 0.4 : 0;
    };
    return dest.stream;
  };
}

const LINK = "https://youtu.be/T4k1N0ch3sA";

async function main(browser) {
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, baseURL: BASE });
  await tvCtx.addInitScript(hideCharacters);
  const tv = await tvCtx.newPage();
  await tv.goto("/tv");
  await expect(tv.locator('[data-check="data_dir"]')).toHaveAttribute("data-status", "ok", { timeout: 30_000 });
  await tv.getByTestId("open-room").click();
  await expect(tv.getByText("¿Quién manda?")).toBeVisible();
  await sleep(1500);

  // 1. La TV con el QR (vista clásica, sin tocar el botón del escenario 3D).
  let stop = await rec(tv, "tv-welcome");
  await sleep(6000);
  await stop();

  const phone = async (voice = false) => {
    const ctx = await browser.newContext({ ...devices["iPhone 15 Pro"], baseURL: BASE, permissions: ["microphone"] });
    await ctx.addInitScript(hideCharacters);
    if (voice) await ctx.addInitScript(fakeVoice);
    return ctx.newPage();
  };

  // Ana entra con el QR de anfitrión y abre la sala (sin grabar).
  const hostUrl = new URL(await tv.getByTestId("host-qr").getAttribute("data-url"));
  const ana = await phone(true);
  await ana.goto(hostUrl.pathname + hostUrl.search);
  await ana.getByPlaceholder("Ej. Ana").pressSequentially("Ana", { delay: 40 });
  await ana.getByRole("button", { name: "Entrar" }).click();
  await expect(ana.getByTestId("host-setup")).toBeVisible();
  await ana.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);

  // 2. Diego entra escribiendo su nombre.
  const diego = await phone();
  await diego.goto("/join");
  await expect(diego.getByPlaceholder("Ej. Ana")).toBeVisible();
  await sleep(900);
  stop = await rec(diego, "phone-join");
  await sleep(700);
  await diego.getByPlaceholder("Ej. Ana").pressSequentially("Diego", { delay: 150 });
  await sleep(900);
  await diego.getByRole("button", { name: "Entrar" }).click();
  await expect(diego.getByTestId("me")).toBeVisible({ timeout: 10_000 });
  await sleep(2200);
  await stop();

  // 3. Ana pega un link de YouTube y lo agrega a la cola.
  await ana.getByTestId("dock-add").click();
  const search = ana.getByLabel("Buscar canción o artista");
  await expect(search).toBeVisible();
  await sleep(900);
  stop = await rec(ana, "phone-add");
  await sleep(600);
  await search.pressSequentially(LINK, { delay: 45 });
  await sleep(1000);
  await ana.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(ana.getByTestId("queue-peek")).toContainText("Tú", { timeout: 15_000 }).catch(() => {});
  await sleep(2500);
  await stop();
  await ana.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click({ timeout: 3000 }).catch(() => {});

  // 4. A cantar: la TV con la letra pintándose y el puntaje.
  await expect(tv.getByTestId("queue")).toContainText("Lista", { timeout: 30_000 });
  await ana.getByRole("button", { name: "Empezar la noche" }).click();
  await expect(tv.getByTestId("up-next")).toContainText("Ana");
  await ana.getByTestId("ready").click();
  await expect(tv.getByTestId("lyric-current")).toBeVisible({ timeout: 30_000 });
  // La voz de Ana sigue la melodía de la canción: así el puntaje sube de verdad.
  const songId = await tv.evaluate(() => document.querySelector("audio")?.src.match(/media\/([^.]+)\./)?.[1]);
  const melody = await fetch(`${BASE}/api/songs/${songId}/melody`).then((r) => r.json());
  let singing = true;
  const follow = (async () => {
    while (singing) {
      const t = await tv.evaluate(() => (document.querySelector("audio")?.currentTime ?? 0) * 1000).catch(() => 0);
      const cents = melody.notes[Math.floor(t / melody.stepMs)];
      await ana.evaluate((hz) => window.__hz?.(hz), cents == null ? 0 : 440 * 2 ** ((cents - 6900) / 1200)).catch(() => {});
      await sleep(60);
    }
  })().catch(() => {});
  stop = await rec(tv, "tv-sing");
  await sleep(11_000);
  await stop();
  singing = false;
  await follow;
}

let server;
let browser;
try {
  server = await startServer();
  browser = await chromium.launch({
    args: ["--autoplay-policy=no-user-gesture-required", "--disable-audio-output", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });
  await main(browser);
} catch (e) {
  console.error("FALLÓ:", e.message);
  if (browser) for (const [i, c] of browser.contexts().entries()) for (const pg of c.pages()) await pg.screenshot({ path: `${OUT}fail-${i}.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server) stopServer(server);
}
