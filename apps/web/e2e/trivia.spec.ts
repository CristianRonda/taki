import { devices, expect, test, type Browser, type Page } from "@playwright/test";

/** Va a una sección del menú del admin (abre su grupo del acordeón si está cerrado). */
async function nav(page: Page, name: string) {
  const item = page.locator(".admin-nav").getByRole("button", { name, exact: true });
  if (!(await item.isVisible())) {
    const closed = page.locator('.admin-nav .nav-ghead[aria-expanded="false"]');
    while (!(await item.isVisible()) && (await closed.count()) > 0) await closed.first().click();
  }
  await item.click();
}

// Modo Trivia de punta a punta: TV + cuatro celulares, dos equipos, en modo demo
// con una biblioteca de prueba (TAKI_DEMO_SONGS).

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL });
  return ctx.newPage();
}
const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/gallery/trivia-${name}.png` });

async function join(p: Page, path: string, name: string) {
  await p.goto(path);
  await p.getByPlaceholder("Ej. Ana").fill(name);
  await p.getByRole("button", { name: "Entrar" }).click();
}

/** Responde lo que esté en pantalla: la primera ficha o el año que venga. */
async function answer(p: Page, pick = 0) {
  const tiles = p.getByTestId(`opt-${pick}`);
  const year = p.getByTestId("year-send");
  await expect(tiles.or(year)).toBeVisible({ timeout: 15_000 });
  if (await year.isVisible()) await year.click();
  else await tiles.click();
  await expect(p.getByTestId("phone-trivia-sent")).toBeVisible();
}

test("una trivia por equipos: armar, responder, culpa, así van y final", async ({ page: tv, browser, baseURL }) => {
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));

  await tv.goto("/tv");
  await tv.getByTestId("open-room").click();
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // 1. Ana elige «Trivia musical» y abre la sala
  const ana = await phone(browser, baseURL!);
  ana.on("pageerror", (e) => errors.push(e.message));
  await join(ana, hostUrl.pathname + hostUrl.search, "Ana");
  await expect(ana.getByTestId("host-setup")).toBeVisible();
  await ana.getByRole("radio", { name: /^Trivia/ }).click();
  await ana.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("tv-trivia-setup")).toBeVisible();
  await expect(ana.getByTestId("phone-trivia-setup")).toBeVisible();

  const people = [ana];
  for (const name of ["Diego", "Majo", "Luis"]) {
    const p = await phone(browser, baseURL!);
    p.on("pageerror", (e) => errors.push(e.message));
    await join(p, "/join", name);
    await expect(p.getByTestId("phone-trivia-wait")).toBeVisible();
    people.push(p);
  }
  const [, diego, majo, luis] = people;

  // 2. Arma la trivia: 8 preguntas, el tiempo más corto. Los filtros chicos no se pueden elegir.
  await ana.getByRole("button", { name: /^Década/ }).click();
  await expect(ana.locator("[data-testid^=filter-decade-]").first()).toBeVisible();
  await ana.getByRole("button", { name: /^Todo$/ }).click();
  await ana.getByRole("button", { name: /^8/ }).click();
  await ana.getByRole("button", { name: /rápido/ }).click();
  await shot(ana, "ph-01-setup");
  await ana.getByTestId("trivia-start").click();

  // 3. Sin equipos de antes: se arman con la misma pantalla de Equipos
  await expect(tv.getByTestId("tv-teams-forming")).toBeVisible();
  await expect(diego.getByTestId("phone-team-pick")).toBeVisible();
  await ana.getByTestId("team-0").click();
  await diego.getByTestId("team-1").click();
  await majo.getByTestId("team-0").click();
  await luis.getByTestId("team-1").click();
  await expect(tv.getByTestId("team-card-0")).toContainText("Majo");
  await expect(ana.getByTestId("teams-next")).toHaveText("Listo: ¡a jugar!");
  await ana.getByTestId("teams-next").click();

  // 4. «Armando tu trivia» y la primera pregunta
  await expect(tv.getByTestId("tv-trivia-loading")).toBeVisible();
  await expect(diego.getByTestId("phone-trivia-wait")).toBeVisible();
  await tv.waitForTimeout(4000);
  await shot(tv, "tv-01-loading");
  await expect(tv.getByTestId("tv-trivia-question")).toBeVisible({ timeout: 20_000 });
  await expect(ana.getByTestId("trivia-host")).toBeVisible();
  await shot(tv, "tv-02-question");
  await shot(majo, "ph-02-answer");

  // 5. Pregunta 1: todos responden; Ana y Majo lo mismo, Diego y Luis distinto
  await answer(ana, 0);
  await answer(majo, 0);
  await answer(diego, 1);
  await shot(diego, "ph-03-sent");
  await answer(luis, 1);
  // Respondieron todos: se revela sola
  await expect(tv.getByTestId("tv-trivia-answer")).toBeVisible({ timeout: 10_000 });
  await expect(majo.getByTestId("phone-trivia-result")).toBeVisible();
  await tv.waitForTimeout(1200);
  await shot(tv, "tv-03-answer");
  await shot(majo, "ph-04-result");

  // 6. ¿Quién tuvo la culpa? → Así van (el anfitrión puede saltar)
  await ana.getByTestId("trivia-skip").click();
  await expect(tv.getByTestId("tv-trivia-blame")).toBeVisible();
  await tv.waitForTimeout(3000);
  await shot(tv, "tv-04-blame");
  await ana.getByTestId("trivia-skip").click();
  await expect(tv.getByTestId("tv-trivia-standings")).toBeVisible();
  await tv.waitForTimeout(4200);
  await shot(tv, "tv-05-standings");

  // 7. Pausa: el reloj se queda quieto
  await ana.getByTestId("trivia-skip").click();
  await expect(tv.getByTestId("tv-trivia-question")).toBeVisible();
  await ana.getByTestId("trivia-pause").click();
  await expect(tv.getByText("En pausa")).toBeVisible();
  await ana.getByTestId("trivia-pause").click();
  await expect(tv.getByText("En pausa")).toBeHidden();

  // 8. El resto: nadie responde y el anfitrión cierra cada paso
  for (let i = 0; i < 40; i++) {
    if (await tv.getByTestId("tv-teams-final").isVisible()) break;
    if (await ana.getByTestId("trivia-skip").isVisible()) await ana.getByTestId("trivia-skip").click();
    await tv.waitForTimeout(300);
  }
  await expect(tv.getByTestId("tv-teams-final")).toBeVisible({ timeout: 20_000 });
  await expect(majo.getByTestId("phone-trivia-final")).toBeVisible();
  await tv.waitForTimeout(10_000);
  await shot(tv, "tv-06-final");
  await shot(majo, "ph-05-final");
  // La imagen para redes con el resultado.
  await majo.getByTestId("share-result").click();
  await expect(majo.getByTestId("share-img")).toBeVisible();
  await majo.getByTestId("share-img").screenshot({ path: "test-results/gallery/trivia-share.png" });

  // 9. Otra partida: vuelve a «Arma la trivia» con los mismos equipos y arranca sin armarlos
  await ana.getByTestId("trivia-again").click();
  await expect(ana.getByTestId("phone-trivia-setup")).toBeVisible();
  await expect(tv.getByTestId("tv-trivia-setup")).toContainText("Diego");
  await ana.getByTestId("trivia-start").click();
  await expect(tv.getByTestId("tv-trivia-loading")).toBeVisible();
  expect(errors).toEqual([]);
});

test("en el admin cada canción dice qué trivia tiene y abre la suya", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // Que el banco tenga preguntas de plantilla (no hace falta IA).
  await page.request.post("/api/admin/trivia/generate");
  await page.goto("/admin");
  const row = page.locator("[data-testid=admin-songs] .st-row").first();
  await expect(row.getByTestId("song-trivia-chips")).toBeVisible();
  // Elegir una muestra lo que costaría completarla con la IA.
  await row.locator(".st-sel").check();
  await expect(page.getByTestId("bulk-bar")).toContainText("1 elegida");
  await page.getByRole("button", { name: "Quitar selección" }).click();
  await expect(page.getByTestId("bulk-bar")).toHaveCount(0);
  // El filtro «Sin trivia» deja solo las que no tienen nada.
  await page
    .getByTestId("trivia-filter")
    .getByRole("button", { name: /Sin trivia/ })
    .click();
  await page.getByTestId("trivia-filter").getByRole("button", { name: /Todas/ }).click();
  // «Preguntas» abre su trivia, con sus preguntas y lo que se le puede pedir a la IA.
  await row.getByTestId("song-trivia-open").click();
  const modal = page.getByTestId("song-trivia");
  await expect(modal).toContainText("Trivia de esta canción");
  await expect(modal.getByTestId("trivia-bank")).toBeVisible();
  await modal.getByRole("tab", { name: /Generar con IA/ }).click();
  await expect(modal.getByTestId("queue-box")).toBeVisible();
  await shot(page, "admin-cancion");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  // La cola de la IA, en «Trivia e IA» (sin clave: no está lista).
  await nav(page, "Trivia e IA");
  await expect(page.getByTestId("ai-queue-state")).toBeVisible();
  expect(errors).toEqual([]);
});

test("en el celular el editor de letra muestra una onda a la vez y se acerca pellizcando", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], baseURL });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/admin/canciones");
  await page
    .locator(".st-row")
    .first()
    .getByRole("button", { name: /Editar la letra/ })
    .click();
  const editor = page.getByTestId("lyrics-editor");
  await expect(editor).toBeVisible();

  // Dos dedos: se abren para acercar.
  const cdp = await ctx.newCDPSession(page);
  const spread = async (cx: number, cy: number, from: number, to: number, axis: "x" | "y") => {
    const pts = (d: number) =>
      axis === "x"
        ? [
            { x: cx - d / 2, y: cy, id: 1 },
            { x: cx + d / 2, y: cy, id: 2 },
          ]
        : [
            { x: cx, y: cy - d / 2, id: 1 },
            { x: cx, y: cy + d / 2, id: 2 },
          ];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(from) });
    for (let i = 1; i <= 6; i++)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(from + ((to - from) * i) / 6) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  // Horizontal: solo la onda acostada.
  await page.getByTestId("editor-view").getByRole("radio", { name: "Horizontal" }).click();
  await expect(editor.locator(".waveform")).toBeVisible();
  await expect(editor.locator(".tl-scroll")).toBeHidden();
  const wave = (await editor.locator(".waveform canvas").first().boundingBox())!;
  await expect(editor.locator(".waveform .muted")).toHaveText("10 s");
  await spread(wave.x + wave.width / 2, wave.y + wave.height / 2, 80, 240, "x");
  await expect(editor.locator(".waveform .muted")).not.toHaveText("10 s");

  // Vertical: solo la línea de tiempo, y se recuerda al volver a abrir.
  await page.getByTestId("editor-view").getByRole("radio", { name: "Vertical" }).click();
  await expect(editor.locator(".waveform")).toBeHidden();
  const tl = (await editor.locator(".tl-scroll").boundingBox())!;
  await expect(editor.locator(".side-scale .muted")).toHaveText("40 px/s");
  await spread(tl.x + 50, tl.y + tl.height / 2, 60, 200, "y");
  await expect(editor.locator(".side-scale .muted")).not.toHaveText("40 px/s");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page
    .locator(".st-row")
    .first()
    .getByRole("button", { name: /Editar la letra/ })
    .click();
  await expect(page.getByTestId("editor-view").getByRole("radio", { name: "Vertical" })).toHaveAttribute("aria-checked", "true");
  expect(errors).toEqual([]);
  await ctx.close();
});
