import { expect, test } from "bun:test";
import { landingSitemapXml, sitemapIndexXml } from "./sitemap";

const site = new URL("https://taki.example.com");

test("el índice de la raíz suma los sitemaps de la landing, el manual y la wiki", () => {
  const xml = sitemapIndexXml(site);
  expect(xml).toStartWith('<?xml version="1.0" encoding="UTF-8"?><sitemapindex');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(locs).toEqual([
    "https://taki.example.com/sitemap-landing.xml",
    "https://taki.example.com/manual/sitemap-index.xml",
    "https://taki.example.com/wiki/sitemap-index.xml",
  ]);
});

test("el sitemap de la landing lista la raíz y /apoyar/", () => {
  const xml = landingSitemapXml(site);
  expect(xml).toContain("<url><loc>https://taki.example.com/</loc></url>");
  expect(xml).toContain("<url><loc>https://taki.example.com/apoyar/</loc></url>");
});
