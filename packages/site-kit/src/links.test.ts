import { describe, expect, test } from "bun:test";
import { findBrokenLinks, internalLinks } from "./links";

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
