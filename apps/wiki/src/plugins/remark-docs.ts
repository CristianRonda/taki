// Adapta los .md de docs/ (escritos para leerse en el editor) a las rutas de la wiki:
// - `backend.md#guards` → `/backend/#guards`; los enlaces a páginas que la wiki no
//   publica (planes, spec) quedan como texto.
// - `![Texto](diagramas/x.svg)` se incrusta como SVG en una <figure class="diagrama">: así
//   toma las variables de color del tema activo (src/styles/theme.css). El texto
//   alternativo queda como pie del diagrama.
import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

interface Nodo {
  type: string;
  url?: string;
  alt?: string | null;
  value?: string;
  children?: Nodo[];
}

const PUBLICADAS = /^(internals\/)?[^/]+\.md$/;

function rutaDe(url: string, archivo: string): string | null {
  const [ruta, ancla] = url.split("#");
  const relativa = posix.normalize(posix.join(posix.dirname(archivo), ruta));
  if (!PUBLICADAS.test(relativa)) return null;
  const id = relativa === "README.md" ? "" : `${relativa.replace(/\.md$/, "").toLowerCase()}/`;
  return `/${id}${ancla ? `#${ancla}` : ""}`;
}

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function diagrama(url: string, alt: string, absoluto: string): Nodo {
  const svg = readFileSync(join(dirname(absoluto), url), "utf8");
  // El ancho propio del SVG fija el piso de escala (theme.css) y el tamaño al ampliar.
  const ancho = /width="(\d+)"/.exec(svg)?.[1] ?? "900";
  const pie =
    `<figcaption>${alt ? `<span>${escapar(alt)}</span>` : ""}` +
    `<button type="button" class="diagrama-ampliar">Ampliar</button></figcaption>`;
  return {
    type: "html",
    value: `<figure class="diagrama" style="--dg-ancho: ${ancho}px">${svg}${pie}</figure>`,
  };
}

function recorrer(nodo: Nodo, relativo: string, absoluto: string) {
  if (!nodo.children) return;
  nodo.children = nodo.children.flatMap((hijo) => {
    recorrer(hijo, relativo, absoluto);
    const url = hijo.url ?? "";
    if (hijo.type === "link" && /^[^:]+\.md(#|$)/.test(url)) {
      const ruta = rutaDe(url, relativo);
      return ruta ? [{ ...hijo, url: ruta }] : (hijo.children ?? []);
    }
    if (hijo.type === "image" && /^(\.\.?\/)?diagramas\/[^/]+\.svg$/.test(url)) {
      return [diagrama(url, hijo.alt ?? "", absoluto)];
    }
    return [hijo];
  });
  // Un diagrama solo en su párrafo: la <figure> no puede ir dentro de un <p>.
  nodo.children = nodo.children.flatMap((hijo) =>
    hijo.type === "paragraph" &&
    hijo.children?.length === 1 &&
    hijo.children[0].type === "html" &&
    hijo.children[0].value?.startsWith('<figure class="diagrama">')
      ? hijo.children
      : [hijo],
  );
}

export function remarkDocs() {
  return (arbol: Nodo, archivo: { path: string }) => {
    const relativo = archivo.path.split("/docs/").pop() ?? "";
    recorrer(arbol, relativo, archivo.path);
  };
}
