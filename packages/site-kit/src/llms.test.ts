import { describe, expect, test } from "bun:test";
import { llmsFullTxt, llmsTxt, type DocSection, type DocSite } from "./llms";

const site: DocSite = {
  title: "Manual de Taki",
  description: "Cómo armar una noche.",
  details: ["Taki es karaoke para la casa."],
  url: "https://taki.de-ley.com/manual/",
  links: [{ label: "Wiki", url: "https://taki.de-ley.com/wiki/llms.txt", description: "por dentro" }],
};
const p = (title: string, slug: string, description?: string) => ({
  title,
  url: `https://taki.de-ley.com/manual/${slug}/`,
  markdownUrl: `https://taki.de-ley.com/manual/${slug}.md`,
  description,
  markdown: `# ${title}\n\nTexto de ${title}.\n`,
});
const sections: DocSection[] = [
  { label: "Empezar", pages: [p("Instalar", "empezar/instalar", "Bajar Taki."), p("Abrir", "empezar/abrir")] },
  { label: "Vacía", pages: [] },
];

describe("llmsTxt", () => {
  const txt = llmsTxt(site, sections);
  test("sigue el formato de llmstxt.org: título, cita, detalles y listas por sección", () => {
    expect(txt.startsWith("# Manual de Taki\n\n> Cómo armar una noche.\n\nTaki es karaoke para la casa.\n\n## Empezar\n")).toBe(true);
    expect(txt).toContain(
      "- [Instalar](https://taki.de-ley.com/manual/empezar/instalar.md): Bajar Taki.\n- [Abrir](https://taki.de-ley.com/manual/empezar/abrir.md)\n",
    );
  });
  test("enlaza el archivo completo y los opcionales, sin secciones vacías", () => {
    expect(txt).toContain("(https://taki.de-ley.com/manual/llms-full.txt)");
    expect(txt).toContain("## Optional\n\n- [Wiki](https://taki.de-ley.com/wiki/llms.txt): por dentro\n");
    expect(txt).not.toContain("Vacía");
  });
});

describe("llmsFullTxt", () => {
  test("une las páginas en orden, cada una con su fuente bajo el título", () => {
    const full = llmsFullTxt(site, sections);
    expect(full.startsWith("# Manual de Taki, completo\n\n> Cómo armar una noche.")).toBe(true);
    expect(full).toContain("# Instalar\n\nFuente: https://taki.de-ley.com/manual/empezar/instalar/\n\nTexto de Instalar.");
    expect(full.indexOf("# Instalar")).toBeLessThan(full.indexOf("# Abrir"));
  });
});
