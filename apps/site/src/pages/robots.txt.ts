// robots.txt del sitio entero (la landing, /manual/ y /wiki/). Taki es código abierto:
// cualquier buscador o agente puede leerlo. Un solo sitemap, el índice de la raíz, que
// suma los de la landing, el manual y la wiki.
import type { APIRoute } from "astro";
import { SITEMAP_INDEX } from "../lib/sitemap";

export const GET: APIRoute = ({ site }) => {
  const body = [
    "# Taki es código abierto (AGPL-3.0). Cualquier buscador o agente puede leer este sitio.",
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${new URL(SITEMAP_INDEX, site)}`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
