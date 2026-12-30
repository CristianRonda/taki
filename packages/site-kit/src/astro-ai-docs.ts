// Integración de Astro del manual y de la wiki para agentes de IA. Al terminar el build deja:
//  - al lado de cada página su versión en Markdown (empezar/instalar/index.html →
//    empezar/instalar.md), la que copia «Copiar para IA»;
//  - llms.txt (índice con el formato de llmstxt.org, en el orden del menú) y llms-full.txt
//    (todas las páginas en un archivo).
// Va después del build y no como ruta de Astro porque así parte del HTML final, con los
// componentes ya resueltos y los enlaces con la ruta base (ver page-markdown.ts).
// No usa starlight-llms-txt: su última versión para Starlight 0.37 (0.7.0) deja en
// llms-full.txt el texto oculto de los títulos («Sección titulada…») y las definiciones del
// glosario, y sus encabezados van fijos en inglés.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { markdownFile, markdownPath } from "./ai";
import { llmsFullTxt, llmsTxt, type DocPage, type DocSection, type DocSite } from "./llms";
import { convertPage, sidebarSections } from "./page-markdown";

// Lo mínimo de los tipos de Astro que se usa (site-kit no depende de astro).
interface Logger {
  info(message: string): void;
}
interface Integration {
  name: string;
  hooks: {
    "astro:config:done": (o: { config: { site?: string; base: string } }) => void;
    "astro:build:done": (o: { dir: URL; logger: Logger }) => void;
  };
}

export interface AiDocsOptions {
  title: string;
  /** La descripción general del sitio (la de Starlight): no se repite en cada página. */
  description: string;
  details: string[];
  links?: DocSite["links"];
}

const htmlFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return htmlFiles(full);
    return name === "index.html" ? [full] : [];
  });

export function aiDocs(options: AiDocsOptions): Integration {
  let site = "http://localhost";
  let base = "/";
  return {
    name: "taki-ai-docs",
    hooks: {
      "astro:config:done": ({ config }) => {
        site = config.site ?? site;
        base = `${config.base.replace(/\/+$/, "")}/`;
      },
      "astro:build:done": ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const pages = new Map<string, DocPage>();
        let sidebar: ReturnType<typeof sidebarSections> = [];
        for (const file of htmlFiles(root)) {
          const rel = relative(root, file).split("\\").join("/");
          const md = markdownFile(rel);
          if (!md) continue;
          const pathname = base + rel.slice(0, -"index.html".length);
          const url = new URL(pathname, site).href;
          const html = readFileSync(file, "utf8");
          const page = convertPage(html, url, { siteDescription: options.description });
          if (!page) continue;
          writeFileSync(join(root, md), page.markdown);
          pages.set(pathname, { ...page, url, markdownUrl: new URL(markdownPath(pathname, base), site).href });
          // La portada con hero no lleva menú lateral: se toma el de cualquier otra página.
          if (!sidebar.length) sidebar = sidebarSections(html);
        }

        // Primero la portada, luego el menú en orden y al final lo que no está en el menú.
        const used = new Set<string>([base]);
        const sections: DocSection[] = [{ label: "Inicio", pages: pages.has(base) ? [pages.get(base)!] : [] }];
        for (const s of sidebar) {
          const list = s.links.filter((l) => pages.has(l.path) && !used.has(l.path)).map((l) => (used.add(l.path), pages.get(l.path)!));
          sections.push({ label: s.label, pages: list });
        }
        const rest = [...pages.keys()].filter((p) => !used.has(p)).sort();
        sections.push({ label: "Otras páginas", pages: rest.map((p) => pages.get(p)!) });

        const docSite: DocSite = { ...options, url: new URL(base, site).href, links: options.links ?? [] };
        writeFileSync(join(root, "llms.txt"), llmsTxt(docSite, sections));
        writeFileSync(join(root, "llms-full.txt"), llmsFullTxt(docSite, sections));
        logger.info(`${pages.size} páginas en Markdown, llms.txt y llms-full.txt`);
      },
    },
  };
}
