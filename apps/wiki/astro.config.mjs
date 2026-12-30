// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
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

export default defineConfig({
  site: SITE,
  base: BASE,
  markdown: { remarkPlugins: [remarkDocs], rehypePlugins: [[rehypeBaseLinks, { base: BASE }]] },
  integrations: [
    starlight({
      title: "Taki · wiki técnica",
      description:
        "Cómo funciona Taki por dentro: el camino de una canción, la letra, la sincronía, la voz, el puntaje y las herramientas que usa.",
      defaultLocale: "root",
      locales: { root: { label: "Español", lang: "es" } },
      customCss: ["@fontsource/inter/400.css", "@fontsource/inter/600.css", "@fontsource/space-grotesk/600.css", "./src/styles/theme.css"],
      components: {
        Head: "./src/components/Head.astro",
        ThemeProvider: "./src/components/ThemeProvider.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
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
  ],
});
