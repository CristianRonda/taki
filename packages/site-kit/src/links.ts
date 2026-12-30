// Encuentra enlaces internos rotos en el HTML ya armado del sitio.
import { resolvePath } from "./resolve";

const ATTR = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function internalLinks(html: string): string[] {
  const links = new Set<string>();
  for (const m of html.matchAll(ATTR)) {
    const url = (m[1] ?? m[2] ?? "").trim();
    if (url.startsWith("/") && !url.startsWith("//")) links.add(url);
  }
  return [...links];
}

export function findBrokenLinks(pages: Map<string, string>, has: (file: string) => boolean): { page: string; link: string }[] {
  const broken: { page: string; link: string }[] = [];
  for (const [page, html] of pages) {
    for (const link of internalLinks(html)) {
      if (!resolvePath(link, has)) broken.push({ page, link });
    }
  }
  return broken;
}
