// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { aiDocs } from "@taki/site-kit/astro-ai-docs";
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
const TITLE = "Manual de Taki";
const DESCRIPTION = "Cómo armar una noche de karaoke con Taki: la compu, la TV, los celulares, los modos de juego y la biblioteca.";

export default defineConfig({
  site: SITE,
  base: BASE,
  // Los términos del glosario muestran su definición sin salir de la página.
  markdown: { rehypePlugins: [rehypeGlossary, [rehypeBaseLinks, { base: BASE }]] },
  integrations: [
    starlight({
      title: TITLE,
      description: DESCRIPTION,
      defaultLocale: "root",
      locales: { root: { label: "Español", lang: "es" } },
      customCss: ["@fontsource/inter/400.css", "@fontsource/inter/600.css", "@fontsource/space-grotesk/700.css", "./src/styles/theme.css"],
      components: {
        PageTitle: "./src/components/PageTitle.astro",
        ThemeProvider: "./src/components/ThemeProvider.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
        Hero: "./src/components/Hero.astro",
        Footer: "./src/components/Footer.astro",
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
    // Para agentes de IA: al lado de cada página su .md (el que copia «Copiar para IA»), más
    // llms.txt y llms-full.txt (packages/site-kit/src/astro-ai-docs.ts).
    aiDocs({
      title: TITLE,
      description: DESCRIPTION,
      details: [
        "Taki es un karaoke para la casa: la compu se conecta a la TV y hace de servidor en la WiFi, y los invitados entran desde el celular con un QR.",
        "Este manual es para quien arma la noche y para los invitados; está en español. Cada página tiene su versión en Markdown: cambia la barra final de la dirección por `.md` (por ejemplo `/manual/empezar/instalar.md`).",
      ],
      links: [{ label: "Wiki técnica de Taki", url: new URL("/wiki/llms.txt", SITE).href, description: "cómo funciona Taki por dentro" }],
    }),
  ],
});
