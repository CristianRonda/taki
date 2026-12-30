import { describe, expect, test } from "bun:test";
import { rehypeBaseLinks, withBase } from "./rehype-base-links";

describe("withBase", () => {
  test("pone la base a las rutas que empiezan con /", () => {
    expect(withBase("/celular/agregar/", "/manual")).toBe("/manual/celular/agregar/");
    expect(withBase("/empezar/ser-el-anfitrion/#armar-la-noche", "/manual")).toBe("/manual/empezar/ser-el-anfitrion/#armar-la-noche");
    expect(withBase("/", "/wiki")).toBe("/wiki/");
  });
  test("no toca lo que ya tiene la base, lo externo ni lo relativo", () => {
    expect(withBase("/manual/tv/atajos/", "/manual")).toBe("/manual/tv/atajos/");
    expect(withBase("/manual", "/manual")).toBe("/manual");
    expect(withBase("//cdn.example.com/x.js", "/manual")).toBe("//cdn.example.com/x.js");
    expect(withBase("https://github.com/CristianRonda/taki", "/manual")).toBe("https://github.com/CristianRonda/taki");
    expect(withBase("#arriba", "/manual")).toBe("#arriba");
    expect(withBase("../otra/", "/manual")).toBe("../otra/");
    expect(withBase("mailto:taki@de-ley.com", "/manual")).toBe("mailto:taki@de-ley.com");
  });
  test("una base vacía o con / al final funciona igual", () => {
    expect(withBase("/x/", "")).toBe("/x/");
    expect(withBase("/x/", "/wiki/")).toBe("/wiki/x/");
  });
  test("no confunde una ruta que solo empieza parecido a la base", () => {
    expect(withBase("/manualidades/", "/manual")).toBe("/manual/manualidades/");
  });
});

describe("rehypeBaseLinks", () => {
  test("cambia href y src de todo el árbol", () => {
    const tree = {
      type: "root",
      children: [
        { type: "element", tagName: "a", properties: { href: "/tv/atajos/" }, children: [] },
        {
          type: "element",
          tagName: "p",
          properties: {},
          children: [{ type: "element", tagName: "img", properties: { src: "/captura.png" }, children: [] }],
        },
        { type: "element", tagName: "a", properties: { href: "https://example.com" }, children: [] },
      ],
    };
    rehypeBaseLinks({ base: "/manual" })(tree);
    const [a, p, ext] = tree.children as { properties: Record<string, string>; children: { properties: Record<string, string> }[] }[];
    expect(a.properties.href).toBe("/manual/tv/atajos/");
    expect(p.children[0].properties.src).toBe("/manual/captura.png");
    expect(ext.properties.href).toBe("https://example.com");
  });
});
