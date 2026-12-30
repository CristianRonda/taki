import { describe, expect, test } from "bun:test";
import { resolvePath, serve } from "./resolve";

const files = new Set([
  "index.html",
  "404.html",
  "manual/index.html",
  "manual/empezar/instalar/index.html",
  "como-funciona.html",
  "_astro/a.css",
  "robots.txt",
]);
const has = (f: string) => files.has(f);

describe("resolvePath", () => {
  test("una carpeta sirve su index.html, con o sin / al final", () => {
    expect(resolvePath("/", has)).toBe("index.html");
    expect(resolvePath("/manual/", has)).toBe("manual/index.html");
    expect(resolvePath("/manual", has)).toBe("manual/index.html");
    expect(resolvePath("/manual/empezar/instalar/", has)).toBe("manual/empezar/instalar/index.html");
  });
  test("un archivo se sirve tal cual, y sin .html también", () => {
    expect(resolvePath("/_astro/a.css", has)).toBe("_astro/a.css");
    expect(resolvePath("/robots.txt", has)).toBe("robots.txt");
    expect(resolvePath("/como-funciona.html", has)).toBe("como-funciona.html");
    expect(resolvePath("/como-funciona", has)).toBe("como-funciona.html");
  });
  test("lo que no existe da null", () => {
    expect(resolvePath("/no-existe/", has)).toBeNull();
    expect(resolvePath("/manual/empezar/", has)).toBeNull();
  });
  test("ignora el ancla y la consulta, y decodifica la ruta", () => {
    expect(resolvePath("/manual/#arriba", has)).toBe("manual/index.html");
    expect(resolvePath("/robots.txt?v=1", has)).toBe("robots.txt");
    expect(resolvePath("/como%2Dfunciona.html", has)).toBe("como-funciona.html");
  });
  test("no deja salir de la raíz", () => {
    expect(resolvePath("/../etc/passwd", has)).toBeNull();
  });
});

describe("serve", () => {
  const withManual404 = (f: string) => has(f) || f === "manual/404.html";
  test("sirve el archivo exacto y los index con barra", () => {
    expect(serve("/robots.txt", has)).toEqual({ kind: "file", file: "robots.txt" });
    expect(serve("/_astro/a.css", has)).toEqual({ kind: "file", file: "_astro/a.css" });
    expect(serve("/", has)).toEqual({ kind: "file", file: "index.html" });
    expect(serve("/manual/", has)).toEqual({ kind: "file", file: "manual/index.html" });
  });
  test("una carpeta sin barra redirige a la carpeta con barra", () => {
    expect(serve("/manual", has)).toEqual({ kind: "redirect", location: "/manual/" });
  });
  test("x sirve x.html, y x/ con solo x.html redirige a x", () => {
    expect(serve("/como-funciona", has)).toEqual({ kind: "file", file: "como-funciona.html" });
    expect(serve("/como-funciona/", has)).toEqual({ kind: "redirect", location: "/como-funciona" });
  });
  test("x.html y x/index.html redirigen a su forma limpia", () => {
    expect(serve("/como-funciona.html", has)).toEqual({ kind: "redirect", location: "/como-funciona" });
    expect(serve("/manual/index.html", has)).toEqual({ kind: "redirect", location: "/manual/" });
    expect(serve("/index.html", has)).toEqual({ kind: "redirect", location: "/" });
  });
  test("la consulta se conserva en la redirección y el ancla se descarta", () => {
    expect(serve("/manual?a=1", has)).toEqual({ kind: "redirect", location: "/manual/?a=1" });
    expect(serve("/manual?a=1#arriba", has)).toEqual({ kind: "redirect", location: "/manual/?a=1" });
    expect(serve("/robots.txt?v=1", has)).toEqual({ kind: "file", file: "robots.txt" });
  });
  test("lo que no existe da el 404.html más cercano", () => {
    expect(serve("/no-existe/", has)).toEqual({ kind: "not-found", file: "404.html" });
    expect(serve("/manual/no-existe/", has)).toEqual({ kind: "not-found", file: "404.html" });
    expect(serve("/manual/no-existe/", withManual404)).toEqual({ kind: "not-found", file: "manual/404.html" });
    expect(serve("/manual/no-existe", withManual404)).toEqual({ kind: "not-found", file: "manual/404.html" });
    expect(serve("/otro/no-existe/", withManual404)).toEqual({ kind: "not-found", file: "404.html" });
  });
  test("sin ningún 404.html el archivo es null", () => {
    expect(serve("/no-existe/", (f) => f === "index.html")).toEqual({ kind: "not-found", file: null });
  });
  test("no deja salir de la raíz", () => {
    expect(serve("/../etc/passwd", has)).toEqual({ kind: "not-found", file: "404.html" });
  });
});
