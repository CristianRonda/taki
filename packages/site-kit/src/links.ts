// Encuentra enlaces internos rotos en el sitio ya armado: en el HTML y también en el Markdown
// y los .txt para agentes (las páginas .md, llms.txt y llms-full.txt), que llevan los enlaces
// con la URL absoluta del sitio.
import { resolvePath } from "./resolve";

const ATTR = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
// [texto](url), ![alt](url) y <url>; el título opcional ("…") no cuenta.
const MD_LINK = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<(https?:\/\/[^>\s]+)>/g;

export function internalLinks(html: string): string[] {
  const links = new Set<string>();
  for (const m of html.matchAll(ATTR)) {
    const url = (m[1] ?? m[2] ?? "").trim();
    if (url.startsWith("/") && !url.startsWith("//")) links.add(url);
  }
  return [...links];
}

// Los enlaces de un Markdown que llevan al mismo sitio, como ruta (/manual/…): los absolutos
// con el origen de `site` y los que ya empiezan con una sola /.
export function markdownLinks(text: string, site: string): string[] {
  const origin = new URL(site).origin;
  const links = new Set<string>();
  for (const m of text.matchAll(MD_LINK)) {
    const url = (m[1] ?? m[2] ?? "").trim();
    if (url.startsWith("/") && !url.startsWith("//")) links.add(url);
    else if (url.startsWith(`${origin}/`) || url === origin) {
      const u = new URL(url);
      links.add(u.pathname + u.search);
    }
  }
  return [...links];
}

const isText = (file: string) => file.endsWith(".md") || file.endsWith(".txt");

export function findBrokenLinks(
  pages: Map<string, string>,
  has: (file: string) => boolean,
  site = "http://localhost",
): { page: string; link: string }[] {
  const broken: { page: string; link: string }[] = [];
  for (const [page, content] of pages) {
    const links = isText(page) ? markdownLinks(content, site) : internalLinks(content);
    for (const link of links) {
      if (!resolvePath(link, has)) broken.push({ page, link });
    }
  }
  return broken;
}
