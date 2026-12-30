import { expect, test, type Page } from "@playwright/test";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { DEUNA_QR, PAYPAL_URL } from "../src/lib/support";
import { overflowOf } from "./helpers";

// «Invítame un café» en la landing y /apoyar/: los dos medios, el QR que se lee y nada de
// scroll de lado. El clic que cuenta la analítica se prueba en consent.spec.ts.

// Lee el QR tal como lo pinta el navegador: una captura del SVG, decodificada con jsQR.
async function readQr(page: Page): Promise<string | undefined> {
  const qr = page.getByTestId("deuna-qr").first();
  // Al centro: arriba la tapa la barra fija y abajo, el banner de cookies.
  await qr.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const png = PNG.sync.read(await qr.screenshot());
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
}

// Se compara sin imprimir el contenido si falla: el link de cobro trae datos de la cuenta.
const sameAsDeuna = (read: string | undefined) => read === DEUNA_QR;

async function expectSupportCards(page: Page) {
  const paypal = page.getByTestId("paypal");
  await expect(paypal).toBeVisible();
  await expect(paypal).toHaveAttribute("href", PAYPAL_URL);
  await expect(paypal).toHaveAttribute("target", "_blank");
  await expect(paypal).toHaveAttribute("rel", /\bnoopener\b/);
  const qr = page.getByTestId("deuna-qr");
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("role", "img");
  await expect(qr.locator("svg")).toBeVisible();
  const box = (await qr.boundingBox())!;
  expect(box.width).toBeGreaterThan(180);
  expect(sameAsDeuna(await readQr(page)), "el QR de la página se lee igual que DEUNA_QR").toBe(true);
  await expect(page.getByTestId("deuna-save")).toHaveAttribute("href", "/apoyar/deuna-qr.png");
  // Cada medio con su logo oficial, cargado y con su nombre como texto alternativo.
  for (const [id, name] of [
    ["logo-deuna", "Deuna"],
    ["logo-paypal", "PayPal"],
  ] as const) {
    const logo = page.getByTestId(id).first();
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute("alt", name);
    expect(await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), `${id} cargó`).toBe(true);
  }
}

test("la landing tiene «Invítame un café» antes del pie, con Deuna y PayPal", async ({ page }) => {
  await page.goto("/");
  // Con «Rechazar» el banner de cookies se va y no tapa el QR.
  await page.getByTestId("consent-reject").click();
  const section = page.getByTestId("sec-support");
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("heading", { level: 2, name: "Invítame un café" })).toBeVisible();
  // Es la última sección: después viene el pie.
  expect(await page.locator("main > section").last().getAttribute("data-testid")).toBe("sec-support");
  await expectSupportCards(page);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
});

test("/apoyar/ tiene su título, su descripción, los dos medios y está en el sitemap", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-support")).toHaveAttribute("href", "/apoyar/");
  await page.goto("/apoyar/");
  await page.getByTestId("consent-reject").click();
  await expect(page).toHaveTitle("Apoya a Taki · Invítame un café");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Deuna.*PayPal/);
  await expect(page.getByRole("heading", { level: 1, name: "Apoya a Taki" })).toBeVisible();
  await expectSupportCards(page);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  const sitemap = await (await request.get("/sitemap-landing.xml")).text();
  expect(sitemap).toMatch(/<loc>[^<]*\/apoyar\/<\/loc>/);
});

test("«Guardar QR» baja un PNG que se lee igual que el del sitio", async ({ request }) => {
  const res = await request.get("/apoyar/deuna-qr.png");
  expect(res.ok()).toBe(true);
  expect(res.headers()["content-type"]).toContain("image/png");
  const png = PNG.sync.read(await res.body());
  expect(sameAsDeuna(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data), "el PNG se lee igual que DEUNA_QR").toBe(true);
});

test("en el celular sale la ayuda para guardar el QR; en la compu, no", async ({ page, isMobile }) => {
  await page.goto("/apoyar/");
  const hint = page.getByTestId("support-deuna").locator(".support-hint");
  if (isMobile) await expect(hint).toBeVisible();
  else await expect(hint).toBeHidden();
});

test("«Apoyar» de la barra lleva a /apoyar/ y en el celular queda solo la taza", async ({ page, isMobile }) => {
  await page.goto("/");
  const link = page.getByTestId("nav-support");
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "/apoyar/");
  await expect(link).toHaveAccessibleName("Apoyar a Taki");
  await expect(link.locator(".topbar-support-label")).toBeVisible({ visible: !isMobile });
  expect(await overflowOf(page)).toBe(0);
  await link.click();
  await expect(page).toHaveURL(/\/apoyar\/$/);
});
