// Genera docs/diagramas/<nombre>.svg desde cada diagramas/<nombre>.mjs (que exporta el
// SVG armado con lib.mjs). Uso: `bun run wiki:diagramas` (todos) o `bun run --cwd apps/wiki diagramas <nombre>`.
import { readdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const DESTINO = fileURLToPath(new URL("../../../docs/diagramas/", import.meta.url));
const filtro = process.argv[2];

const fuentes = (await readdir(AQUI))
  .filter((f) => f.endsWith(".mjs") && !["lib.mjs", "generar.mjs"].includes(f))
  .filter((f) => !filtro || basename(f, ".mjs") === filtro)
  .sort();
if (!fuentes.length) throw new Error("No hay diagramas que generar");

for (const f of fuentes) {
  const { default: svg } = await import(new URL(f, import.meta.url).href);
  await writeFile(`${DESTINO}${basename(f, ".mjs")}.svg`, svg);
  console.log(`✓ ${basename(f, ".mjs")}`);
}
