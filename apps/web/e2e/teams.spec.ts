import { devices, expect, test, type Browser, type Page } from "@playwright/test";

// Modo Equipos de punta a punta: TV + cuatro celulares, dos equipos, en modo demo.

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL, permissions: ["microphone"] });
  return ctx.newPage();
}
const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/gallery/teams-${name}.png` });

async function join(p: Page, path: string, name: string) {
  await p.goto(path);
  await p.getByPlaceholder("Ej. Ana").fill(name);
  await p.getByRole("button", { name: "Entrar" }).click();
}

async function propose(p: Page, url: string) {
  await p.getByTestId("propose-search").fill(url);
  await p.getByRole("button", { name: "Proponer este link" }).click();
}

test("una noche por equipos: armar, proponer, sortear, cantar, votar y ganar", async ({ page: tv, browser, baseURL }) => {
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));

  await tv.goto("/tv");
  await tv.getByTestId("open-room").click();
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // 1. Ana elige «Equipos» y abre la sala; entran los demás y eligen equipo
  const ana = await phone(browser, baseURL!);
  ana.on("pageerror", (e) => errors.push(e.message));
  await join(ana, hostUrl.pathname + hostUrl.search, "Ana");
  await expect(ana.getByTestId("host-setup")).toBeVisible();
  await ana.getByRole("radio", { name: /^Equipos/ }).click();
  await ana.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("tv-teams-forming")).toBeVisible();
  await expect(ana.getByTestId("phone-team-pick")).toBeVisible();

  const people = [ana];
  for (const name of ["Diego", "Majo", "Luis"]) {
    const p = await phone(browser, baseURL!);
    p.on("pageerror", (e) => errors.push(e.message));
    await join(p, "/join", name);
    await expect(p.getByTestId("phone-team-pick")).toBeVisible();
    people.push(p);
  }
  const [, diego, majo, luis] = people;
  // Los que entraron después ya quedaron en el equipo más chico; igual se pueden cambiar.
  await ana.getByTestId("team-0").click();
  await diego.getByTestId("team-1").click();
  await majo.getByTestId("team-0").click();
  await luis.getByTestId("team-1").click();
  await expect(majo.getByTestId("team-0")).toContainText("TU EQUIPO");
  await expect(tv.getByTestId("team-card-0")).toContainText("Majo");
  await shot(tv, "tv-01-forming");
  await shot(majo, "ph-01-pick");

  // 2. A proponer: una canción por equipo
  await ana.getByTestId("teams-next").click();
  await expect(tv.getByTestId("tv-teams-proposing")).toBeVisible();
  await propose(ana, "https://youtu.be/aaaaaaaaaaa");
  await propose(diego, "https://youtu.be/bbbbbbbbbbb");
  await expect(ana.getByText("1 de 4 propuestas")).toBeVisible();
  await expect(diego.getByText("1 de 4 propuestas")).toBeVisible();
  await shot(tv, "tv-02-proposing");
  await shot(ana, "ph-02-propose");

  // 3. ¡Sortear! La TV hace la animación y sola pasa a las rondas
  await ana.getByTestId("teams-next").click();
  await expect(tv.getByTestId("tv-teams-draw")).toBeVisible();
  await expect(tv.getByTestId("tv-teams-rounds")).toBeVisible({ timeout: 30_000 });
  await shot(tv, "tv-03-rounds");
  await expect(ana.getByTestId("teams-next")).toHaveText("¡Empezar la ronda 1!");

  // 4. Ronda 1: Ana y Diego (los primeros de cada equipo). Primero se calibra el micrófono.
  await ana.getByTestId("teams-next").click();
  await expect(tv.getByTestId("tv-teams-round")).toBeVisible({ timeout: 20_000 });
  await expect(ana.getByTestId("calibrate")).toBeVisible();
  await shot(ana, "ph-03-calibrate");
  await ana.getByRole("button", { name: "Ahora no" }).click();
  await diego.getByRole("button", { name: "Ahora no" }).click();
  await expect(ana.getByTestId("ready")).toBeVisible();
  await ana.getByTestId("ready").click();
  await expect(tv.getByTestId("teams-podium")).toBeVisible();
  await tv.waitForTimeout(3500);
  await shot(tv, "tv-04-round");
  await shot(majo, "ph-04-watch");

  // 5. Se acaba la canción: el público vota (por tu equipo no se puede)
  await tv.keyboard.press("s");
  await expect(majo.getByTestId("phone-vote")).toBeVisible({ timeout: 10_000 });
  await shot(tv, "tv-05-round-over");
  const ids = await majo.locator("[data-testid^=vote-]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!));
  expect(ids).toHaveLength(2);
  // Majo puede votar por su propio equipo (Ana); Ana no puede votar por sí misma.
  await expect(majo.locator("[data-testid^=vote-]").first()).toBeEnabled();
  await expect(ana.getByTestId(ids[0])).toBeDisabled();
  await shot(majo, "ph-05-vote");
  for (const [p, k] of [
    [majo, 0],
    [luis, 0],
    [ana, 1],
  ] as const) {
    await p.getByTestId(ids[k]).click();
    await p.getByTestId("team-vote").click();
  }
  // Diego omite la votación.
  await diego.getByTestId("team-vote-skip").click();
  await expect(diego.getByTestId("team-vote")).toHaveText("Omitiste esta votación");
  await expect(tv.getByTestId("tv-teams-scoreboard")).toBeVisible({ timeout: 10_000 });
  await tv.waitForTimeout(1500);
  await shot(tv, "tv-06-scoreboard");
  await shot(ana, "ph-06-scoreboard");

  // 6. Ronda 2 se salta (nadie suma) y luego «¿Quién ganó?»
  await ana.getByTestId("teams-next").click();
  await expect(tv.getByTestId("tv-teams-round")).toBeVisible();
  await tv.keyboard.press("s");
  await expect(tv.getByTestId("tv-teams-scoreboard")).toBeVisible({ timeout: 10_000 });
  await ana.getByTestId("teams-next").click();
  // Con empate viene el desempate; si no, el final.
  await expect(tv.getByTestId("tv-teams-final").or(tv.getByTestId("tv-teams-round"))).toBeVisible({ timeout: 10_000 });
  if (await tv.getByTestId("tv-teams-final").isVisible()) {
    await tv.waitForTimeout(12_000);
    await shot(tv, "tv-07-final");
    await expect(ana.getByTestId("phone-watch")).toContainText("Ganó");
    // La imagen para redes con el resultado del equipo.
    await ana.getByTestId("share-result").click();
    await expect(ana.getByTestId("share-img")).toBeVisible();
    await ana.getByTestId("share-img").screenshot({ path: "test-results/gallery/teams-share.png" });
  }
  expect(errors).toEqual([]);
});
