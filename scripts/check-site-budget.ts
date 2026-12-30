// Revisa el peso del sitio ya armado: cada clip, la música y el JS de la landing tienen un tope.
//   bun scripts/check-site-budget.ts dist-site
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? "dist-site";
const CLIP_MAX = 600 * 1024;
const JS_MAX = 1.5 * 1024 * 1024;
// La música se baja solo si tocas «Ponle música», pero igual tiene que llegar rápido.
const AUDIO_MAX = 1024 * 1024;
const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

const filesIn = (dir: string, ext: RegExp) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => ext.test(n))
        .map((n) => ({ name: n, size: statSync(join(dir, n)).size }))
    : [];

let failed = false;
const clips = filesIn(join(root, "clips"), /\.(webm|mp4)$/);
if (clips.length === 0) {
  console.error(`✗ No hay clips en ${root}/clips: ¿se armó el sitio?`);
  failed = true;
}
for (const c of clips) {
  const over = c.size > CLIP_MAX;
  console.log(`${over ? "✗" : "✓"} clips/${c.name}: ${kb(c.size)} (tope ${kb(CLIP_MAX)})`);
  if (over) failed = true;
}

const audio = filesIn(join(root, "audio"), /\.(opus|m4a)$/);
if (audio.length < 2) {
  console.error(`✗ Faltan la música en ${root}/audio (taki-loop.opus y .m4a): ¿se armó el sitio?`);
  failed = true;
}
for (const a of audio) {
  const over = a.size > AUDIO_MAX;
  console.log(`${over ? "✗" : "✓"} audio/${a.name}: ${kb(a.size)} (tope ${kb(AUDIO_MAX)})`);
  if (over) failed = true;
}

const js = filesIn(join(root, "_astro"), /\.js$/);
const total = js.reduce((s, f) => s + f.size, 0);
for (const f of [...js].sort((a, b) => b.size - a.size).slice(0, 5)) console.log(`  _astro/${f.name}: ${kb(f.size)}`);
const jsOver = total > JS_MAX;
console.log(`${jsOver ? "✗" : "✓"} JS total (${js.length} archivos): ${kb(total)} (tope ${kb(JS_MAX)})`);
if (jsOver || js.length === 0) failed = true;

process.exit(failed ? 1 : 0);
