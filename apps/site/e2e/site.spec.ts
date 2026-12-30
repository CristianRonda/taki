import { expect, test } from "@playwright/test";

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

test("una página que no existe muestra el 404 de Taki", async ({ page }) => {
  const res = await page.goto("/no-existe/");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("not-found")).toBeVisible();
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

test("robots.txt deja pasar a todos y apunta a los sitemaps", async ({ request }) => {
  const body = await (await request.get("/robots.txt")).text();
  expect(body).toContain("User-agent: *");
  expect(body).toContain("Allow: /");
  expect(body).toMatch(/Sitemap: .*\/manual\/sitemap-index\.xml/);
  expect(body).toMatch(/Sitemap: .*\/wiki\/sitemap-index\.xml/);
  for (const path of ["/manual/sitemap-index.xml", "/wiki/sitemap-index.xml"]) {
    expect((await request.get(path)).status()).toBe(200);
  }
});

test("la landing cabe sin scroll de lado", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
