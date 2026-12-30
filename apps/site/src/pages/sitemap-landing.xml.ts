// El sitemap de la landing: por ahora, solo la raíz.
import type { APIRoute } from "astro";
import { landingSitemapXml } from "../lib/sitemap";

export const GET: APIRoute = ({ site }) => new Response(landingSitemapXml(site!), { headers: { "Content-Type": "application/xml" } });
