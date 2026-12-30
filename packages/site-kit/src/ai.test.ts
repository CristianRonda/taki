import { describe, expect, test } from "bun:test";
import { chatPrompt, chatUrl, markdownFile, markdownPath } from "./ai";

describe("chatUrl", () => {
  const page = "https://taki.de-ley.com/manual/empezar/instalar/";
  test("abre cada chat con el prompt y la URL de la página", () => {
    for (const [chat, prefix] of [
      ["chatgpt", "https://chatgpt.com/?q="],
      ["claude", "https://claude.ai/new?q="],
    ] as const) {
      const url = chatUrl(chat, page);
      expect(url.startsWith(prefix)).toBe(true);
      expect(decodeURIComponent(url.slice(prefix.length))).toBe(chatPrompt(page));
    }
  });
  test("el prompt va en español y termina con la URL", () => {
    expect(chatPrompt(page)).toMatch(/^Lee esta página de la documentación de Taki/);
    expect(chatPrompt(page).endsWith(page)).toBe(true);
  });
  test("la URL va codificada entera (& y # no cortan el prompt)", () => {
    const url = chatUrl("claude", "https://x.com/a/?b=1&c=2#d");
    expect(url).not.toContain("&c=");
    expect(url).not.toContain("#d");
  });
});

describe("markdownPath", () => {
  test("cambia la barra final por .md", () => {
    expect(markdownPath("/manual/empezar/instalar/", "/manual")).toBe("/manual/empezar/instalar.md");
    expect(markdownPath("/wiki/internals/lyrics/", "/wiki/")).toBe("/wiki/internals/lyrics.md");
  });
  test("la portada queda dentro de su carpeta", () => {
    expect(markdownPath("/manual/", "/manual")).toBe("/manual/index.md");
    expect(markdownPath("/manual", "/manual/")).toBe("/manual/index.md");
    expect(markdownPath("/", "/")).toBe("/index.md");
  });
  test("ignora la consulta, el ancla y el .html", () => {
    expect(markdownPath("/manual/tv/atajos/?x=1#arriba", "/manual")).toBe("/manual/tv/atajos.md");
    expect(markdownPath("/manual/tv/atajos/index.html", "/manual")).toBe("/manual/tv/atajos.md");
  });
});

describe("markdownFile", () => {
  test("cada index.html tiene su .md al lado de la carpeta", () => {
    expect(markdownFile("index.html")).toBe("index.md");
    expect(markdownFile("empezar/instalar/index.html")).toBe("empezar/instalar.md");
  });
  test("lo que no es una página no lleva .md", () => {
    expect(markdownFile("404.html")).toBeNull();
    expect(markdownFile("pagefind/x.html")).toBeNull();
  });
});
