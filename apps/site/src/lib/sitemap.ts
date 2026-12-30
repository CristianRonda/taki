// Los sitemaps de la raíz. La landing no usa @astrojs/sitemap: tiene una sola página y el
// índice de la raíz tiene que sumar los de /manual/ y /wiki/, que Starlight arma aparte.
import { MANUAL_PATH, WIKI_PATH } from "./links";
import { SUPPORT_PATH } from "./support";

export const LANDING_SITEMAP = "/sitemap-landing.xml";
export const SITEMAP_INDEX = "/sitemap-index.xml";

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const NS = "http://www.sitemaps.org/schemas/sitemap/0.9";

export function sitemapIndexXml(site: URL): string {
  const parts = [LANDING_SITEMAP, `${MANUAL_PATH}sitemap-index.xml`, `${WIKI_PATH}sitemap-index.xml`];
  const entries = parts.map((p) => `<sitemap><loc>${new URL(p, site).href}</loc></sitemap>`).join("");
  return `${XML_HEAD}<sitemapindex xmlns="${NS}">${entries}</sitemapindex>`;
}

/** Las páginas propias de la landing: la raíz y /apoyar/. */
export const LANDING_PAGES = ["/", SUPPORT_PATH];

export function landingSitemapXml(site: URL): string {
  const urls = LANDING_PAGES.map((p) => `<url><loc>${new URL(p, site).href}</loc></url>`).join("");
  return `${XML_HEAD}<urlset xmlns="${NS}">${urls}</urlset>`;
}
