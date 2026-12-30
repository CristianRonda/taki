// Revisa que cada enlace interno del sitio ya armado lleve a un archivo que existe: en el
// HTML y en el Markdown y los .txt para agentes (con la URL de SITE_URL).
//   bun scripts/check-site-links.ts dist-site
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { findBrokenLinks } from "../packages/site-kit/src/links.ts";

const root = process.argv[2] ?? "dist-site";
const pages = new Map<string, string>();
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(html|md|txt)$/.test(name) && !full.includes("/pagefind/")) pages.set(relative(root, full), readFileSync(full, "utf8"));
  }
};
walk(root);

const has = (file: string) => existsSync(join(root, file)) && statSync(join(root, file)).isFile();
const broken = findBrokenLinks(pages, has, process.env.SITE_URL ?? "http://localhost:4330");
if (broken.length) {
  console.error(`✗ ${broken.length} enlaces internos rotos en ${root}/:`);
  for (const b of broken.slice(0, 50)) console.error(`  ${b.page} → ${b.link}`);
  process.exit(1);
}
console.log(`✓ ${pages.size} páginas, sin enlaces internos rotos`);
