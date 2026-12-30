// Genera la imagen para compartir la landing (Open Graph): public/og/taki-og.png, 1200×630.
// Dibuja con Chromium una página con el logo «taki.», la frase y notas de colores, con los
// colores y la tipografía de los tokens, para que el logo sea el mismo de la página.
// Uso: node scripts/og.mjs (la comprime con pngquant o ffmpeg; tiene que quedar en 300 KB o menos).
import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const OUT_DIR = fileURLToPath(new URL("../public/og/", import.meta.url));
const OUT = `${OUT_DIR}taki-og.png`;
const MAX_BYTES = 300 * 1024;

const tokensCss = readFileSync(require.resolve("@taki/design-tokens/tokens.css"), "utf8");
// Las fuentes van en línea (base64): la página no carga nada de afuera y no hay que esperar a la red.
const font = (pkg, file) => readFileSync(require.resolve(`@fontsource/${pkg}/files/${file}`)).toString("base64");
const display = font("space-grotesk", "space-grotesk-latin-700-normal.woff2");
const sans = font("inter", "inter-latin-600-normal.woff2");

// Notas fijas (no al azar): así la imagen sale igual cada vez y el diff del PNG solo cambia si cambia el diseño.
const NOTES = [
  { x: 120, y: 110, size: 64, color: "player-1", rot: -12 },
  { x: 1010, y: 90, size: 80, color: "player-2", rot: 10 },
  { x: 1080, y: 420, size: 56, color: "player-3", rot: -8 },
  { x: 180, y: 470, size: 72, color: "player-4", rot: 14 },
  { x: 880, y: 520, size: 48, color: "player-5", rot: -16 },
  { x: 330, y: 70, size: 44, color: "player-7", rot: 6 },
  { x: 760, y: 60, size: 40, color: "player-8", rot: -6 },
];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${tokensCss}
@font-face { font-family: "Space Grotesk"; font-weight: 700; src: url(data:font/woff2;base64,${display}) format("woff2"); }
@font-face { font-family: "Inter"; font-weight: 600; src: url(data:font/woff2;base64,${sans}) format("woff2"); }
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
body {
  position: relative;
  background:
    radial-gradient(circle at 72% 28%, color-mix(in srgb, var(--brand-3) 40%, transparent), transparent 45%),
    radial-gradient(circle at 28% 78%, color-mix(in srgb, var(--brand) 34%, transparent), transparent 48%),
    var(--surface-0);
  color: var(--ink);
  display: grid;
  place-items: center;
}
.card {
  text-align: center;
  padding: 48px 88px 56px;
  border-radius: 40px;
  background: var(--surface-1);
  border: 1px solid var(--line);
  box-shadow: 0 30px 80px color-mix(in srgb, var(--surface-0) 70%, transparent);
}
.logo { font-family: var(--font-display); font-weight: 700; font-size: 220px; line-height: 1; letter-spacing: -0.03em; }
.dot { color: var(--brand); }
.tagline { margin-top: 18px; font-family: Inter, var(--font-sans); font-weight: 600; font-size: 46px; color: var(--ink-soft); }
.note { position: absolute; font-family: var(--font-sans); line-height: 1; filter: drop-shadow(0 0 18px currentColor); }
</style></head><body>
${NOTES.map(
  (n) =>
    `<span class="note" style="left:${n.x}px;top:${n.y}px;font-size:${n.size}px;color:var(--${n.color});transform:rotate(${n.rot}deg)">♪</span>`,
).join("")}
<div class="card"><div class="logo">taki<span class="dot">.</span></div><div class="tagline">Karaoke gratis para tu casa</div></div>
</body></html>`;

mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: OUT, type: "png" });
} finally {
  await browser.close();
}

// Los degradados del fondo dejan un PNG de 24 bits de unos 400 KB. Con paleta de 256 colores
// baja a menos de la mitad y no se nota: pngquant si está; si no, ffmpeg (el mismo de encode-clips.sh).
const TMP = `${OUT}.q.png`;
const tools = [
  { name: "pngquant", args: ["--quality=70-90", "--force", "--output", TMP, OUT] },
  {
    name: "ffmpeg",
    args: [
      "-v",
      "error",
      "-y",
      "-i",
      OUT,
      "-filter_complex",
      "[0]split[a][b];[a]palettegen=max_colors=256[p];[b][p]paletteuse=dither=sierra2_4a",
      TMP,
    ],
  },
];
let quant = null;
for (const tool of tools) {
  if (spawnSync(tool.name, tool.args).status === 0) {
    renameSync(TMP, OUT);
    quant = tool.name;
    break;
  }
  rmSync(TMP, { force: true });
}

const bytes = statSync(OUT).size;
if (bytes > MAX_BYTES) {
  console.error(`✗ ${OUT} pesa ${Math.round(bytes / 1024)} KB: el máximo es 300 KB.`);
  process.exit(1);
}
console.log(`✓ ${OUT} (${Math.round(bytes / 1024)} KB${quant ? `, con ${quant}` : ", sin comprimir"})`);
