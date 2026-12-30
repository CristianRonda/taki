import { expect, test, type Page } from "@playwright/test";

// Chromium headless no trae GPU: SwiftShader da WebGL por software para que el 3D monte.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } });

const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Lleva el scroll a una posición exacta; «instant» porque Lenis intercepta el scroll suave.
const scrollToY = (page: Page, y: number) => page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);

// Fracción del recorrido de «Cómo funciona», igual que en site.spec.ts.
async function scrollStory(page: Page, f: number) {
  await page.evaluate((f) => {
    const s = document.querySelector<HTMLElement>("[data-testid=story]")!;
    const top = s.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + (s.offsetHeight - window.innerHeight) * f, behavior: "instant" });
  }, f);
}

test("bajar toda la página no lanza errores y nunca hay scroll de lado", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-enhance", /on|off/);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);

  const total = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const step = await page.evaluate(() => window.innerHeight * 0.6);
  for (let y = 0; y <= total; y += step) {
    await scrollToY(page, y);
    await page.waitForTimeout(60);
  }
  await scrollToY(page, 1e6);
  await page.waitForTimeout(200);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);

  // Y de vuelta hacia arriba, que es donde el logo se vuelve a armar.
  await scrollToY(page, 0);
  await page.waitForTimeout(200);
  expect(errors).toEqual([]);
});

test("en medio de «Cómo funciona» tampoco hay scroll de lado", async ({ page }) => {
  await page.goto("/");
  await scrollStory(page, 0.5);
  await expect(page.getByTestId("story-step-1")).toHaveAttribute("data-active", "true");
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
});

test.describe("en una Mac", () => {
  test.use({ userAgent: MAC_UA });

  test("el botón de descarga dice «Descargar para Mac»", async ({ page, isMobile }) => {
    test.skip(isMobile, "El perfil del celular ya trae su propio user agent.");
    await page.goto("/");
    await expect(page.getByTestId("download")).toHaveText("Descargar para Mac");
  });
});

test("en el celular el botón de descarga se queda en «Descargar gratis»", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Solo aplica al perfil del celular.");
  await page.goto("/");
  await expect(page.getByTestId("download")).toHaveText("Descargar gratis");
});

test.describe("escritorio con WebGL", () => {
  test("la historia monta el canvas 3D", async ({ page, isMobile }) => {
    test.skip(isMobile, "El 3D de escritorio se prueba solo en el proyecto de escritorio.");
    await page.goto("/");
    const webgl = await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")));
    test.skip(!webgl, "Este Chromium headless no tiene WebGL, así que no hay canvas 3D que revisar.");
    await scrollStory(page, 0.5);
    await expect(page.getByTestId("story-canvas")).toHaveCount(1);
  });
});

test("lo que hace, los modos y la privacidad están, y sus enlaces van al manual", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("sec-features").locator(".card")).toHaveCount(4);
  const modes = page.getByTestId("sec-modes").locator("a");
  await expect(modes).toHaveCount(3);
  expect(await modes.evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual([
    "/manual/modos/karaoke-libre/",
    "/manual/modos/equipos/",
    "/manual/modos/trivia/",
  ]);
  await expect(page.getByTestId("link-privacy")).toHaveAttribute("href", "/manual/ayuda/privacidad/");
  // La sección de privacidad tiene que decir que sí se manda un registro de uso anónimo.
  await expect(page.getByTestId("sec-privacy")).toContainText("registro de uso anónimo");
  await page.getByTestId("sec-privacy").scrollIntoViewIfNeeded();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
});
