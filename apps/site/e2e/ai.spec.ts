import { expect, test } from "@playwright/test";
import { overflowOf } from "./helpers";

// Lo que el sitio ofrece a los agentes de IA: llms.txt, el .md de cada página y el botón
// «Copiar para IA» del manual y de la wiki.
const PAGE = "/manual/empezar/instalar/";
const MD = "/manual/empezar/instalar.md";

test("los llms.txt y llms-full.txt responden con contenido", async ({ request }) => {
  for (const path of [
    "/llms.txt",
    "/llms-full.txt",
    "/manual/llms.txt",
    "/manual/llms-full.txt",
    "/wiki/llms.txt",
    "/wiki/llms-full.txt",
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    const text = await res.text();
    expect(text.startsWith("# "), path).toBe(true);
    expect(text.length, path).toBeGreaterThan(500);
  }
  const root = await (await request.get("/llms.txt")).text();
  expect(root).toContain("/manual/llms-full.txt");
  expect(root).toContain("/wiki/llms.txt");
  const full = await (await request.get("/llms-full.txt")).text();
  expect(full).toContain("# Parte 1: el manual de usuario");
  expect(full).toContain("# Parte 2: la wiki técnica");
});

test("cada página del manual tiene su .md limpio, que empieza con el título", async ({ request }) => {
  const res = await request.get(MD);
  expect(res.status()).toBe(200);
  const md = await res.text();
  expect(md.startsWith("# Instalar Taki\n")).toBe(true);
  expect(md).not.toMatch(/<\/?(div|span|svg|aside)\b/);
  expect(md).not.toContain("Sección titulada");
  expect(md).not.toMatch(/\]\(\/(?!\/)/);
  expect((await request.get("/manual/index.md")).status()).toBe(200);
  expect((await request.get("/wiki/architecture.md")).status()).toBe(200);
});

test("«Copiar para IA» copia el Markdown de la página", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "los permisos del portapapeles son de Chromium");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(PAGE);
  const copy = page.getByTestId("ai-copy");
  await expect(copy).toBeVisible();
  await expect(copy).toHaveAttribute("aria-label", /Copiar para IA/);
  await copy.click();
  await expect(page.getByTestId("ai-status")).toHaveText("Copiado");
  await expect(page.getByTestId("ai-status")).toHaveAttribute("aria-live", "polite");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const md = await (await page.request.get(MD)).text();
  expect(copied).toBe(md);
});

test("el menú se abre con el teclado y sus enlaces van a esta página", async ({ page }) => {
  await page.goto(PAGE);
  const toggle = page.getByTestId("ai-menu-toggle");
  const menu = page.getByTestId("ai-menu");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("ai-markdown")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("ai-chatgpt")).toBeFocused();

  await expect(page.getByTestId("ai-markdown")).toHaveAttribute("href", MD);
  for (const [id, prefix] of [
    ["ai-chatgpt", "https://chatgpt.com/?q="],
    ["ai-claude", "https://claude.ai/new?q="],
  ]) {
    const href = (await page.getByTestId(id).getAttribute("href"))!;
    expect(href.startsWith(prefix)).toBe(true);
    const prompt = decodeURIComponent(href.slice(prefix.length));
    expect(prompt).toMatch(/^Lee esta página de la documentación de Taki/);
    expect(prompt).toMatch(new RegExp(`^.*https?://[^/]+${PAGE.replace(/\//g, "\\/")}$`));
  }

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("con el menú abierto, la página cabe sin scroll de lado", async ({ page }) => {
  await page.goto(PAGE);
  await page.getByTestId("ai-menu-toggle").click();
  await expect(page.getByTestId("ai-menu")).toBeVisible();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  const box = (await page.getByTestId("ai-menu").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("la wiki también tiene «Copiar para IA», y el 404 no", async ({ page }) => {
  await page.goto("/wiki/architecture/");
  await expect(page.getByTestId("ai-copy")).toBeVisible();
  await expect(page.getByTestId("ai-markdown")).toHaveAttribute("href", "/wiki/architecture.md");
  await page.goto("/manual/");
  await expect(page.getByTestId("ai-markdown")).toHaveAttribute("href", "/manual/index.md");
  await page.goto("/manual/no-existe/");
  await expect(page.getByTestId("ai-actions")).toHaveCount(0);
});

test.describe("sin JS", () => {
  test.use({ javaScriptEnabled: false });
  test("no se ve el botón de copiar, pero sí «Ver en Markdown»", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.getByTestId("ai-copy")).toBeHidden();
    await expect(page.getByTestId("ai-markdown-plain")).toBeVisible();
    await expect(page.getByTestId("ai-markdown-plain")).toHaveAttribute("href", MD);
  });
});

test("el pie de la landing lleva al llms.txt y copia su enlace", async ({ page, context, browserName }) => {
  await page.goto("/");
  const link = page.getByTestId("footer-llms");
  await expect(link).toHaveAttribute("href", "/llms.txt");
  await expect(page.getByTestId("footer-ai")).toContainText("¿Lo vas a usar con IA?");
  if (browserName !== "chromium") return;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByTestId("footer-llms-copy").click();
  await expect(page.getByTestId("footer-llms-status")).toHaveText("Copiado");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https?:\/\/[^/]+\/llms\.txt$/);
});
