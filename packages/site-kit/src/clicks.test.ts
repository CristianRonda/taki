import { describe, expect, test } from "bun:test";
import { areaOf, classifyLink, downloadProps, newDepths, searchResults, sectionSeen } from "./clicks";

const ORIGIN = "https://taki.de-ley.com";
const at = (pathname: string) => ({ origin: ORIGIN, pathname });

describe("areaOf", () => {
  test("cada ruta cae en su parte del sitio", () => {
    expect(areaOf("/")).toBe("landing");
    expect(areaOf("/manual/")).toBe("manual");
    expect(areaOf("/manual/empezar/instalar/")).toBe("manual");
    expect(areaOf("/wiki")).toBe("wiki");
    expect(areaOf("/apoyar/")).toBe("apoyar");
    expect(areaOf("/privacidad/")).toBe("privacidad");
    expect(areaOf("/llms.txt")).toBe("other");
    expect(areaOf("/manualito/")).toBe("other");
  });
});

describe("classifyLink", () => {
  test("cualquier enlace a las descargas del repo es una descarga, también desde el manual", () => {
    expect(classifyLink("https://github.com/CristianRonda/taki/releases/latest", at("/"))).toEqual({ kind: "download" });
    expect(classifyLink("https://github.com/cristianronda/taki/releases", at("/manual/empezar/instalar/"))).toEqual({ kind: "download" });
  });

  test("lo demás del repo es GitHub, con la ruta dentro del repo", () => {
    expect(classifyLink("https://github.com/CristianRonda/taki", at("/"))).toEqual({ kind: "github", target: "/" });
    expect(classifyLink("https://github.com/CristianRonda/taki/blob/main/CONTRIBUTING.md", at("/"))).toEqual({
      kind: "github",
      target: "/blob/main/CONTRIBUTING.md",
    });
  });

  test("otro repo con un nombre parecido no es el de Taki", () => {
    expect(classifyLink("https://github.com/CristianRonda/taki-descargas", at("/"))).toEqual({ kind: "outbound", host: "github.com" });
  });

  test("de afuera solo sale el dominio, nunca la ruta ni lo que va después de «?»", () => {
    expect(classifyLink("https://www.paypal.com/ncp/payment/ABC?nombre=ana", at("/apoyar/"))).toEqual({
      kind: "outbound",
      host: "www.paypal.com",
    });
  });

  test("entre partes del sitio cuenta adónde va; dentro de la misma parte, no", () => {
    expect(classifyLink("/manual/", at("/"))).toEqual({ kind: "link", to: "manual", target: "/manual/" });
    expect(classifyLink("/wiki/", at("/manual/empezar/"))).toEqual({ kind: "link", to: "wiki", target: "/wiki/" });
    expect(classifyLink("/#como-funciona", at("/apoyar/"))).toEqual({ kind: "link", to: "landing", target: "/#como-funciona" });
    expect(classifyLink("/manual/tv/", at("/manual/empezar/"))).toBeNull();
    expect(classifyLink("https://taki.de-ley.com/privacidad/", at("/"))).toEqual({
      kind: "link",
      to: "privacidad",
      target: "/privacidad/",
    });
  });

  test("un salto en la misma página es «section»; el mismo enlace sin #, nada", () => {
    expect(classifyLink("#descargar", at("/"))).toEqual({ kind: "link", to: "section", target: "#descargar" });
    expect(classifyLink("/", at("/"))).toBeNull();
  });

  test("mailto y enlaces raros no cuentan", () => {
    expect(classifyLink("mailto:taki@de-ley.com", at("/"))).toBeNull();
    expect(classifyLink("javascript:void(0)", at("/"))).toBeNull();
  });
});

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

describe("downloadProps", () => {
  test("el hero usa el sistema y la arquitectura del navegador", () => {
    expect(downloadProps({ from: "hero", ua: WIN, version: "0.2.8" })).toEqual({
      os: "windows",
      arch: "x64",
      version: "0.2.8",
      from: "hero",
    });
  });

  test("en la Mac no se sabe la arquitectura", () => {
    expect(downloadProps({ from: "manual", ua: MAC, version: "0.2.8" }).arch).toBe("unknown");
  });

  test("una tarjeta manda su sistema, y la arquitectura solo si es el mismo del navegador", () => {
    expect(downloadProps({ from: "downloads", cardOs: "windows", ua: WIN, version: "1" })).toMatchObject({ os: "windows", arch: "x64" });
    expect(downloadProps({ from: "downloads", cardOs: "linux", ua: WIN, version: "1" })).toMatchObject({ os: "linux", arch: "unknown" });
  });

  test("en el celular, o con una tarjeta rara, el sistema queda «unknown»", () => {
    expect(downloadProps({ from: "hero", ua: IPHONE, version: "1" })).toMatchObject({ os: "unknown", arch: "unknown" });
    expect(downloadProps({ from: "downloads", cardOs: "beos", ua: IPHONE, version: "1" }).os).toBe("unknown");
  });
});

describe("sectionSeen", () => {
  test("una sección baja cuenta con el 40 % a la vista", () => {
    expect(sectionSeen(200, 500, 900)).toBe(true);
    expect(sectionSeen(199, 500, 900)).toBe(false);
  });

  test("una más alta que la pantalla cuenta con el 40 % de la pantalla", () => {
    expect(sectionSeen(360, 4000, 900)).toBe(true);
    expect(sectionSeen(300, 4000, 900)).toBe(false);
  });

  test("sin tamaño no cuenta", () => {
    expect(sectionSeen(0, 0, 900)).toBe(false);
  });
});

describe("newDepths", () => {
  test("manda cada marca una sola vez y las que se saltó de golpe", () => {
    expect(newDepths(0, 1000, 4000, new Set())).toEqual([25]);
    expect(newDepths(1000, 1000, 4000, new Set([25]))).toEqual([50]);
    expect(newDepths(3000, 1000, 4000, new Set([25, 50]))).toEqual([75, 100]);
  });

  test("casi al final ya es 100", () => {
    expect(newDepths(2930, 1000, 4000, new Set([25, 50, 75]))).toEqual([100]);
  });

  test("una página que cabe en la pantalla no cuenta", () => {
    expect(newDepths(0, 1000, 1000, new Set())).toEqual([]);
  });
});

describe("searchResults", () => {
  test("lee el número del inicio del mensaje de Pagefind", () => {
    expect(searchResults("3 resultados para: cola")).toBe(3);
    expect(searchResults("1 resultado para: cola")).toBe(1);
    expect(searchResults("Ningún resultado para: zzz")).toBe(0);
  });

  test("mientras busca no hay número, aunque lo buscado lleve números", () => {
    expect(searchResults("Buscando 2024...")).toBeNull();
    expect(searchResults("")).toBeNull();
  });
});
