// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { rehypeBaseLinks } from "@taki/site-kit/rehype-base-links";
import { rehypeGlossary } from "./src/plugins/rehype-glossary.ts";

// Manual de usuario de Taki. Sitio estático con su buscador: Pagefind arma el
// índice al hacer el build y busca en el navegador, sin servicios ni internet.
// Cada página suma `keywords` (lo que la gente escribe para buscarla) al índice:
// ver src/components/PageTitle.astro. Las capturas salen de
// apps/web/manual-captures (Playwright contra el modo demo), no a mano.
/** @param {string} label @param {string} directory */
const section = (label, directory) => ({ label, autogenerate: { directory } });

// El manual se publica en /manual/ del sitio de Taki (scripts/build-site.sh). SITE_URL es
// la URL pública del sitio entero; sin ella, la de desarrollo.
const BASE = "/manual";
const SITE = process.env.SITE_URL ?? "http://localhost:4330";

export default defineConfig({
  site: SITE,
  base: BASE,
  // Los términos del glosario muestran su definición sin salir de la página.
  markdown: { rehypePlugins: [rehypeGlossary, [rehypeBaseLinks, { base: BASE }]] },
  integrations: [
    starlight({
      title: "Manual de Taki",
      description: "Cómo armar una noche de karaoke con Taki: la compu, la TV, los celulares, los modos de juego y la biblioteca.",
      defaultLocale: "root",
      locales: { root: { label: "Español", lang: "es" } },
      customCss: ["@fontsource/inter/400.css", "@fontsource/inter/600.css", "@fontsource/space-grotesk/700.css", "./src/styles/theme.css"],
      components: {
        PageTitle: "./src/components/PageTitle.astro",
        ThemeProvider: "./src/components/ThemeProvider.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
      },
      lastUpdated: false,
      pagination: true,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      sidebar: [
        section("Empezar", "empezar"),
        section("En el celular", "celular"),
        section("El anfitrión", "anfitrion"),
        section("La TV", "tv"),
        section("Modos de juego", "modos"),
        section("La biblioteca", "biblioteca"),
        section("Ayuda", "ayuda"),
      ],
    }),
  ],
});
