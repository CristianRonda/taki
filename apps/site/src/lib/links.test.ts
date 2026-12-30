import { expect, test } from "bun:test";
import { MANUAL_PATH, RELEASES_URL, REPO_URL, WIKI_PATH } from "./links";

test("los enlaces fijos del sitio apuntan al repo de Taki y a las rutas de la documentación", () => {
  expect(REPO_URL).toBe("https://github.com/CristianRonda/taki");
  expect(RELEASES_URL).toBe("https://github.com/CristianRonda/taki/releases/latest");
  expect(MANUAL_PATH).toBe("/manual/");
  expect(WIKI_PATH).toBe("/wiki/");
});
