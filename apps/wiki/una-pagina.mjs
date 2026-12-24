// Arma la wiki entera en un solo HTML (dist-una/index.html) para verla fuera de la
// compu: todas las páginas de docs/ y sus diagramas van adentro, y se navega con
// #página. El markdown se dibuja en el navegador con marked.
// Uso: `bun run wiki:una-pagina` (o `node apps/wiki/una-pagina.mjs`).
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const DOCS = fileURLToPath(new URL("../../docs/", import.meta.url));
const OUT = fileURLToPath(new URL("./dist-una/", import.meta.url));
const EXPLICADOR = "https://claude.ai/artifact/WUW5UxK9GsVsUma6Z13aEf";

// El mismo orden que el menú de astro.config.mjs.
const MENU = [
  ["Taki", ["README", "how-it-works", "ARCHITECTURE", "internals/tools"]],
  ["El camino de una canción", ["internals/song-pipeline", "internals/identification", "internals/audio"]],
  ["La letra", ["internals/lyrics", "internals/lyrics-sync", "internals/voices"]],
  ["Cantar", ["internals/voice-score", "internals/realtime"]],
  ["Modos", ["MODO-EQUIPOS", "MODO-TRIVIA", "REPERTORIO"]],
  ["Operación", ["INSTALACION", "DEBUGGING", "MANUAL", "ROADMAP"]],
];

const pages = [];
for (const [section, files] of MENU) {
  for (const f of files) {
    const raw = await readFile(`${DOCS}${f}.md`, "utf8");
    const m = /^---\n([\s\S]*?)\n---\n/.exec(raw);
    const title = m ? JSON.parse(/title:\s*(.*)/.exec(m[1])[1]) : f;
    pages.push({ file: `${f}.md`, title, section, md: m ? raw.slice(m[0].length) : raw });
  }
}
const svgs = {};
for (const f of await readdir(`${DOCS}diagramas`)) {
  if (f.endsWith(".svg")) svgs[f] = await readFile(`${DOCS}diagramas/${f}`, "utf8");
}
const data = JSON.stringify({ pages, svgs, explicador: EXPLICADOR }).replace(/</g, "\\u003c");
const shell = await readFile(new URL("./una-pagina.html", import.meta.url), "utf8");
await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}index.html`, shell.replace("/*DATOS*/null", data));
console.log(`✓ dist-una/index.html (${pages.length} páginas, ${Object.keys(svgs).length} diagramas)`);
