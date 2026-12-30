// @ts-check
import { defineConfig } from "astro/config";

// La landing de Taki (/). SITE_URL es la URL pública del sitio entero (la misma que usan
// el manual y la wiki); sin ella, la de desarrollo.
export default defineConfig({
  site: process.env.SITE_URL ?? "http://localhost:4330",
  build: { format: "directory" },
});
