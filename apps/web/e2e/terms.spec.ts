import { expect, test } from "@playwright/test";

// Los términos de Taki: sin aceptarlos el Doctor no instala nada y no se abre la sala.
// Este servidor arranca con TAKI_ASK_TERMS=1 (en el demo, si no, vienen aceptados).

test("sin aceptar los términos no se instala nada ni se abre la sala", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/tv");

  const terms = page.getByTestId("terms");
  await expect(terms).toContainText("los términos de Taki");
  await expect(terms).toContainText("no se puede apagar");
  await expect(page.getByTestId("open-room")).toBeDisabled();

  // El servidor también lo rechaza, aunque se llame a la API directo.
  const fix = await page.request.post("/api/doctor/fix/install-ytdlp");
  expect(fix.status()).toBe(403);
  expect((await fix.json()).code).toBe("terms");

  // Se pueden leer los dos textos completos.
  await terms.getByRole("button", { name: "Privacidad", exact: true }).click();
  await expect(page.getByTestId("terms-text")).toContainText("PostHog");
  await expect(page.getByTestId("terms-text")).toContainText("Nunca mandamos");
  await terms.getByRole("button", { name: "Términos de uso", exact: true }).click();
  await expect(page.getByTestId("terms-text")).toContainText("Registro de uso y de errores");

  await page.getByTestId("terms-accept").click();
  await expect(page.getByTestId("terms-accepted")).toContainText("ACEPTADOS");
  await expect(terms).toHaveCount(0);

  // Queda guardado: al volver a abrir la TV ya no los pide.
  await page.reload();
  await expect(page.getByTestId("terms-accepted")).toBeVisible();
  await expect(page.getByTestId("open-room")).toBeEnabled();
  await page.getByTestId("open-room").click();
  await expect(page.getByTestId("host-qr")).toBeVisible();
  expect(errors).toEqual([]);
});

test("el feedback se manda desde el admin", async ({ page }) => {
  await page.goto("/admin");
  await page.getByTestId("feedback-open").click();
  const sheet = page.getByTestId("feedback");
  await sheet.getByRole("tab", { name: "Algo falló" }).click();
  await expect(page.getByTestId("feedback-send")).toBeDisabled();
  await page.getByTestId("feedback-text").fill("La letra se adelantó en la segunda canción");
  await page.getByTestId("feedback-send").click();
  await expect(sheet).toContainText("¡Gracias!");
  await page.getByTestId("feedback-done").click();
  await expect(sheet).toHaveCount(0);
});
