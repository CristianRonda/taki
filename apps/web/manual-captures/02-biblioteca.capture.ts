import { expect, test, type Page } from "@playwright/test";
import { capture } from "./support/annotate";

// El admin de la biblioteca (solo en la compu): las canciones, una canción abierta,
// las que tienen problemas, agregar, exportar e importar, personas y la trivia.

const ADMIN = { width: 1440, height: 900 };

async function view(p: Page, label: string) {
  await p.getByRole("button", { name: label, exact: true }).first().click();
  await p.waitForTimeout(700);
}

test("la biblioteca", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: ADMIN, deviceScaleFactor: 1.5 });
  const p = await ctx.newPage();
  // Alguien en la sala, para que «Personas» no esté vacía
  const cel = await (await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })).newPage();
  // Sola, la sala está vacía y se entra con el QR de anfitrión; después de la noche
  // (01), la sala ya está abierta y se entra por /join.
  await cel.goto("/tv");
  const qr = cel.getByTestId("host-qr");
  await cel
    .getByTestId("open-room")
    .click({ timeout: 5000 })
    .catch(() => {});
  const path = (await qr.isVisible({ timeout: 3000 }).catch(() => false)) ? (() => qr.getAttribute("data-url"))() : Promise.resolve(null);
  const hostUrl = await path;
  await cel.goto(hostUrl ? new URL(hostUrl).pathname + new URL(hostUrl).search : "/join");
  await cel.getByPlaceholder("Ej. Ana").fill("Lucía");
  await cel.getByRole("button", { name: "Entrar" }).click();
  await expect(cel.getByTestId("me")).toContainText("Lucía");

  await p.goto("/admin");
  await expect(p.getByTestId("admin-search")).toBeVisible();
  await p.waitForTimeout(1200);
  await capture(p, "admin-canciones", [
    { box: p.locator("aside").first(), n: 1 },
    { box: p.getByPlaceholder("Busca por canción, artista o disco"), n: 2 },
    { box: p.locator(".st-row").first(), n: 3 },
  ]);

  // Una canción abierta
  await p.locator(".st-row .st-what").first().click();
  await expect(p.getByTestId("song-panel")).toBeVisible();
  await p.waitForTimeout(800);
  await capture(p, "admin-cancion", [{ box: p.getByTestId("song-panel"), n: 1 }]);
  await p.keyboard.press("Escape");

  for (const [label, name] of [
    ["Con problemas", "admin-problemas"],
    ["Artistas", "admin-artistas"],
    ["Editar géneros", "admin-generos"],
    ["Agregar canciones", "admin-agregar"],
    ["Exportar e importar", "admin-exportar"],
    ["Personas", "admin-personas"],
    ["Trivia e IA", "admin-ia"],
    ["Banco de preguntas", "admin-preguntas"],
    ["Datos curiosos", "admin-datos"],
  ] as const) {
    await view(p, label);
    await capture(p, name);
  }
});
