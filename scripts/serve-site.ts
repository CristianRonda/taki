// Sirve dist-site/ como lo hará Cloudflare: archivo exacto, redirecciones 307 a la forma
// limpia de la ruta y el 404.html más cercano. Solo para desarrollo y pruebas.
//   bun scripts/serve-site.ts dist-site 4340
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { serve } from "../packages/site-kit/src/resolve.ts";

const root = process.argv[2] ?? "dist-site";
const port = Number(process.argv[3] ?? 4340);
const has = (file: string) => existsSync(join(root, file)) && statSync(join(root, file)).isFile();

const server = Bun.serve({
  port,
  fetch(req) {
    const { pathname, search } = new URL(req.url);
    const r = serve(pathname + search, has);
    if (r.kind === "file") return new Response(Bun.file(join(root, r.file)));
    if (r.kind === "redirect") return new Response(null, { status: 307, headers: { Location: r.location } });
    const headers = { "Content-Type": "text/html; charset=utf-8" };
    return new Response(r.file ? Bun.file(join(root, r.file)) : "No existe", { status: 404, headers });
  },
});
console.log(`Sitio en http://localhost:${port}`);

// Playwright lo cierra con SIGTERM (y Ctrl+C manda SIGINT): se suelta el puerto al tiro,
// sin esperar a las conexiones abiertas, para que la próxima corrida lo encuentre libre.
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(signal, () => {
    void server.stop(true);
    process.exit(0);
  });
}
