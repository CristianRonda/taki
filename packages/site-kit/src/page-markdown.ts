// Convierte una página ya armada de Starlight (su HTML) en el Markdown limpio que se sirve
// junto a ella y que copia el botón «Copiar para IA». Se parte del HTML y no del .md/.mdx
// fuente porque ahí los componentes (tarjetas, avisos, capturas) ya están resueltos y los
// enlaces ya llevan la ruta base: solo falta volverlos absolutos.
import type { Element, ElementContent, Root, RootContent } from "hast";
import { matches, select, selectAll } from "hast-util-select";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { visit } from "unist-util-visit";

// Lo que en la página es adorno o ayuda de pantalla y en Markdown solo estorba: el ícono de
// enlace de cada título, la definición emergente del glosario (el término queda), los textos
// solo para lectores de pantalla y los botones (copiar código, ampliar diagrama).
const NOISE = [".sl-anchor-link", ".glosario-def", ".sr-only", "button", "script", "style", "template", ".starlight-aside__icon"];

const text = (node: Element | Root): string => {
  let out = "";
  visit(node, "text", (t) => {
    out += t.value;
  });
  return out.replace(/\s+/g, " ").trim();
};

const el = (tagName: string, children: ElementContent[]): Element => ({ type: "element", tagName, properties: {}, children });

function absolutize(tree: Root, pageUrl: string) {
  visit(tree, "element", (node) => {
    for (const attr of ["href", "src"] as const) {
      const value = node.properties[attr];
      if (typeof value !== "string" || /^[a-z][a-z0-9+.-]*:/i.test(value)) continue;
      node.properties[attr] = new URL(value, pageUrl).href;
    }
    // La imagen ya trae su versión buena en src; los srcset relativos quedarían rotos.
    delete node.properties.srcSet;
  });
}

function removeNoise(tree: Root) {
  visit(tree, "element", (node, index, parent) => {
    if (!parent || index === undefined) return;
    // Un diagrama (SVG en línea) no se puede leer como texto: queda una línea con su pie
    // o, si no tiene, con el título del SVG.
    const diagram = node.tagName === "svg" ? node : select("svg[role=img]", node);
    if (diagram?.properties.role === "img" && (node.tagName === "figure" || node === diagram)) {
      const caption = select("figcaption > span", node) ?? select("figcaption", node) ?? select("title", diagram);
      const label = caption ? text(caption as Element) : "sin título";
      parent.children[index] = el("p", [el("em", [{ type: "text", value: `Diagrama: ${label}` }])]);
      return "skip";
    }
    if (NOISE.some((s) => matches(s, node)) || node.tagName === "svg") {
      parent.children.splice(index, 1);
      return index;
    }
  });
}

// Los avisos de Starlight (nota, consejo, cuidado) quedan como cita con su título en negrita.
function asidesToQuotes(tree: Root) {
  for (const aside of selectAll(".starlight-aside", tree)) {
    const title = select(".starlight-aside__title", aside);
    const content = select(".starlight-aside__content", aside);
    const label = title ? text(title) : "";
    aside.tagName = "blockquote";
    aside.properties = {};
    aside.children = [...(label ? [el("p", [el("strong", [{ type: "text", value: label }])])] : []), ...(content?.children ?? [])];
  }
}

// El título de una tarjeta (Card) es un <p> con ícono; como subtítulo se lee mejor y no
// queda «1\.» escapado como si fuera una lista.
function cardTitles(tree: Root) {
  for (const title of selectAll(".card > .title", tree)) {
    title.tagName = "h3";
    title.properties = {};
  }
}

// Expressive Code guarda el lenguaje en data-language del <pre>; hast-util-to-mdast lo busca
// en la clase language-* del <code>.
function codeLanguages(tree: Root) {
  for (const pre of selectAll("pre[data-language]", tree)) {
    const code = select("code", pre);
    if (code) code.properties.className = [`language-${String(pre.properties.dataLanguage)}`];
  }
}

const toMarkdown = unified().use(rehypeRemark).use(remarkGfm).use(remarkStringify, { bullet: "-", emphasis: "_", fences: true, rule: "-" });

export interface PageMarkdown {
  title: string;
  /** La descripción propia de la página, si tiene (no la general del sitio). */
  description?: string;
  markdown: string;
}

// `siteDescription` es la descripción general del sitio: Starlight la repite en las páginas
// que no tienen la suya, y en el Markdown solo sería ruido.
export function convertPage(html: string, pageUrl: string, options: { siteDescription?: string } = {}): PageMarkdown | null {
  const doc = unified().use(rehypeParse).parse(html);
  const content = select(".sl-markdown-content", doc);
  if (!content) return null;
  const h1 = select("h1#_top", doc) ?? select("h1", doc);
  const title = h1 ? text(h1) : text(select("title", doc) ?? doc);
  const tagline = select(".hero .tagline", doc);
  const meta = select('meta[name="description"]', doc)?.properties.content;
  const description = typeof meta === "string" && meta && meta !== options.siteDescription ? meta : undefined;

  const body: Root = { type: "root", children: [...(tagline ? [el("p", tagline.children)] : []), ...(content.children as RootContent[])] };
  removeNoise(body);
  asidesToQuotes(body);
  cardTitles(body);
  codeLanguages(body);
  absolutize(body, pageUrl);

  const mdast = toMarkdown.runSync(body);
  const markdown = toMarkdown.stringify(mdast as Parameters<typeof toMarkdown.stringify>[0]).trim();
  // En la portada con hero, la bajada ya va como primer párrafo: no se repite.
  const intro = description && !tagline ? `\n\n> ${description}` : "";
  return { title, description, markdown: `# ${title}${intro}\n\n${markdown}\n` };
}

export function htmlToPageMarkdown(html: string, pageUrl: string, options: { siteDescription?: string } = {}): string | null {
  return convertPage(html, pageUrl, options)?.markdown ?? null;
}

export interface SidebarSection {
  label: string;
  links: { title: string; path: string }[];
}

// El menú lateral de Starlight es el orden de lectura del sitio: de ahí salen las secciones
// del llms.txt y el orden de las páginas en llms-full.txt. Los enlaces sueltos (sin grupo)
// quedan en una sección sin nombre.
export function sidebarSections(html: string): SidebarSection[] {
  const doc = unified().use(rehypeParse).parse(html);
  const top = select("ul.top-level", doc);
  if (!top) return [];
  const sections: SidebarSection[] = [];
  const linksOf = (node: Element) => selectAll("a[href]", node).map((a) => ({ title: text(a), path: String(a.properties.href) }));
  for (const li of top.children) {
    if (li.type !== "element" || li.tagName !== "li") continue;
    const label = select("summary .group-label", li);
    if (label) sections.push({ label: text(label), links: linksOf(li) });
    else {
      const last = sections.at(-1);
      if (last && last.label === "") last.links.push(...linksOf(li));
      else sections.push({ label: "", links: linksOf(li) });
    }
  }
  return sections;
}
