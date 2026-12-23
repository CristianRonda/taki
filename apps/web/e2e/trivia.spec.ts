import { devices, expect, test, type Browser, type Page } from "@playwright/test";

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

  // 9. Otra partida: vuelve a «Arma la trivia» con los mismos equipos y arranca sin armarlos
  await ana.getByTestId("trivia-again").click();
  await expect(ana.getByTestId("phone-trivia-setup")).toBeVisible();
  await expect(tv.getByTestId("tv-trivia-setup")).toContainText("Diego");
  await ana.getByTestId("trivia-start").click();
  await expect(tv.getByTestId("tv-trivia-loading")).toBeVisible();
  expect(errors).toEqual([]);
});
