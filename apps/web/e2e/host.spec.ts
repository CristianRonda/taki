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
  const leo = await phone(browser, baseURL!);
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
  // …y la vuelve a agregar desde «Ya cantadas en esta compu»
  await leo.getByRole("tab", { name: "Agregar" }).click();
  await leo.getByPlaceholder("Busca por canción o artista").fill(leoTitle);
  const hit = leo.locator(".song-list li", { hasText: leoTitle });
  await expect(hit.first()).toBeVisible();
  await hit.first().getByRole("button", { name: "Agregar" }).click();
  await expect(rowOf(sofi, "Leo")).toBeVisible();

  // Jugadores frecuentes: al escribir «Le» aparece Leo para autocompletar
  const nuevo = await phone(browser, baseURL!);
  await nuevo.goto("/join");
  await nuevo.getByPlaceholder("Ej. Ana").fill("Le");
  await expect(nuevo.getByLabel("Ya cantaron antes")).toContainText("Leo");

  // Pasar el control: Sofi se lo da a Leo
  await sofi.getByRole("tab", { name: "Anfitrión" }).click();
  await sofi.getByRole("button", { name: /Personas/ }).click();
  await sofi.locator(".row", { hasText: "Leo" }).getByRole("button", { name: "Hacer anfitrión" }).click();
  await expect(leo.getByTestId("me")).toContainText("Anfitrión");
  await expect(sofi.getByTestId("me")).not.toContainText("Anfitrión");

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

  expect(errors).toEqual([]);
});
