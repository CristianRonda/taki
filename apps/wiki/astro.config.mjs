// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { remarkDocs } from "./src/plugins/remark-docs.ts";

// Wiki técnica de Taki (para quien desarrolla). Lee los .md de docs/
// (src/content.config.ts); los diagramas son SVG que genera `bun run wiki:diagramas`
// desde diagramas/*.mjs. Pagefind arma el buscador en el build.
/** @param {string} label @param {string[]} items */
const section = (label, items) => ({ label, items });

export default defineConfig({
  site: "http://localhost:4332",
  markdown: { remarkPlugins: [remarkDocs] },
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
