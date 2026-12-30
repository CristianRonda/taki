import { describe, expect, test } from "bun:test";
import { convertPage, htmlToPageMarkdown, sidebarSections } from "./page-markdown";

const URL_ = "https://taki.de-ley.com/manual/empezar/instalar/";
const page = (body: string, head = "") => `<!doctype html><html><head><title>X | Manual</title>${head}</head><body>
  <main><h1 id="_top">Instalar Taki</h1><p class="sr-only">palabras clave</p>
  <div class="sl-markdown-content">${body}</div></main></body></html>`;

describe("htmlToPageMarkdown", () => {
  test("empieza con el título y sigue con el contenido", () => {
    const md = htmlToPageMarkdown(page("<p>Hola <strong>mundo</strong>.</p>"), URL_)!;
    expect(md).toBe("# Instalar Taki\n\nHola **mundo**.\n");
  });
  test("pone la descripción propia, pero no la general del sitio", () => {
    const head = '<meta name="description" content="Bajar el instalador.">';
    expect(htmlToPageMarkdown(page("<p>x</p>", head), URL_)).toContain("> Bajar el instalador.");
    expect(htmlToPageMarkdown(page("<p>x</p>", head), URL_, { siteDescription: "Bajar el instalador." })).not.toContain(">");
  });
  test("vuelve absolutos los enlaces y las imágenes", () => {
    const md = htmlToPageMarkdown(
      page(
        '<p><a href="/manual/tv/atajos/">Atajos</a> <a href="#mac">Mac</a> <a href="../abrir-taki/">Abrir</a> <img src="/manual/_astro/a.webp" alt="El Doctor" srcset="/x.webp 2x"></p>',
      ),
      URL_,
    )!;
    expect(md).toContain("[Atajos](https://taki.de-ley.com/manual/tv/atajos/)");
    expect(md).toContain("[Mac](https://taki.de-ley.com/manual/empezar/instalar/#mac)");
    expect(md).toContain("[Abrir](https://taki.de-ley.com/manual/empezar/abrir-taki/)");
    expect(md).toContain("![El Doctor](https://taki.de-ley.com/manual/_astro/a.webp)");
  });
  test("no deja los enlaces de los títulos, el glosario emergente ni el texto oculto", () => {
    const md = htmlToPageMarkdown(
      page(`<div class="sl-heading-wrapper level-h2"><h2 id="mac">Mac</h2><a class="sl-anchor-link" href="#mac"><svg></svg><span class="sr-only">Sección titulada «Mac»</span></a></div>
        <p>La <span class="glosario" tabindex="0">sala<span class="glosario-def" role="tooltip"><strong>Sala</strong> · La noche abierta.</span></span> abre.</p>`),
      URL_,
    )!;
    expect(md).toBe("# Instalar Taki\n\n## Mac\n\nLa sala abre.\n");
  });
  test("los avisos quedan como cita con su título", () => {
    const md = htmlToPageMarkdown(
      page(`<aside class="starlight-aside starlight-aside--note"><p class="starlight-aside__title"><svg class="starlight-aside__icon"></svg>Dónde</p>
        <div class="starlight-aside__content"><p>En la compu.</p></div></aside>`),
      URL_,
    )!;
    expect(md).toContain("> **Dónde**\n>\n> En la compu.");
  });
  test("un diagrama queda como una línea con su pie", () => {
    const md = htmlToPageMarkdown(
      page(`<figure class="diagrama"><svg role="img"><title>Quién hace qué</title><text>TV</text></svg>
        <figcaption><span>Quién hace qué</span><button>Ampliar</button></figcaption></figure>`),
      URL_,
    )!;
    expect(md).toBe("# Instalar Taki\n\n_Diagrama: Quién hace qué_\n");
  });
  test("el código lleva su lenguaje y sin el botón de copiar", () => {
    const md = htmlToPageMarkdown(
      page(
        `<div class="expressive-code"><figure><pre data-language="sh"><code><div class="ec-line">bun test</div></code></pre><button class="copy">Copiar</button></figure></div>`,
      ),
      URL_,
    )!;
    expect(md).toContain("```sh\nbun test\n```");
    expect(md).not.toContain("Copiar");
  });
  test("las tarjetas llevan su título como subtítulo", () => {
    const md = htmlToPageMarkdown(
      page(`<article class="card"><p class="title"><span>1. Abres Taki</span></p><div class="body"><p>El Doctor.</p></div></article>`),
      URL_,
    )!;
    expect(md).toContain("### 1. Abres Taki\n\nEl Doctor.");
  });
  test("en una portada con hero toma su título y su bajada", () => {
    const html = `<html><body><div class="hero"><h1 id="_top">Manual de Taki</h1><div class="tagline">Todo para la noche.</div></div>
      <div class="sl-markdown-content"><h2>Cómo leer</h2></div></body></html>`;
    expect(convertPage(html, "https://taki.de-ley.com/manual/")!.markdown).toBe(
      "# Manual de Taki\n\nTodo para la noche.\n\n## Cómo leer\n",
    );
  });
  test("una página sin contenido de Starlight no da Markdown", () => {
    expect(htmlToPageMarkdown("<html><body><h1>404</h1></body></html>", URL_)).toBeNull();
  });
});

describe("sidebarSections", () => {
  test("lee los grupos del menú en orden, y los enlaces sueltos sin grupo", () => {
    const html = `<nav><ul class="top-level">
      <li><a href="/wiki/"><span>Inicio</span></a></li>
      <li><details><summary><span class="group-label"><span class="large">Empezar</span></span></summary>
        <ul><li><a href="/manual/a/"><span>A</span></a></li><li><a href="/manual/b/"><span>B</span></a></li></ul></details></li>
    </ul></nav>`;
    expect(sidebarSections(html)).toEqual([
      { label: "", links: [{ title: "Inicio", path: "/wiki/" }] },
      {
        label: "Empezar",
        links: [
          { title: "A", path: "/manual/a/" },
          { title: "B", path: "/manual/b/" },
        ],
      },
    ]);
  });
  test("sin menú, nada", () => {
    expect(sidebarSections("<html></html>")).toEqual([]);
  });
});
