// Starlight pone la ruta base (/manual, /wiki) en su menú y su buscador, pero no en
// los enlaces que escribimos en Markdown (`[Agregar](/celular/agregar/)`): este plugin
// se la agrega a todo href y src que empiece con una sola /.

interface Element {
  type: "element";
  tagName: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}
type Node = Element | { type: string; children?: Node[] };

export function withBase(url: string, base: string): string {
  const root = base.replace(/\/+$/, "");
  if (!root || !url.startsWith("/") || url.startsWith("//")) return url;
  if (url === root || (/^[/#?]/.test(url.slice(root.length)) && url.startsWith(root))) return url;
  return `${root}${url}`;
}

export function rehypeBaseLinks(options: { base: string }) {
  const visit = (node: Node) => {
    if (node.type === "element") {
      const props = (node as Element).properties;
      for (const attr of ["href", "src"]) {
        const value = props?.[attr];
        if (props && typeof value === "string") props[attr] = withBase(value, options.base);
      }
    }
    node.children?.forEach(visit);
  };
  return (tree: Node) => visit(tree);
}
