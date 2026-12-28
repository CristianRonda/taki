import { devices, expect, test, type Browser, type Page } from "@playwright/test";

// Lo que la noche completa (night.spec.ts) no toca: mover y quitar de la cola,
// biblioteca, jugadores frecuentes, pasar el control y saltar.
// Tiene su propio servidor en modo demo (ver playwright.config.ts).

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL });
  const p = await ctx.newPage();
  return p;
}

async function join(p: Page, path: string, name: string) {
  await p.goto(path);
  await p.getByPlaceholder("Ej. Ana").fill(name);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByTestId("me")).toContainText(name);
}

const rowOf = (p: Page, singer: string) => p.locator(".q-item", { hasText: singer });

async function openQueue(p: Page) {
  const b = p.getByTestId("queue-toggle");
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}
async function closeQueue(p: Page) {
  const b = p.getByTestId("queue-toggle");
  if ((await b.getAttribute("aria-expanded")) === "true") await b.click();
}

async function addLink(p: Page, url: string) {
  await closeQueue(p);
  await p.getByTestId("dock-add").click();
  await p.getByTestId("add-link").click();
  await p.getByPlaceholder("https://youtu.be/…").fill(url);
  await p.getByRole("button", { name: "Agregar a la cola" }).click();
  // La hoja de agregar queda abierta para pedir otra; aquí se cierra.
  await p.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click();
  await expect(p.getByTestId("add-sheet")).toHaveCount(0);
}

