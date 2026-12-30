import { expect, test } from "bun:test";
import {
  CONTRIBUTING_URL,
  INSTALL_PATH,
  LICENSE_URL,
  MANUAL_PATH,
  PRIVACY_URL,
  RELEASES_URL,
  REPO_URL,
  ROADMAP_URL,
  TERMS_URL,
  WIKI_PATH,
} from "./links";

test("los enlaces fijos del sitio apuntan al repo de Taki y a las rutas de la documentación", () => {
  expect(REPO_URL).toBe("https://github.com/CristianRonda/taki");
  expect(RELEASES_URL).toBe("https://github.com/CristianRonda/taki/releases/latest");
  expect(MANUAL_PATH).toBe("/manual/");
  expect(WIKI_PATH).toBe("/wiki/");
  expect(INSTALL_PATH).toBe("/manual/empezar/instalar/");
});

test("los enlaces del proyecto y los legales viven en el repo de Taki", () => {
  for (const url of [CONTRIBUTING_URL, ROADMAP_URL, LICENSE_URL, TERMS_URL, PRIVACY_URL]) {
    expect(url.startsWith(`${REPO_URL}/`)).toBe(true);
  }
  expect(TERMS_URL).toBe(`${REPO_URL}/blob/main/docs/legal/terminos.md`);
  expect(PRIVACY_URL).toBe(`${REPO_URL}/blob/main/docs/legal/privacidad.md`);
});
