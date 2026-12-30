import { expect, test } from "bun:test";
import { landingLlmsTxt } from "./llms";

const txt = landingLlmsTxt(new URL("https://taki.de-ley.com"));

test("el llms.txt de la landing sigue el formato de llmstxt.org", () => {
  expect(txt.startsWith("# Taki\n\n> Karaoke")).toBe(true);
  expect(txt).toMatch(/\n## Empezar\n\n- \[/);
});

test("lleva los enlaces clave con la URL absoluta del sitio", () => {
  for (const url of [
    "https://taki.de-ley.com/#descargar",
    "https://taki.de-ley.com/manual/",
    "https://taki.de-ley.com/wiki/",
    "https://taki.de-ley.com/manual/empezar/instalar.md",
    "https://taki.de-ley.com/manual/llms.txt",
    "https://taki.de-ley.com/manual/llms-full.txt",
    "https://taki.de-ley.com/wiki/llms.txt",
    "https://taki.de-ley.com/wiki/llms-full.txt",
    "https://taki.de-ley.com/llms-full.txt",
    "https://github.com/CristianRonda/taki",
    "https://github.com/CristianRonda/taki/blob/main/LICENSE",
    "https://github.com/CristianRonda/taki/blob/main/docs/legal/privacidad.md",
  ])
    expect(txt).toContain(`](${url})`);
});

test("no tiene enlaces relativos", () => {
  for (const m of txt.matchAll(/\]\(([^)]+)\)/g)) expect(m[1]).toMatch(/^https?:\/\//);
});