test("el anfitrión maneja la cola, la biblioteca y el control", async ({ page: tv, browser, baseURL }) => {
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(e.message));

  await tv.goto("/tv");
  await expect(tv.locator('[data-check="data_dir"]')).toHaveAttribute("data-status", "ok");
  await tv.getByTestId("open-room").click();
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // Sofi toma el control con el QR y abre la sala; Leo entra normal
  const sofi = await phone(browser, baseURL!);
  await join(sofi, hostUrl.pathname + hostUrl.search, "Sofi");
  await expect(sofi.getByTestId("me")).toContainText("Anfitrión");
  await sofi.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);
  let leo = await phone(browser, baseURL!);
  await join(leo, "/join", "Leo");

  // Cada uno agrega una canción distinta
  await addLink(leo, "https://youtu.be/LeoLeoLeo01");
  await addLink(sofi, "https://youtu.be/SofiSofi001");
  await openQueue(sofi);
  await expect(rowOf(sofi, "Leo")).toBeVisible();
  await expect(rowOf(sofi, "Tú")).toBeVisible(); // en tu celular, tus canciones dicen «Tú»

  // Mover: la anfitriona sube su canción por encima de la de Leo
  const order = async () =>
    (await sofi.locator(".q-item").allTextContents()).map((t) => (t.includes("Tú") ? "S" : t.includes("Leo") ? "L" : "-"));
  expect((await order()).filter((x) => x !== "-")).toEqual(["L", "S"]);
  await rowOf(sofi, "Tú")
    .getByRole("button", { name: /Más opciones/ })
    .click();
  await rowOf(sofi, "Tú").getByRole("button", { name: "Subir" }).click();
  await expect.poll(async () => (await order()).filter((x) => x !== "-")).toEqual(["S", "L"]);

  // Biblioteca: cuando la canción de Leo ya se bajó, aparece en la búsqueda
  const leoTitle = (await rowOf(sofi, "Leo").locator(".q-t").first().textContent())!.trim();
  await expect(rowOf(sofi, "Leo")).not.toContainText(/Bajando|Preparando/i, { timeout: 30_000 });
  // Quitar: Leo quita su propia canción
  await openQueue(leo);
  await rowOf(leo, "Tú")
    .getByRole("button", { name: /Más opciones/ })
    .click();
  await rowOf(leo, "Tú").getByRole("button", { name: "Quitar" }).click();
  await expect(rowOf(sofi, "Leo")).toHaveCount(0);
  // …y la vuelve a agregar desde el buscador
  await closeQueue(leo);
  await leo.getByTestId("dock-add").click();
  // Cambiar de muestra: al tocar otra canción, la anterior se calla y la nueva suena al toque
  const songs = leo.locator(".song-list li", { has: leo.getByRole("button", { name: /15 segundos|Parar la muestra/ }) });
  await expect.poll(() => songs.count(), { timeout: 30_000 }).toBeGreaterThan(1);
  await leo.screenshot({ path: "test-results/gallery/ph-02b-search.png" });
  await leo.getByTestId("add-link").click();
  await expect(leo.getByRole("dialog", { name: "Pega el link de YouTube" })).toBeVisible();
  await leo.screenshot({ path: "test-results/gallery/ph-02c-link-sheet.png" });
  await leo.keyboard.press("Escape");
  await expect(leo.getByRole("dialog", { name: "Pega el link de YouTube" })).toHaveCount(0);
  await expect(leo.getByTestId("add-sheet")).toBeVisible(); // la hoja de agregar sigue
  await songs
    .nth(0)
    .getByRole("button", { name: /Escuchar 15 segundos/ })
    .click();
  await songs
    .nth(1)
    .getByRole("button", { name: /Escuchar 15 segundos/ })
    .click();
  await leo.waitForTimeout(800);
  await expect(songs.nth(1).getByRole("button", { name: /Parar la muestra/ })).toBeVisible();
  await expect(songs.nth(0).getByRole("button", { name: /Escuchar 15 segundos/ })).toBeVisible();
  await songs
    .nth(1)
    .getByRole("button", { name: /Parar la muestra/ })
    .click();
  await leo.getByPlaceholder("Canción, artista o link").fill(leoTitle);
  const hit = leo.locator(".song-list li", { hasText: leoTitle });
  await expect(hit.first()).toBeVisible();
  // Escuchar 15 s antes de pedirla: el botón suena y se vuelve a tocar para parar
  const preview = hit.first().getByRole("button", { name: /Escuchar 15 segundos/ });
  await preview.click();
  await expect(hit.first().getByRole("button", { name: /Parar la muestra/ })).toHaveAttribute("aria-pressed", "true");
  await hit
    .first()
    .getByRole("button", { name: /Parar la muestra/ })
    .click();
  await expect(preview).toHaveAttribute("aria-pressed", "false");
  // YouTube: la misma búsqueda trae lo de YouTube y avisa que ya la tienes
  // (esa se agrega desde la biblioteca, sin volver a bajarla).
  const yt = leo.getByTestId("yt-results").locator("[data-yt]", { hasText: "Ya la tienes" });
  await expect(yt.first()).toBeVisible();
  await expect(yt.first().getByRole("button", { name: /ya la tienes, no se vuelve a bajar/ })).toBeVisible();
  await yt.first().scrollIntoViewIfNeeded();
  await leo.screenshot({ path: "test-results/gallery/ph-02d-youtube.png" });
  await hit.first().getByRole("button", { name: "Agregar" }).click();
  await expect(rowOf(sofi, "Leo")).toBeVisible();
  await expect(leo.getByTestId("add-sheet")).toBeVisible(); // sigue abierta para agregar otra
  await leo.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click();
  await expect(leo.getByTestId("add-sheet")).toHaveCount(0);

  // Jugadores frecuentes: al escribir «Le» aparece Leo para autocompletar
  const nuevo = await phone(browser, baseURL!);
  await nuevo.goto("/join");
  await nuevo.getByPlaceholder("Ej. Ana").fill("Le");
  await expect(nuevo.getByLabel("Ya cantaron antes")).toContainText("Leo");

  // Pedir el control: Leo se lo pide a Sofi; la primera vez dice que no
  await leo.getByTestId("dock-host").click();
  await leo.getByTestId("ask-host").click();
  await sofi.getByTestId("host-request").getByRole("button", { name: "Ahora no" }).click();
  await expect(leo.getByText("Sofi prefiere seguir mandando por ahora")).toBeVisible();

  // Pasar el control: Sofi se lo da a Leo desde «Personas»
  await closeQueue(sofi);
  await sofi.getByTestId("dock-host").click();
  await sofi.getByTestId("person-Leo").getByRole("button", { name: "Hacer anfitrión a Leo" }).click();
  await expect(sofi.getByTestId("confirm")).toContainText("¿Pasarle el control a Leo?");
  await sofi.screenshot({ path: "test-results/ph-confirm.png" });
  await sofi.getByTestId("confirm-ok").click();
  await expect(leo.getByTestId("me")).toContainText("Anfitrión");
  await expect(sofi.getByTestId("me")).not.toContainText("Anfitrión");

  // Leo cierra la página: mientras vuelve, Sofi toma el control sin QR
  const leoCtx = leo.context();
  await leo.close();
  // (La sala espera 10 s por si vuelve antes de darlo por ido.)
  await expect(sofi.getByTestId("take-host")).toContainText("Leo se desconectó", { timeout: 20_000 });
  await sofi.getByTestId("take-host").getByRole("button", { name: "Ser el anfitrión" }).click();
  await expect(sofi.getByTestId("me")).toContainText("Anfitrión");
  // Vuelve Leo (mismo celular): se lo pide a Sofi y ella se lo da
  leo = await leoCtx.newPage();
  await leo.goto("/phone");
  await expect(leo.getByTestId("me")).toContainText("Leo");
  await leo.getByTestId("dock-host").click();
  await leo.getByTestId("ask-host").click();
  await sofi.getByTestId("host-request").getByRole("button", { name: "Dárselo" }).click();
  await expect(leo.getByTestId("me")).toContainText("Anfitrión");

  // Saltar: Leo (anfitrión) arranca si hace falta y salta lo que esté sonando
  const start = leo.getByRole("button", { name: "Empezar la noche" });
  if (await start.isVisible()) await start.click();
  const turn = await Promise.race(
    [sofi, leo].map((p) =>
      p
        .getByTestId("ready")
        .waitFor({ timeout: 20_000 })
        .then(() => p),
    ),
  );
  await turn.getByTestId("ready").click();
  await expect(tv.getByTestId("lyric-current")).toBeVisible({ timeout: 15_000 });
  // Leo informa que la letra no calza y la salta de una vez
  await leo.locator('[data-testid="ctl-report"]:visible').first().click();
  await expect(leo.getByTestId("report-send")).toBeDisabled();
  await leo.getByTestId("report-lyricsOff").click();
  await leo.screenshot({ path: "test-results/ph-report.png" });
  await leo.getByTestId("report-send").click();
  await expect(leo.getByTestId("report-sent")).toBeVisible();
  await expect(tv.getByTestId("results")).toBeVisible({ timeout: 10_000 });
  // En la biblioteca queda «Informada», con quién lo dijo
  const lib = (await (await tv.request.get("/api/admin/songs?size=100")).json()) as {
    songs: { id: string; title: string; issues: string[]; report: { by: string; reason: string } | null }[];
  };
  const reported = lib.songs.filter((x) => x.issues.includes("reported"));
  expect(reported).toHaveLength(1);
  expect(reported[0].report).toMatchObject({ by: "Leo", reason: "lyricsOff" });
  await expect(tv.getByTestId("next-up")).toContainText("Le toca a");
  await tv.waitForTimeout(700);
  await tv.screenshot({ path: "test-results/tv-next-up.png" });
  // Sofi la vuelve a pedir desde la biblioteca: en la cola sale «Letra por revisar»
  await closeQueue(sofi);
  await sofi.getByTestId("dock-add").click();
  await sofi.getByPlaceholder("Canción, artista o link").fill(reported[0].title);
  await sofi.locator(".song-list li", { hasText: reported[0].title }).first().getByRole("button", { name: "Agregar" }).click();
  // …y a ella se le sugiere no cantarla ahora, con la opción de quitarla
  await expect(sofi.getByTestId("doubt-sheet")).toBeVisible();
  await sofi.screenshot({ path: "test-results/ph-lyrics-doubt-sheet.png" });
  await sofi.getByTestId("doubt-keep").click();
  await expect(sofi.getByTestId("doubt-sheet")).toHaveCount(0);
  await sofi.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click();
  await openQueue(sofi);
  await expect(sofi.getByTestId("q-doubt")).toBeVisible();
  await sofi.screenshot({ path: "test-results/ph-lyrics-doubt.png" });
  await tv.request.delete(`/api/admin/songs/${reported[0].id}/report`);
  // El anfitrión dice que ya está bien: se quita la marca
  await expect(sofi.getByTestId("q-doubt")).toHaveCount(0);
  await closeQueue(sofi);

  expect(errors).toEqual([]);
});
