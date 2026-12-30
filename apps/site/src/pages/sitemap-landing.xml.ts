// El sitemap de la landing: la raíz y /apoyar/ (LANDING_PAGES).
import type { APIRoute } from "astro";
import { landingSitemapXml } from "../lib/sitemap";

export const GET: APIRoute = ({ site }) => new Response(landingSitemapXml(site!), { headers: { "Content-Type": "application/xml" } });
