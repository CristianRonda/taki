import { devices, expect, test, type Browser, type Page } from "@playwright/test";

// Lo que la noche completa (night.spec.ts) no toca: mover y quitar de la cola,
// biblioteca, jugadores frecuentes, pasar el control y saltar.
// Tiene su propio servidor en modo demo (ver playwright.config.ts).

async function phone(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL });
  const p = await ctx.newPage();
  p.on("dialog", (d) => d.accept()); // «¿Saltar?», «¿Pasarle el control?»
  return p;
}

async function join(p: Page, path: string, name: string) {
  await p.goto(path);
  await p.getByPlaceholder("Ej. Ana").fill(name);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByTestId("me")).toContainText(name);
}

const rowOf = (p: Page, singer: string) => p.locator(".q-item", { hasText: singer });

async function addLink(p: Page, url: string) {
  await p.getByRole("tab", { name: "Agregar" }).click();
  await p.getByTestId("add-link").click();
  await p.getByPlaceholder("https://youtu.be/…").fill(url);
  await p.getByRole("button", { name: "Agregar a la cola" }).click();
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
  await sofi.getByRole("tab", { name: /Cola/ }).click();
  await expect(rowOf(sofi, "Leo")).toBeVisible();
  await expect(rowOf(sofi, "Tú")).toBeVisible(); // en tu celular, tus canciones dicen «Tú»

  // Mover: la anfitriona sube su canción por encima de la de Leo
  const order = async () =>
    (await sofi.locator(".q-item").allTextContents()).map((t) => (t.includes("Tú") ? "S" : t.includes("Leo") ? "L" : "-"));
  expect((await order()).filter((x) => x !== "-")).toEqual(["L", "S"]);
  await rowOf(sofi, "Tú").getByRole("button", { name: "Subir" }).click();
  await expect.poll(async () => (await order()).filter((x) => x !== "-")).toEqual(["S", "L"]);

  // Biblioteca: cuando la canción de Leo ya se bajó, aparece en la búsqueda
  const leoTitle = (await rowOf(sofi, "Leo").locator("b").first().textContent())!.trim();
  await expect(rowOf(sofi, "Leo")).not.toContainText(/Bajando|Preparando/i, { timeout: 30_000 });
  // Quitar: Leo quita su propia canción
  await leo.getByRole("tab", { name: /Cola/ }).click();
  await rowOf(leo, "Tú").getByRole("button", { name: "Quitar" }).click();
  await expect(rowOf(sofi, "Leo")).toHaveCount(0);
  // …y la vuelve a agregar desde el buscador
  await leo.getByRole("tab", { name: "Agregar" }).click();
  // Cambiar de muestra: al tocar otra canción, la anterior se calla y la nueva suena al toque
  const songs = leo.locator(".song-list li", { has: leo.getByRole("button", { name: /15 segundos|Parar la muestra/ }) });
  await expect.poll(() => songs.count(), { timeout: 30_000 }).toBeGreaterThan(1);
  await leo.screenshot({ path: "test-results/gallery/ph-02b-search.png" });
  await leo.getByTestId("add-link").click();
  await expect(leo.getByRole("dialog", { name: "Agrega una canción" })).toBeVisible();
  await leo.screenshot({ path: "test-results/gallery/ph-02c-link-sheet.png" });
  await leo.keyboard.press("Escape");
  await expect(leo.getByRole("dialog")).toHaveCount(0);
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
  await leo.getByPlaceholder("Busca por canción o artista").fill(leoTitle);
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

  // Jugadores frecuentes: al escribir «Le» aparece Leo para autocompletar
  const nuevo = await phone(browser, baseURL!);
  await nuevo.goto("/join");
  await nuevo.getByPlaceholder("Ej. Ana").fill("Le");
  await expect(nuevo.getByLabel("Ya cantaron antes")).toContainText("Leo");

  // Pedir el control: Leo se lo pide a Sofi; la primera vez dice que no
  await leo.getByRole("tab", { name: /Cola/ }).click();
  await leo.getByTestId("ask-host").click();
  await sofi.getByTestId("host-request").getByRole("button", { name: "Ahora no" }).click();
  await expect(leo.getByText("Sofi prefiere seguir mandando por ahora")).toBeVisible();

  // Pasar el control: Sofi se lo da a Leo desde «Personas»
  await sofi.getByRole("tab", { name: "Anfitrión" }).click();
  await sofi.getByRole("button", { name: /Personas/ }).click();
  await sofi.locator(".row", { hasText: "Leo" }).getByRole("button", { name: "Hacer anfitrión" }).click();
  await expect(leo.getByTestId("me")).toContainText("Anfitrión");
  await expect(sofi.getByTestId("me")).not.toContainText("Anfitrión");

  // Leo cierra la página: mientras vuelve, Sofi toma el control sin QR
  const leoCtx = leo.context();
  await leo.close();
  await expect(sofi.getByTestId("take-host")).toContainText("Leo se desconectó");
  await sofi.getByTestId("take-host").getByRole("button", { name: "Ser el anfitrión" }).click();
  await expect(sofi.getByTestId("me")).toContainText("Anfitrión");
  // Vuelve Leo (mismo celular): se lo pide a Sofi y ella se lo da
  leo = await leoCtx.newPage();
  leo.on("dialog", (d) => d.accept());
  await leo.goto("/phone");
  await expect(leo.getByTestId("me")).toContainText("Leo");
  await leo.getByRole("tab", { name: /Cola/ }).click();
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
  if (await leo.getByTestId("mic").isVisible()) await leo.getByRole("button", { name: "Saltar mi canción" }).click();
  else await leo.getByRole("button", { name: "Saltar" }).first().click();
  await expect(tv.getByTestId("results")).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByTestId("next-up")).toContainText("Le toca a");
  await tv.waitForTimeout(700);
  await tv.screenshot({ path: "test-results/tv-next-up.png" });

  expect(errors).toEqual([]);
});
