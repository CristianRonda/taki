import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

// Las páginas viven en docs/ (la raíz del repo), no en src/content/docs: así se leen
// igual desde el editor y desde la wiki.
export const collections = {
  docs: defineCollection({
    loader: glob({
      base: "../../docs",
      pattern: ["*.md", "internals/*.md"],
      generateId: ({ entry }) => (entry === "README.md" ? "index" : entry.replace(/\.md$/, "").toLowerCase()),
    }),
    schema: docsSchema(),
  }),
};
