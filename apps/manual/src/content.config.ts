import { defineCollection, z } from "astro:content";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      // Lo que la gente escribe para encontrar la página aunque no esté en el texto
      // («olvidé mi clave», «no me deja», «borrar persona»): entra al buscador.
      extend: z.object({ keywords: z.array(z.coerce.string()).optional() }),
    }),
  }),
};
