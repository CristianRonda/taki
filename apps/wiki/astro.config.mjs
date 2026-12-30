// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { aiDocs } from "@taki/site-kit/astro-ai-docs";
import { rehypeBaseLinks } from "@taki/site-kit/rehype-base-links";
import { remarkDocs } from "./src/plugins/remark-docs.ts";

// Wiki técnica de Taki (para quien desarrolla). Lee los .md de docs/
// (src/content.config.ts); los diagramas son SVG que genera `bun run wiki:diagramas`
// desde diagramas/*.mjs. Pagefind arma el buscador en el build.
/** @param {string} label @param {string[]} items */
const section = (label, items) => ({ label, items });

// La wiki se publica en /wiki/ del sitio de Taki (scripts/build-site.sh).
const BASE = "/wiki";
const SITE = process.env.SITE_URL ?? "http://localhost:4330";
const TITLE = "Taki · wiki técnica";
const DESCRIPTION =
  "Cómo funciona Taki por dentro: el camino de una canción, la letra, la sincronía, la voz, el puntaje y las herramientas que usa.";

export default defineConfig({
  site: SITE,
  base: BASE,
  markdown: { remarkPlugins: [remarkDocs], rehypePlugins: [[rehypeBaseLinks, { base: BASE }]] },
  integrations: [
    starlight({
      title: TITLE,
      description: DESCRIPTION,
      defaultLocale: "root",
      locales: { root: { label: "Español", lang: "es" } },
      customCss: ["@fontsource/inter/400.css", "@fontsource/inter/600.css", "@fontsource/space-grotesk/600.css", "./src/styles/theme.css"],
      components: {
        Head: "./src/components/Head.astro",
        ThemeProvider: "./src/components/ThemeProvider.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
        PageTitle: "./src/components/PageTitle.astro",
        Footer: "./src/components/Footer.astro",
      },
      lastUpdated: false,
      pagination: false,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      sidebar: [
        section("Taki", ["index", "how-it-works", "architecture", "internals/tools"]),
        section("El camino de una canción", ["internals/song-pipeline", "internals/identification", "internals/audio"]),
        section("La letra", ["internals/lyrics", "internals/lyrics-sync", "internals/voices"]),
        section("Cantar", ["internals/voice-score", "internals/realtime"]),
        section("Modos", ["modo-equipos", "modo-trivia", "repertorio"]),
        section("Operación", ["debugging", "manual", "roadmap"]),
      ],
    }),
    // Para agentes de IA: al lado de cada página su .md (el que copia «Copiar para IA»), más
    // llms.txt y llms-full.txt (packages/site-kit/src/astro-ai-docs.ts).
    aiDocs({
      title: TITLE,
      description: DESCRIPTION,
      details: [
        "Taki es un karaoke para la casa, de código abierto (AGPL-3.0): un servidor en Rust (axum) que corre en la compu, una web en React para la TV y los celulares, y una app de escritorio con Tauri.",
        "Esta wiki, en español, es para quien desarrolla: cuenta el camino de una canción, la letra, la sincronía, la voz y el puntaje. Cada página tiene su versión en Markdown: cambia la barra final de la dirección por `.md` (por ejemplo `/wiki/architecture.md`).",
      ],
      links: [{ label: "Manual de Taki", url: new URL("/manual/llms.txt", SITE).href, description: "cómo se usa Taki, paso a paso" }],
    }),
  ],
});
