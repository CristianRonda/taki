import { devices, expect, test, type Browser, type Page } from "@playwright/test";

// Una noche completa: TV + tres celulares, en modo demo (sin internet).

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL, permissions: ["microphone"] });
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

  // 1. TV: el Doctor dice que todo está listo; la bienvenida pide al anfitrión
  await tv.goto("/tv");
  await expect(tv.locator('[data-check="data_dir"]')).toHaveAttribute("data-status", "ok");
  await tv.getByTestId("open-room").click();
  await expect(tv.getByText("¿Quién manda?")).toBeVisible();
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // 2. Ana entra con el QR de anfitrión, arma la noche (la TV lo refleja) y abre la sala
  const ana = await phone(browser, baseURL!);
  await join(ana, hostUrl.pathname + hostUrl.search, "Ana");
  await expect(ana.getByTestId("me")).toContainText("Anfitrión");
  await expect(ana.getByTestId("host-setup")).toBeVisible();
  await expect(tv.getByText("¿A qué jugamos hoy?")).toBeVisible();
  await ana.getByRole("button", { name: "Los 90" }).click();
  await expect(tv.getByTestId("tv-categories").getByText("Los 90")).toHaveAttribute("aria-pressed", "true");
  await ana.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);
  const diego = await phone(browser, baseURL!);
  await join(diego, "/join", "Diego");
  await expect(tv.getByTestId("players")).toContainText("Diego");

  // 3. Ana agrega una canción; Diego pega el mismo link y se une a dúo
  await ana.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/dQw4w9WgXcQ");
  await ana.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(ana.getByTestId("phone-queue")).toBeVisible();
  await diego.getByPlaceholder("https://youtu.be/…").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await diego.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(diego.getByRole("dialog")).toContainText("¡Esta ya la tenemos!");
  await expect(diego.getByRole("dialog")).toContainText("ya la tiene en la cola");
  await diego.getByRole("button", { name: "Unirme a Ana como dúo" }).click();
  await expect(tv.getByTestId("queue")).toContainText("Lista", { timeout: 15_000 });
  await tv.screenshot({ path: "test-results/tv-lobby.png" });

  // 4. Empieza la noche: a Ana le toca y dice que está lista
  await ana.getByRole("button", { name: "Empezar la noche" }).click();
  await expect(tv.getByTestId("up-next")).toContainText("Ana");
  await ana.getByTestId("ready").click();
  await expect(tv.getByTestId("lyric-current")).not.toHaveText("♪ ♪ ♪", { timeout: 10_000 });
  // El celular de quien canta sigue la letra al mismo ritmo que la TV
  const anaNow = ana.getByTestId("mic-lyric");
  await expect(anaNow).not.toHaveText("♪ ♪ ♪", { timeout: 10_000 });
  const first = await anaNow.textContent();
  await expect(anaNow).not.toHaveText(first!, { timeout: 15_000 });
  // Si la letra no calza, quien canta la corre desde el celular y la TV lo muestra
  // Con micrófono: el círculo «Te escucho» y la guía de tono del celular
  await expect(ana.locator(".mic-orb")).toBeVisible({ timeout: 10_000 });
  await expect(ana.getByLabel("Tu guía de tono")).toBeVisible();
  await ana.waitForTimeout(1500);
  await ana.screenshot({ path: "test-results/phone-mic.png", fullPage: true });
  await ana.getByRole("button", { name: "La letra va tarde" }).click();
  await expect(tv.getByText(/Letra corrida/)).toBeVisible();

  // 5. Majo reacciona: fuego (estrellitas) y luego buh (nube con lluvia)
  const majo = await phone(browser, baseURL!);
  await join(majo, "/join", "Majo");
  // Majo pide una canción: la TV muestra quién canta después (y luego la quita)
  await majo.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/9bZkp7q19f0");
  await majo.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(tv.getByTestId("tv-up-next")).toContainText("Majo", { timeout: 10_000 });
  await tv.screenshot({ path: "test-results/tv-up-next.png" });
  await majo.getByRole("button", { name: "Quitar" }).click();
  await expect(tv.getByTestId("tv-up-next")).toHaveCount(0);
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

  // 7. Majo vota en secreto mientras cantan; la canción termina y salen los resultados
  for (const who of ["Ana", "Diego"])
    await majo
      .getByRole("radiogroup", { name: `Estrellas para ${who}` })
      .getByRole("radio", { name: "4 estrellas" })
      .click();
  await majo.getByRole("button", { name: "Enviar voto" }).click();
  await expect(majo.getByText("Voto enviado ✓")).toBeVisible();
  await tv.evaluate(() => {
    const a = document.querySelector("audio")!;
    a.currentTime = Math.max(0, a.duration - 0.5);
  });
  await expect(tv.getByTestId("results")).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByTestId("ranking")).toContainText("Ana");
  await tv.screenshot({ path: "test-results/tv-results.png" });

  // 8. Ana ve sus dos calificaciones y revela los votos en la TV
  await expect(ana.getByText("Tus dos calificaciones")).toBeVisible({ timeout: 15_000 });
  await ana.getByTestId("reveal-tv").click();
  await expect(tv.getByTestId("reveal")).toContainText("Majo", { timeout: 8_000 });
  await tv.screenshot({ path: "test-results/tv-reveal.png" });

  // 9. Los Premios: Ana los empieza, Majo vota y Ana los cierra
  await ana.getByRole("tab", { name: "Anfitrión" }).click({ timeout: 15_000 });
  await ana.getByTestId("start-awards").click();
  await expect(tv.getByTestId("awards")).toBeVisible();
  await expect(majo.getByTestId("awards-vote")).toBeVisible();
  await majo.locator(".nominee-btn:not([disabled])").first().click();
  await expect(majo.getByText("✓ Tu voto")).toBeVisible();
  await tv.screenshot({ path: "test-results/tv-awards.png" });
  await ana.getByRole("button", { name: "Cerrar Los Premios" }).click();
  await expect(tv.getByTestId("awards")).toHaveCount(0);

  // 10. Debug: hay logs de servidor y celulares, y el reporte se copia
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
