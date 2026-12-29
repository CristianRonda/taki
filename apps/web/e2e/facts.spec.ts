import { expect, test, type Page } from "@playwright/test";

// Datos curiosos con la IA de mentira (TAKI_FAKE_AI): cada uno llega con su
// pregunta corta y cuatro opciones, y se pueden aprobar o descartar varios a la vez.

/** Va a una sección del menú del admin (abre su grupo del acordeón si está cerrado). */
async function nav(page: Page, name: string) {
  const item = page.locator(".admin-nav").getByRole("button", { name, exact: true });
  if (!(await item.isVisible())) {
    const closed = page.locator('.admin-nav .nav-ghead[aria-expanded="false"]');
    while (!(await item.isVisible()) && (await closed.count()) > 0) await closed.first().click();
  }
  await item.click();
}

type Counts = { pending: number; ok: number; no: number };
const counts = async (page: Page) =>
  ((await (await page.request.get("/api/admin/trivia/facts?status=pending")).json()) as { counts: Counts }).counts;

test("los datos curiosos traen una pregunta corta y se aprueban o descartan varios a la vez", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // La biblioteca de demo tarda un poco en estar; luego se piden los datos.
  const songs = async () => ((await (await page.request.get("/api/admin/songs?size=100")).json()) as { songs: unknown[] }).songs.length;
  await expect.poll(songs, { timeout: 60_000 }).toBeGreaterThan(3);
  const gen = await page.request.post("/api/admin/ai/generate", { data: { n: 8 } });
  expect(gen.ok(), await gen.text()).toBeTruthy();
  await expect.poll(async () => (await counts(page)).pending, { timeout: 90_000 }).toBeGreaterThanOrEqual(4);

  await page.goto("/admin");
  await nav(page, "Datos curiosos");
  const cards = page.getByTestId("fact-card");
  await expect(cards.first()).toBeVisible();
  // La pregunta, corta y con «?», y sus cuatro opciones (la correcta marcada).
  const first = cards.first();
  await expect(first.getByTestId("fact-quiz")).toHaveText(/^¿.+\?$/);
  await expect(first.locator(".fc-option")).toHaveCount(4);
  await expect(first.locator(".fc-option.ok")).toHaveCount(1);
  await page.screenshot({ path: "test-results/gallery/admin-datos-pregunta.png" });

  // Dos elegidos: «Aprobar (2)».
  const before = await counts(page);
  await cards.nth(0).getByTestId("fact-pick").check();
  await cards.nth(1).getByTestId("fact-pick").check();
  await expect(page.getByTestId("facts-bulk-bar")).toContainText("2 elegidos");
  await page.screenshot({ path: "test-results/gallery/admin-datos-elegidos.png" });
  await page.getByTestId("facts-bulk-ok").click();
  await expect(page.getByRole("status")).toContainText("2 datos aprobados");
  await expect.poll(async () => (await counts(page)).ok).toBe(before.ok + 2);
  await expect(page.getByTestId("facts-bulk-bar")).toBeHidden();

  // Todos los de la página: «Descartar». Los recién aprobados no entran aunque sigan
  // saliendo (antes «Elegir todos» los tomaba y quedaban descartados).
  await page.getByTestId("facts-select-all").check();
  await expect(page.locator(".fact-out")).toHaveCount(0);
  await page.getByTestId("facts-select-all").uncheck();
  const left = await cards.count();
  await page.getByTestId("facts-select-all").check();
  await expect(page.getByTestId("facts-bulk-bar")).toContainText(`${left} ${left === 1 ? "elegido" : "elegidos"}`);
  await page.getByTestId("facts-bulk-no").click();
  await expect.poll(async () => (await counts(page)).no).toBe(before.no + left);
  expect((await counts(page)).ok, "los aprobados siguen aprobados").toBe(before.ok + 2);

  // En «Aprobados», corregir la pregunta de uno a mano.
  await page.getByRole("button", { name: /^Aprobados/ }).click();
  await cards.first().getByRole("button", { name: "Editar" }).click();
  await page.getByTestId("fact-question").fill("¿Qué palabra sale en el dato?");
  await page.getByTestId("fact-save").click();
  await expect(cards.first().getByTestId("fact-quiz")).toHaveText("¿Qué palabra sale en el dato?");
  expect(errors).toEqual([]);
});
