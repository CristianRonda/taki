import { expect, test } from "@playwright/test";
import { scrollStory, settle } from "./helpers";

test("la landing dice qué es Taki y lleva a descargar, al manual y a la wiki", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Taki/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByTestId("hero-title")).toBeVisible();
  await expect(page.getByTestId("download")).toHaveAttribute("href", "https://github.com/CristianRonda/taki/releases/latest");

  await page.getByTestId("link-manual").click();
  await expect(page).toHaveURL(/\/manual\/$/);
  await expect(page.locator("h1").first()).toBeVisible();
  // Los enlaces del contenido del manual llevan la ruta /manual/.
  const hrefs = await page.locator(".sl-markdown-content a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) expect(href).toMatch(/^\/manual\//);

  await page.goto("/");
  await page.getByTestId("link-wiki").click();
  await expect(page).toHaveURL(/\/wiki\/$/);
  await expect(page.locator("h1").first()).toBeVisible();
});

for (const [section, name] of [
  ["manual", "del manual"],
  ["wiki", "de la wiki"],
]) {
  test(`la cabecera ${name} lleva de vuelta a la landing`, async ({ page }) => {
    await page.goto(`/${section}/`);
    const home = page.getByTestId("home-link");
    await expect(home).toBeVisible();
    // El href va sin la ruta base de la sección.
    await expect(home).toHaveAttribute("href", "/");
    await home.click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
    await expect(page.getByTestId("hero-title")).toBeAttached();
  });
}

test("una página que no existe muestra el 404 de Taki", async ({ page }) => {
  const res = await page.goto("/no-existe/");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("not-found")).toBeVisible();
  // Que los buscadores no lo guarden, y sin canónica a /404/.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

test("una página que no existe en el manual muestra el 404 del manual", async ({ page }) => {
  const res = await page.goto("/manual/no-existe/");
  expect(res?.status()).toBe(404);
  await expect(page.locator("h1").first()).toBeVisible();
});

test("las rutas sin barra y con .html redirigen como en Cloudflare", async ({ request }) => {
  const manual = await request.get("/manual", { maxRedirects: 0 });
  expect(manual.status()).toBe(307);
  expect(manual.headers()["location"]).toMatch(/\/manual\/$/);
  const wiki = await request.get("/wiki/index.html", { maxRedirects: 0 });
  expect(wiki.status()).toBe(307);
  expect(wiki.headers()["location"]).toMatch(/\/wiki\/$/);
});

test("robots.txt deja pasar a todos y apunta al índice de sitemaps de la raíz", async ({ request }) => {
  const body = await (await request.get("/robots.txt")).text();
  expect(body).toContain("User-agent: *");
  expect(body).toContain("Allow: /");
  expect(body).toMatch(/^Sitemap: .*\/sitemap-index\.xml$/m);
  expect(body.match(/^Sitemap:/gm)).toHaveLength(1);
});

test("el índice de sitemaps une la landing, el manual y la wiki", async ({ request }) => {
  const res = await request.get("/sitemap-index.xml");
  expect(res.status()).toBe(200);
  const locs = [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
  expect(locs).toEqual(["/sitemap-landing.xml", "/manual/sitemap-index.xml", "/wiki/sitemap-index.xml"]);
  for (const path of locs) expect((await request.get(path)).status()).toBe(200);
});

test("la raíz tiene imagen para compartir y datos estructurados de la app", async ({ page, request }) => {
  await page.goto("/");
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(image).toMatch(/^https?:\/\/.+\/og\/taki-og\.png$/);
  expect((await request.get(new URL(image!).pathname)).status()).toBe(200);
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const types = blocks.map((b) => JSON.parse(b)["@type"]);
  expect(types).toContain("SoftwareApplication");
  expect(types).toContain("FAQPage");
});

test("la landing cabe sin scroll de lado", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("«Cómo funciona» marca el paso según el scroll", async ({ page }) => {
  await page.goto("/");
  // Lenis toma el scroll al arrancar la 3D: un scroll antes de eso se pierde.
  await settle(page);
  await expect(page.getByTestId("story-step-0")).toHaveAttribute("data-active", "true");
  await scrollStory(page, 0.5);
  await expect(page.getByTestId("story-step-1")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("story-step-0")).toHaveAttribute("data-active", "false");
  await scrollStory(page, 0.95);
  await expect(page.getByTestId("story-step-2")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("story-step-2")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test.describe("con movimiento reducido", () => {
  test.use({ reducedMotion: "reduce" });

  test("«Cómo funciona» se queda sin 3D y con los pósters quietos", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-enhance", "off");
    await scrollStory(page, 0.5);
    await expect(page.getByTestId("story-step-1")).toHaveAttribute("data-active", "true");
    await expect(page.getByTestId("story-canvas")).toHaveCount(0);
    const tv = page.locator(".css-tv video[data-on=true]");
    await expect(tv).toBeVisible();
    expect(await tv.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  });
});
