import { describe, expect, test } from "bun:test";
import { resolvePath } from "./resolve";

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
