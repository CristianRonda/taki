// Términos del glosario con su definición al pasar el mouse (o tocar, o
// llegar con Tab), sin salir de la página. En cada página se marca solo la
// PRIMERA aparición de cada término (marcarlas todas cansa), y nunca dentro
// de títulos, enlaces, código, imágenes ni de otro término.
//
// La definición va en un elemento oculto (visibility: hidden, fuera del
// árbol de accesibilidad) y se lee con aria-describedby; data-pagefind-ignore
// la deja fuera del buscador (si no, cada resultado traería definiciones).
import { GLOSSARY } from "../glossary.mjs";

// Lo mínimo del árbol HAST que se toca (sin sumar @types/hast por esto).
interface Text {
  type: "text";
  value: string;
}
interface Element {
  type: "element";
  tagName: string;
  properties?: Record<string, unknown>;
  children: Node[];
}
type Node = Text | Element | { type: string; children?: Node[] };
interface Entry {
  term: string;
  forms: string[];
  def: string;
}

const SKIP = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "a", "code", "pre", "kbd", "img", "script", "style", "svg"]);
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Las formas largas primero: «ficha provisional» antes que «ficha».
const FORMS = (GLOSSARY as Entry[])
  .flatMap((g) => g.forms.map((form) => ({ form, entry: g })))
  .sort((a, b) => b.form.length - a.form.length);
const PATTERN = new RegExp(`(?<![\\p{L}\\p{N}])(${FORMS.map((f) => escape(f.form)).join("|")})(?![\\p{L}\\p{N}])`, "u");
const ENTRY = new Map(FORMS.map((f) => [f.form, f.entry]));

export function rehypeGlossary(): (tree: Node, file: { path?: string; history?: string[] }) => void {
  return (tree, file) => {
    // La página del glosario no se marca a sí misma.
    if (String(file.path ?? file.history?.[0] ?? "").includes("glosario")) return;
    const used = new Set<string>();
    let n = 0;
    const term = (text: string, entry: Entry): Element => {
      const id = `glosario-${++n}`;
      return {
        type: "element",
        tagName: "span",
        properties: { className: ["glosario"], tabIndex: 0, ariaDescribedBy: id },
        children: [
          { type: "text", value: text },
          {
            type: "element",
            tagName: "span",
            properties: { className: ["glosario-def"], role: "tooltip", id, dataPagefindIgnore: "" },
            children: [
              { type: "element", tagName: "strong", properties: {}, children: [{ type: "text", value: entry.term }] },
              { type: "text", value: ` · ${entry.def}` },
            ],
          },
        ],
      };
    };
    const split = (value: string): Node[] => {
      const out: Node[] = [];
      let rest = value;
      for (;;) {
        // El primer término todavía no usado en esta página.
        const re = new RegExp(PATTERN.source, "gu");
        let m: RegExpExecArray | null;
        let hit: { m: RegExpExecArray; entry: Entry } | null = null;
        while ((m = re.exec(rest))) {
          const entry = ENTRY.get(m[1]!);
          if (entry && !used.has(entry.term)) {
            hit = { m, entry };
            break;
          }
        }
        if (!hit) break;
        used.add(hit.entry.term);
        if (hit.m.index > 0) out.push({ type: "text", value: rest.slice(0, hit.m.index) });
        out.push(term(hit.m[1]!, hit.entry));
        rest = rest.slice(hit.m.index + hit.m[1]!.length);
      }
      if (rest) out.push({ type: "text", value: rest });
      return out;
    };
    const walk = (node: Node): void => {
      if (!("children" in node) || !node.children) return;
      const next: Node[] = [];
      for (const child of node.children) {
        if (child.type === "text") next.push(...split((child as Text).value));
        else {
          const el = child as Element;
          const skip =
            child.type === "element" &&
            (SKIP.has(el.tagName) || ((el.properties?.className as string[] | undefined) ?? []).includes("glosario"));
          if (!skip) walk(child);
          next.push(child);
        }
      }
      node.children = next;
    };
    walk(tree);
  };
}
