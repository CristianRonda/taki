// Arma el llms.txt (el índice, con el formato de llmstxt.org) y el llms-full.txt (todo el
// contenido en un archivo) del manual y de la wiki, a partir del Markdown limpio de cada
// página. Se usa en astro-ai-docs.ts; aquí no se toca el disco.

export interface DocPage {
  title: string;
  url: string;
  markdownUrl: string;
  description?: string;
  markdown: string;
}

export interface DocSection {
  label: string;
  pages: DocPage[];
}

export interface DocSite {
  title: string;
  description: string;
  details: string[];
  /** Dirección pública de la portada de la sección, con / al final (…/manual/). */
  url: string;
  links: { label: string; url: string; description?: string }[];
}

const item = (label: string, url: string, description?: string) => `- [${label}](${url})${description ? `: ${description}` : ""}`;

export function llmsTxt(site: DocSite, sections: DocSection[]): string {
  const parts = [`# ${site.title}`, `> ${site.description}`, ...site.details];
  for (const section of sections) {
    if (!section.pages.length) continue;
    parts.push(`## ${section.label || "Páginas"}`, section.pages.map((p) => item(p.title, p.markdownUrl, p.description)).join("\n"));
  }
  parts.push(
    "## Todo en un archivo",
    item(`${site.title} completo`, new URL("llms-full.txt", site.url).href, "todas las páginas en Markdown, en el orden del menú"),
  );
  // «Optional» va en inglés a propósito: llmstxt.org lo usa como palabra clave (lo que se puede saltar).
  if (site.links.length) parts.push("## Optional", site.links.map((l) => item(l.label, l.url, l.description)).join("\n"));
  return `${parts.join("\n\n")}\n`;
}

// Cada página empieza con su título (# …); debajo va de dónde salió, para que un agente
// pueda citar la página.
export function llmsFullTxt(site: DocSite, sections: DocSection[]): string {
  const pages = sections.flatMap((s) => s.pages);
  const head = `# ${site.title}, completo\n\n> ${site.description}\n\nFuente: ${site.url}`;
  const body = pages.map((p) => {
    const [first, ...rest] = p.markdown.trim().split("\n");
    return [first, "", `Fuente: ${p.url}`, ...rest].join("\n");
  });
  return `${[head, ...body].join("\n\n---\n\n")}\n`;
}
