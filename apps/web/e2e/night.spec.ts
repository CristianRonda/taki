import { devices, expect, test, type Browser, type Page } from "@playwright/test";

// Una noche completa: TV + tres celulares, en modo demo (sin internet).

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL });
  return ctx.newPage();
}

async function join(p: Page, path: string, name: string) {
  await p.goto(path);
  await p.getByPlaceholder("Ej. Ana").fill(name);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByTestId("me")).toContainText(name);
}

test("una noche de karaoke de punta a punta", async ({ page: tv, browser, baseURL }) => {
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));

  // 1. TV: el Doctor dice que todo está listo y se abre la sala
  await tv.goto("/tv");
  await expect(tv.locator('[data-check="data_dir"]')).toHaveAttribute("data-status", "ok");
  await tv.getByTestId("open-room").click();
  await expect(tv.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // 2. Ana entra con el QR de anfitrión; Diego con el link normal
  const ana = await phone(browser, baseURL!);
  await join(ana, hostUrl.pathname + hostUrl.search, "Ana");
  await expect(ana.getByTestId("me")).toContainText("Anfitrión");
  const diego = await phone(browser, baseURL!);
  await join(diego, "/join", "Diego");
  await expect(tv.getByTestId("players")).toContainText("Diego");

  // 3. Ana agrega una canción; Diego pega el mismo link y se une a dúo
  await ana.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/dQw4w9WgXcQ");
  await ana.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(ana.getByTestId("phone-queue")).toBeVisible();
  await diego.getByPlaceholder("https://youtu.be/…").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await diego.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(diego.getByRole("dialog")).toContainText("ya está en la cola");
  await diego.getByRole("button", { name: "Cantar a dúo" }).click();
  await expect(tv.getByTestId("queue")).toContainText("Lista", { timeout: 15_000 });
  await tv.screenshot({ path: "test-results/tv-lobby.png" });

  // 4. Empieza la noche: a Ana le toca y dice que está lista
  await ana.getByRole("button", { name: "Empezar la noche" }).click();
  await expect(tv.getByTestId("up-next")).toContainText("Ana");
  await ana.getByTestId("ready").click();
  await expect(tv.getByTestId("lyric-current")).not.toHaveText("♪ ♪ ♪", { timeout: 10_000 });

  // 5. Majo reacciona: fuego (estrellitas) y luego buh (nube con lluvia)
  const majo = await phone(browser, baseURL!);
  await join(majo, "/join", "Majo");
  await majo.getByRole("button", { name: "Fuego" }).click();
  await expect(tv.getByTestId("count-fire")).toHaveText("1");
  await expect(tv.getByTestId("fx-fire")).toBeVisible();
  await majo.waitForTimeout(1100);
  await majo.getByRole("button", { name: "Buh" }).click();
  await expect(tv.getByTestId("fx-boo")).toBeVisible();
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: "test-results/tv-sing.png" });
  await majo.screenshot({ path: "test-results/phone-react.png" });

  // 6. Diego (canta) pausa desde el celular
  await diego.getByRole("button", { name: "Pausar" }).click();
  await expect(tv.getByText("En pausa")).toBeVisible();
  await diego.getByRole("button", { name: "Seguir" }).click();

  // 7. Debug: hay logs de servidor y celulares, y el reporte se copia
  const dbg = await tv.context().newPage();
  await dbg.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dbg.goto("/debug");
  await expect(dbg.getByTestId("logs")).toContainText("entró a la sala");
  await dbg.getByTestId("copy-report").click();
  await expect(dbg.getByTestId("copy-report")).toHaveText("Reporte copiado ✓");
  const report = await dbg.evaluate(() => navigator.clipboard.readText());
  for (const s of ["# Reporte de Taki", "## Sistema", "CPU", "Idioma", "## Sala", "Ana", "## Este navegador", "userAgent"])
    expect(report).toContain(s);
  await dbg.screenshot({ path: "test-results/debug.png", fullPage: false });

  expect(errors).toEqual([]);
});
