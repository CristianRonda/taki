// El índice de sitemaps del sitio entero: la landing, el manual y la wiki.
import type { APIRoute } from "astro";
import { sitemapIndexXml } from "../lib/sitemap";

export const GET: APIRoute = ({ site }) => new Response(sitemapIndexXml(site!), { headers: { "Content-Type": "application/xml" } });
