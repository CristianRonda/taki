// robots.txt del sitio entero (la landing, /manual/ y /wiki/). Taki es código abierto:
// cualquier buscador o agente puede leerlo. Cada parte tiene su propio sitemap.
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const sitemaps = ["/manual/sitemap-index.xml", "/wiki/sitemap-index.xml"].map((p) => `Sitemap: ${new URL(p, site)}`);
  const body = [
    "# Taki es código abierto (AGPL-3.0). Cualquier buscador o agente puede leer este sitio.",
    "User-agent: *",
    "Allow: /",
    "",
    ...sitemaps,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
