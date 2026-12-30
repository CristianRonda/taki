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

// Sin GPU, el primer contexto WebGL de la página (la prueba de boot.ts, antes de poner
// data-enhance) tarda unos 3 s en SwiftShader, y montar la historia 3D otros tantos.
const SOFTWARE_GL_MS = 15_000;

test("bajar toda la página no lanza errores y nunca hay scroll de lado", async ({ page }) => {
  // Son unas 15 pantallas, cada una con el 3D dibujado por la CPU: más que una prueba normal.
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-enhance", /on|off/, { timeout: SOFTWARE_GL_MS });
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
    await expect(page.locator("html")).toHaveAttribute("data-enhance", "on", { timeout: SOFTWARE_GL_MS });
    await scrollStory(page, 0.5);
    // El canvas sale cuando las primeras imágenes ya están en las pantallas (hasta 3 s más).
    await expect(page.getByTestId("story-canvas")).toHaveCount(1, { timeout: SOFTWARE_GL_MS });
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

test("descargas: una tarjeta por sistema, todas a la última versión, con la versión y los requisitos", async ({ page }) => {
  await page.goto("/");
  const sec = page.getByTestId("sec-downloads");
  for (const os of ["mac", "windows", "linux"]) {
    await expect(sec.getByTestId(`download-${os}`).locator("a")).toHaveAttribute(
      "href",
      "https://github.com/CristianRonda/taki/releases/latest",
    );
  }
  await expect(page.getByTestId("downloads-version")).toHaveText(/^Versión \d+\.\d+\.\d+$/);
  await expect(page.getByTestId("link-install")).toHaveAttribute("href", "/manual/empezar/instalar/");
  await expect(sec).toContainText("Los celulares no instalan nada: entran con el QR.");
  await sec.scrollIntoViewIfNeeded();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
});

test.describe("descargas en una Mac", () => {
  test.use({ userAgent: MAC_UA });

  test("se resalta la tarjeta de macOS y solo esa", async ({ page, isMobile }) => {
    test.skip(isMobile, "El perfil del celular ya trae su propio user agent.");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-os", "mac");
    await expect(page.getByTestId("download-mac").locator(".dl-badge")).toBeVisible();
    await expect(page.getByTestId("download-windows").locator(".dl-badge")).toBeHidden();
    await expect(page.getByTestId("download-linux").locator(".dl-badge")).toBeHidden();
  });
});

test("en el celular no se resalta ninguna tarjeta de descargas", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Solo aplica al perfil del celular.");
  await page.goto("/");
  await expect(page.getByTestId("download")).toHaveText("Descargar gratis");
  await expect(page.locator("html")).not.toHaveAttribute("data-os", /./);
  await expect(page.locator("[data-testid=sec-downloads] .dl-badge:visible")).toHaveCount(0);
});

test("código abierto y el pie llevan al repo, a la documentación y a lo legal", async ({ page }) => {
  await page.goto("/");
  const repo = "https://github.com/CristianRonda/taki";
  await expect(page.getByTestId("open-code")).toHaveAttribute("href", repo);
  await expect(page.getByTestId("open-contributing")).toHaveAttribute("href", `${repo}/blob/main/CONTRIBUTING.md`);
  await expect(page.getByTestId("open-roadmap")).toHaveAttribute("href", `${repo}/blob/main/docs/ROADMAP.md`);

  const footer = page.getByTestId("footer");
  await expect(footer).toContainText("es «canción» en kichwa.");
  await expect(footer).toContainText("Hecho en Ecuador con");
  await expect(page.getByTestId("footer-year")).toHaveText(/^20\d\d$/);
  const hrefs = await footer.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(hrefs).toEqual([
    "/",
    `${repo}/releases/latest`,
    "/#como-funciona",
    "/manual/",
    "/wiki/",
    repo,
    `${repo}/blob/main/CONTRIBUTING.md`,
    `${repo}/blob/main/docs/ROADMAP.md`,
    `${repo}/blob/main/LICENSE`,
    `${repo}/blob/main/docs/legal/terminos.md`,
    `${repo}/blob/main/docs/legal/privacidad.md`,
  ]);
  await footer.scrollIntoViewIfNeeded();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
});

test("el 404 también lleva el pie", async ({ page }) => {
  await page.goto("/no-existe/");
  await expect(page.getByTestId("footer")).toBeVisible();
});

test("las preguntas frecuentes se abren con un toque y con el teclado", async ({ page }) => {
  await page.goto("/");
  const faq = page.getByTestId("sec-faq");
  await expect(faq.locator("details")).toHaveCount(9);
  const first = page.getByTestId("faq-0");
  await expect(first).not.toHaveAttribute("open", "");
  await first.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await expect(first.locator(".faq-a")).toContainText("AGPL-3.0");

  const second = page.getByTestId("faq-1");
  await second.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(second).toHaveAttribute("open", "");
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
});

test("en el celular el pie va en dos columnas y cada enlace se toca fácil", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Solo aplica al perfil del celular.");
  await page.goto("/");
  const footer = page.getByTestId("footer");
  await footer.scrollIntoViewIfNeeded();
  const cols = footer.locator(".footer-col");
  const [product, project] = await Promise.all([cols.nth(0).boundingBox(), cols.nth(1).boundingBox()]);
  // Producto y Proyecto lado a lado, a la misma altura.
  expect(Math.abs(product!.y - project!.y)).toBeLessThan(2);
  expect(project!.x).toBeGreaterThan(product!.x + product!.width - 1);
  const heights = await footer.locator(".footer-col a").evaluateAll((as) => as.map((a) => a.getBoundingClientRect().height));
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(40);
});
