import { describe, expect, test } from "bun:test";
import { findBrokenLinks, internalLinks, markdownLinks } from "./links";

describe("internalLinks", () => {
  test("saca href y src internos, sin los externos ni las anclas solas", () => {
    const html = `<a href="/manual/">M</a><img src="/_astro/x.png"><a href="https://github.com">G</a>
      <a href="#top">T</a><a href="mailto:taki@de-ley.com">C</a><link href="/_astro/a.css" rel="stylesheet">
      <a href="//cdn.example.com/x">X</a><a href='/wiki/'>W</a>`;
    expect(internalLinks(html).sort()).toEqual(["/_astro/a.css", "/_astro/x.png", "/manual/", "/wiki/"]);
  });
});

describe("findBrokenLinks", () => {
  test("avisa solo de los enlaces que no llevan a ningún archivo", () => {
    const files = new Set(["index.html", "manual/index.html"]);
    const pages = new Map([
      ["index.html", `<a href="/manual/">ok</a><a href="/celular/agregar/">roto</a>`],
      ["manual/index.html", `<a href="/">ok</a>`],
    ]);
    expect(findBrokenLinks(pages, (f) => files.has(f))).toEqual([{ page: "index.html", link: "/celular/agregar/" }]);
  });
});

describe("markdownLinks", () => {
  const site = "https://taki.de-ley.com";
  test("saca los enlaces y las imágenes al mismo sitio, como ruta", () => {
    const md = `[Instalar](https://taki.de-ley.com/manual/empezar/instalar/) ![Doctor](https://taki.de-ley.com/manual/_astro/a.webp "Doctor")
      [Atajos](/manual/tv/atajos/) <https://taki.de-ley.com/llms.txt> [Ancla](https://taki.de-ley.com/manual/#arriba)`;
    expect(markdownLinks(md, site).sort()).toEqual([
      "/llms.txt",
      "/manual/",
      "/manual/_astro/a.webp",
      "/manual/empezar/instalar/",
      "/manual/tv/atajos/",
    ]);
  });
  test("no cuenta otros sitios, ni otro puerto, ni las anclas solas", () => {
    const md = `[GitHub](https://github.com/CristianRonda/taki) [Local](http://localhost:4332/wiki/) [x](#arriba) [y](//cdn.example.com/x)`;
    expect(markdownLinks(md, "http://localhost:4330")).toEqual([]);
  });
});

describe("findBrokenLinks con Markdown", () => {
  test("revisa los .md y .txt con sus enlaces absolutos", () => {
    const files = new Set(["index.html", "manual/index.md"]);
    const pages = new Map([
      ["llms.txt", "- [Manual](https://taki.de-ley.com/manual/index.md)\n- [Roto](https://taki.de-ley.com/manual/no-existe.md)"],
    ]);
    expect(findBrokenLinks(pages, (f) => files.has(f), "https://taki.de-ley.com")).toEqual([
      { page: "llms.txt", link: "/manual/no-existe.md" },
    ]);
  });
});
