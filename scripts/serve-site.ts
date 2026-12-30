// Sirve dist-site/ como lo hará Cloudflare (mismas reglas de rutas que el revisor de
// enlaces) y con la página 404 de la landing. Solo para desarrollo y pruebas.
//   bun scripts/serve-site.ts dist-site 4340
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { resolvePath } from "../packages/site-kit/src/resolve.ts";

const root = process.argv[2] ?? "dist-site";
const port = Number(process.argv[3] ?? 4340);
const has = (file: string) => existsSync(join(root, file)) && statSync(join(root, file)).isFile();

Bun.serve({
  port,
  fetch(req) {
    const { pathname } = new URL(req.url);
    const file = resolvePath(pathname, has);
    if (file) return new Response(Bun.file(join(root, file)));
    return new Response(Bun.file(join(root, "404.html")), { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  },
});
console.log(`Sitio en http://localhost:${port}`);
