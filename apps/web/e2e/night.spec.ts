import { devices, expect, test, type Browser, type Page } from "@playwright/test";

// Una noche completa: TV + tres celulares, en modo demo (sin internet).

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL, permissions: ["microphone"] });
  return ctx.newPage();
}

/** Galería para revisar la UI pantalla por pantalla (test-results/gallery). */
const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/gallery/${name}.png` });

async function join(p: Page, path: string, name: string) {
  await p.goto(path);
  if (name === "Diego") await shot(p, "ph-00-join");
  await p.getByPlaceholder("Ej. Ana").fill(name);
  // Cada quien elige su personaje (Ana se queda con el oso).
  if (name === "Diego") await p.getByTestId("char-zorro").click();
  if (name === "Majo") await p.getByTestId("char-monstruo").click();
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByTestId("me")).toContainText(name);
}

test("una noche de karaoke de punta a punta", async ({ page: tv, browser, baseURL }) => {
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));

  // 1. TV: el Doctor dice que todo está listo; la bienvenida pide al anfitrión
  await tv.goto("/tv");
  await expect(tv.locator('[data-check="data_dir"]')).toHaveAttribute("data-status", "ok");
  await shot(tv, "tv-01-doctor");
  await tv.getByTestId("open-room").click();
  await expect(tv.getByText("¿Quién manda?")).toBeVisible();
  await shot(tv, "tv-02-welcome");
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // 2. Ana entra con el QR de anfitrión, arma la noche (la TV lo refleja) y abre la sala
  const ana = await phone(browser, baseURL!);
  await join(ana, hostUrl.pathname + hostUrl.search, "Ana");
  await expect(ana.getByTestId("me")).toContainText("Anfitrión");
  await expect(ana.getByTestId("host-setup")).toBeVisible();
  await expect(tv.getByText("¿A qué jugamos hoy?")).toBeVisible();
  await shot(tv, "tv-03-home");
  await shot(ana, "ph-01-host-setup");
  await ana.getByRole("button", { name: "Los 90" }).click();
  await expect(tv.getByTestId("tv-categories").getByText("Los 90")).toHaveAttribute("aria-pressed", "true");
  await ana.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);
  const diego = await phone(browser, baseURL!);
  await join(diego, "/join", "Diego");
  await expect(tv.getByTestId("players")).toContainText("Diego");
  await shot(diego, "ph-02-add");

  // 3. Ana agrega una canción; Diego pega el mismo link y se une a dúo
  await ana.getByTestId("dock-add").click();
  await ana.getByTestId("add-link").click();
  await ana.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/dQw4w9WgXcQ");
  await ana.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(ana.getByTestId("queue-peek")).toContainText("Tú");
  await ana.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click();
  await expect(ana.getByTestId("add-sheet")).toHaveCount(0);
  await diego.getByTestId("dock-add").click();
  await diego.getByTestId("add-link").click();
  await diego.getByPlaceholder("https://youtu.be/…").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await diego.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(diego.getByRole("dialog", { name: "Esta canción ya está" })).toContainText("¡Esta ya la tenemos!");
  await expect(diego.getByRole("dialog", { name: "Esta canción ya está" })).toContainText("ya la tiene en la cola");
  await shot(diego, "ph-03-duplicate");
  await diego.getByRole("button", { name: "Unirme a Ana como dúo" }).click();
  await expect(tv.getByTestId("queue")).toContainText("Lista", { timeout: 15_000 });
  await tv.screenshot({ path: "test-results/tv-lobby.png" });
  await shot(tv, "tv-04-lobby");
  await shot(ana, "ph-04-queue");

  // 4. Empieza la noche: a Ana le toca y dice que está lista
  await ana.getByRole("button", { name: "Empezar la noche" }).click();
  await expect(tv.getByTestId("up-next")).toContainText("Ana");
  await shot(tv, "tv-05-upnext");
  await shot(ana, "ph-05-your-turn");
  await ana.getByTestId("ready").click();
  await expect(tv.getByTestId("lyric-current")).not.toHaveText("♪ ♪ ♪", { timeout: 10_000 });
  // El celular de quien canta sigue la letra al mismo ritmo que la TV
  // (En dúo, cuando la línea es del otro sale «Espera tu turno» con la cuenta.)
  const anaNow = ana.locator(".mic-lyrics");
  await expect(anaNow).not.toHaveText("♪ ♪ ♪", { timeout: 10_000 });
  await expect(diego.getByTestId("mic-wait-turn").or(diego.getByTestId("mic-lyric"))).toBeVisible();
  const first = await anaNow.textContent();
  await expect(anaNow).not.toHaveText(first!, { timeout: 15_000 });
  // Si la letra no calza, quien canta la corre desde el celular y la TV lo muestra
  // Con micrófono: el círculo «Te escucho» y la guía de tono del celular
  await expect(ana.locator(".mic-orb")).toBeVisible({ timeout: 10_000 });
  await expect(ana.getByLabel("Tu guía de tono")).toBeVisible();
  await ana.waitForTimeout(1500);
  await ana.screenshot({ path: "test-results/phone-mic.png", fullPage: true });
  await shot(ana, "ph-06-mic");
  await ana.getByRole("button", { name: "Ajustar letra" }).click();
  await ana.getByRole("button", { name: "La letra va tarde" }).click();
  await ana.getByRole("button", { name: "Listo" }).click();
  await expect(tv.getByText(/Letra corrida/)).toBeVisible();

  // Diego (canta) pausa desde el celular. Así la canción, que dura ~35 s, no se
  // acaba mientras Majo entra, pide y reacciona (en una compu lenta no alcanzaba).
  await diego.getByRole("button", { name: "Pausar" }).click();
  await expect(tv.getByText("En pausa")).toBeVisible();

  // 5. Majo reacciona: fuego (estrellitas) y luego buh (nube con lluvia)
  const majo = await phone(browser, baseURL!);
  await join(majo, "/join", "Majo");
  // Majo pide una canción: la TV muestra quién canta después (y luego la quita)
  await majo.getByTestId("dock-add").click();
  await majo.getByTestId("add-link").click();
  await majo.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/9bZkp7q19f0");
  await majo.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(tv.getByTestId("tv-up-next")).toContainText("Majo", { timeout: 10_000 });
  await majo.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click();
  await expect(majo.getByTestId("add-sheet")).toHaveCount(0);
  await tv.screenshot({ path: "test-results/tv-up-next.png" });
  await majo.getByTestId("queue-toggle").click();
  await majo
    .locator(".q-item", { hasText: "Tú" })
    .getByRole("button", { name: /Más opciones/ })
    .click();
  await majo.getByRole("button", { name: "Quitar" }).click();
  await majo.getByTestId("queue-toggle").click();
  await expect(tv.getByTestId("tv-up-next")).toHaveCount(0);
  await majo.getByRole("button", { name: "Fuego", exact: true }).click();
  await expect(tv.getByTestId("count-fire")).toHaveText("1");
  await expect(tv.getByTestId("fx-fire")).toBeVisible();
  await majo.waitForTimeout(1100);
  await majo.getByRole("button", { name: "Buh" }).click();
  await expect(tv.getByTestId("fx-boo")).toBeVisible();
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: "test-results/tv-sing.png" });
  await majo.screenshot({ path: "test-results/phone-react.png" });
  await shot(tv, "tv-06-sing");
  await shot(majo, "ph-07-react");
  await tv.keyboard.press("v");
  await tv.waitForTimeout(2500);
  await shot(tv, "tv-07-stage3d");
  await tv.keyboard.press("v");

  // 6. Diego (canta) sigue desde el celular: la canción no avanzó mientras tanto
  await diego.getByRole("button", { name: "Seguir" }).click();
  await expect(tv.getByText("En pausa")).toHaveCount(0);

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
  await shot(tv, "tv-08-results");

  // 8. Ana ve sus dos calificaciones y revela los votos en la TV
  await expect(ana.getByText("Tus dos calificaciones")).toBeVisible({ timeout: 15_000 });
  await shot(ana, "ph-08-my-results");
  await ana.getByTestId("reveal-tv").click();
  await expect(tv.getByTestId("reveal")).toContainText("Majo", { timeout: 8_000 });
  await tv.screenshot({ path: "test-results/tv-reveal.png" });
  await shot(tv, "tv-09-reveal");
  // Cualquiera puede omitir la pausa entre canciones (Majo no canta ni es anfitriona)
  await majo.getByTestId("skip-break").click();
  await expect(tv.getByTestId("reveal")).toHaveCount(0, { timeout: 5_000 });

  // 9. Los Premios: Ana los empieza, Majo vota, Ana salta y termina la noche
  await ana.getByTestId("dock-host").click({ timeout: 15_000 });
  await shot(ana, "ph-10-host-menu");
  await ana.getByTestId("start-awards").click();
  await expect(tv.getByTestId("awards")).toBeVisible();
  await expect(majo.getByTestId("awards-vote")).toBeVisible();
  await majo.locator(".nominee-btn:not([disabled])").first().click();
  await expect(majo.getByText("✓ Tu voto")).toBeVisible();
  await tv.screenshot({ path: "test-results/tv-awards.png" });
  await shot(tv, "tv-10-awards");
  await shot(majo, "ph-09-awards");
  // Votar no es obligatorio: Ana salta esta votación (sale la ganadora) y termina la noche
  await ana.getByTestId("skip-award").click();
  await expect(ana.getByTestId("skip-award")).toHaveCount(0);
  await ana.getByTestId("end-night").click();
  await ana.getByTestId("confirm-ok").click();
  await expect(tv.getByTestId("tribune")).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByTestId("awards")).toHaveCount(0);
  await shot(tv, "tv-11-after-awards");
  // Ana tenía abierta su hoja de anfitrión: vuelve encima y desde ahí cierra Los Premios
  const hostSheet = ana.getByTestId("host-sheet");
  await hostSheet.getByRole("button", { name: "Cerrar Los Premios", exact: true }).click();
  await expect(tv.getByTestId("tribune")).toHaveCount(0);
  await hostSheet.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(hostSheet).toHaveCount(0);
  // «Mi noche»: compartir abre la imagen encima (antes quedaba tapada por la hoja)
  await ana.getByTestId("dock-night").click();
  await expect(ana.getByTestId("my-night")).toBeVisible();
  await ana.getByTestId("share-night").click();
  const shareSheet = ana.getByRole("dialog", { name: "Compartir tu resultado" });
  await expect(shareSheet.getByTestId("share-img")).toBeVisible({ timeout: 10_000 });
  await shareSheet.getByRole("button", { name: "Cerrar" }).click();
  await expect(shareSheet).toHaveCount(0);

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
