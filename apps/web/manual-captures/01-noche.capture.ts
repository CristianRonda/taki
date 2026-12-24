import { expect, test, type Browser, type Page } from "@playwright/test";
import { capture } from "./support/annotate";

// Una noche de punta a punta, como la cuenta el manual: la TV y el Doctor, Ana
// entra como anfitriona, Diego y Majo se suman, agregan canciones, cantan,
// reaccionan, votan y miran su noche. Las capturas del celular son de 390×844.

const CEL = { width: 390, height: 844 };
const TV = { width: 1600, height: 900 };

async function phone(browser: Browser, baseURL: string): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL,
    viewport: CEL,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    permissions: ["microphone"],
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  });
  return ctx.newPage();
}

async function join(p: Page, path: string, name: string, character?: string, shot?: string) {
  await p.goto(path);
  await p.getByPlaceholder("Ej. Ana").fill(name);
  if (character) await p.getByTestId(`char-${character}`).click();
  if (shot)
    await capture(p, shot, [
      { box: p.getByPlaceholder("Ej. Ana"), n: 1 },
      { box: p.getByTestId(`char-${character ?? "oso"}`), n: 2 },
      { box: p.getByRole("button", { name: "Entrar" }), n: 3 },
    ]);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByTestId("me")).toContainText(name);
}

async function addLink(p: Page, url: string) {
  await p.getByTestId("dock-add").click();
  await p.getByTestId("add-link").click();
  await p.getByPlaceholder("https://youtu.be/…").fill(url);
  await p.getByRole("button", { name: "Agregar a la cola" }).click();
}

const closeSheet = async (p: Page, id: string) => {
  await p.getByTestId(id).getByRole("button", { name: "Cerrar" }).click();
  await expect(p.getByTestId(id)).toHaveCount(0);
};

test("una noche de karaoke", async ({ browser, baseURL }) => {
  const tvCtx = await browser.newContext({ baseURL, viewport: TV });
  const tv = await tvCtx.newPage();

  // La TV abre con el Doctor
  await tv.goto("/tv");
  await expect(tv.locator('[data-check="data_dir"]')).toHaveAttribute("data-status", "ok");
  await capture(tv, "tv-doctor", [
    { box: tv.locator('[data-check="data_dir"]'), n: 1 },
    { box: tv.getByTestId("open-room"), n: 2 },
  ]);
  await tv.getByTestId("open-room").click();
  await expect(tv.getByText("¿Quién manda?")).toBeVisible();
  await capture(tv, "tv-bienvenida", [{ box: tv.getByTestId("host-qr"), n: 1 }]);
  const hostUrl = new URL((await tv.getByTestId("host-qr").getAttribute("data-url"))!);

  // Ana entra como anfitriona
  const ana = await phone(browser, baseURL!);
  await join(ana, hostUrl.pathname + hostUrl.search, "Ana", "oso", "cel-unirse");
  await expect(ana.getByTestId("host-setup")).toBeVisible();
  await capture(ana, "cel-armar-noche", [], { tall: true });
  await expect(tv.getByText("¿A qué jugamos hoy?")).toBeVisible();
  await capture(tv, "tv-armar-noche");
  await ana.getByRole("button", { name: "Los 90" }).click();
  await ana.getByTestId("open-for-all").click();
  await expect(tv.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);
  await capture(tv, "tv-sala", [
    { box: tv.getByTestId("room-code"), n: 1 },
    { box: tv.getByTestId("players"), n: 2 },
  ]);

  // Diego y Majo se suman
  const diego = await phone(browser, baseURL!);
  await join(diego, "/join", "Diego", "zorro");
  const majo = await phone(browser, baseURL!);
  await join(majo, "/join", "Majo", "monstruo");

  // Agregar: la hoja con el buscador
  await ana.getByTestId("dock-add").click();
  await expect(ana.getByTestId("add-sheet")).toBeVisible();
  await ana.waitForTimeout(800);
  await capture(ana, "cel-agregar", [
    { box: ana.getByPlaceholder("Canción, artista o link"), n: 1 },
    { box: ana.getByTestId("add-link"), n: 2 },
  ]);
  await ana.getByTestId("add-link").click();
  await ana.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/dQw4w9WgXcQ");
  await capture(ana, "cel-pegar-link", [{ box: ana.getByRole("button", { name: "Agregar a la cola" }), n: 1 }]);
  await ana.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(ana.getByTestId("queue-peek")).toContainText("Tú");
  await closeSheet(ana, "add-sheet");

  // Diego pide la misma: dúo
  await addLink(diego, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await expect(diego.getByRole("dialog")).toContainText("¡Esta ya la tenemos!");
  await capture(diego, "cel-repetida", [{ box: diego.getByRole("button", { name: "Unirme a Ana como dúo" }), n: 1 }]);
  await diego.getByRole("button", { name: "Unirme a Ana como dúo" }).click();
  await addLink(majo, "https://youtu.be/9bZkp7q19f0");
  await closeSheet(majo, "add-sheet");
  await addLink(diego, "https://youtu.be/kJQP7kiw5Fk");
  await closeSheet(diego, "add-sheet").catch(() => {});

  // La cola: asomando, entera y con opciones
  await expect(tv.getByTestId("queue")).toContainText("Lista", { timeout: 20_000 });
  await capture(tv, "tv-cola");
  await capture(majo, "cel-cola-asoma", [{ box: majo.getByTestId("queue-peek"), n: 1 }]);
  await majo.getByTestId("queue-toggle").click();
  await expect(majo.getByTestId("phone-queue")).toBeVisible();
  await majo.waitForTimeout(400);
  await capture(majo, "cel-cola", [{ box: majo.locator(".q-hint"), n: 1 }]);
  await majo
    .locator(".q-item", { hasText: "Tú" })
    .getByRole("button", { name: /Más opciones/ })
    .click();
  await capture(majo, "cel-cola-opciones", [{ box: majo.locator(".q-item.open .q-actions"), n: 1 }]);
  await majo
    .locator(".q-item", { hasText: "Tú" })
    .getByRole("button", { name: /Más opciones/ })
    .click();
  await majo.getByTestId("queue-toggle").click();

  // La pantalla de inicio de Ana: la noche por empezar
  await capture(ana, "cel-inicio-anfitrion", [
    { box: ana.getByRole("button", { name: "Empezar la noche" }), n: 1 },
    { box: ana.getByTestId("dock-night"), n: 2 },
    { box: ana.getByTestId("dock-add"), n: 3 },
    { box: ana.getByTestId("dock-host"), n: 4 },
  ]);

  // El menú del anfitrión
  await ana.getByTestId("dock-host").click();
  await expect(ana.getByTestId("host-sheet")).toBeVisible();
  await ana.waitForTimeout(400);
  await capture(ana, "cel-anfitrion", [], { tall: true });
  await closeSheet(ana, "host-sheet");
  // Lo que ve quien no es anfitrión
  await majo.getByTestId("dock-host").click();
  await expect(majo.getByTestId("host-sheet")).toBeVisible();
  await majo.waitForTimeout(400);
  await capture(majo, "cel-quien-manda", [{ box: majo.getByTestId("ask-host"), n: 1 }]);
  await closeSheet(majo, "host-sheet");

  // Empieza la noche: a Ana le toca
  await ana.getByRole("button", { name: "Empezar la noche" }).click();
  await expect(tv.getByTestId("up-next")).toContainText("Ana");
  await capture(tv, "tv-te-toca");
  await capture(ana, "cel-te-toca", [{ box: ana.getByTestId("ready"), n: 1 }]);
  await ana.getByTestId("ready").click();
  await expect(tv.getByTestId("lyric-current")).not.toHaveText("♪ ♪ ♪", { timeout: 10_000 });
  await expect(ana.locator(".mic-orb")).toBeVisible({ timeout: 10_000 });
  await ana.waitForTimeout(1500);
  await capture(ana, "cel-cantando", [
    { box: ana.getByTestId("mic-lyric"), n: 1 },
    { box: ana.getByRole("button", { name: "Ajustar letra" }), n: 2 },
  ]);

  // Majo reacciona y vota mientras cantan
  await majo.getByRole("button", { name: "Fuego", exact: true }).click();
  await majo.waitForTimeout(1100);
  await majo
    .getByRole("button", { name: "Aplausos" })
    .click()
    .catch(() => {});
  await tv.waitForTimeout(400);
  await capture(tv, "tv-cantando", [{ box: tv.getByTestId("lyric-current"), n: 1 }]);
  await capture(majo, "cel-escenario", [
    { box: majo.getByTestId("now-playing").locator(".stage-title"), n: 1 },
    { box: majo.getByTestId("react-bar"), n: 2 },
  ]);
  for (const who of ["Ana", "Diego"])
    await majo
      .getByRole("radiogroup", { name: `Estrellas para ${who}` })
      .getByRole("radio", { name: "4 estrellas" })
      .click();
  await capture(majo, "cel-voto", [{ box: majo.getByRole("button", { name: "Enviar voto" }), n: 1 }], {
    tall: true,
  });
  await majo.getByRole("button", { name: "Enviar voto" }).click();

  // Termina la canción: resultados
  await tv.evaluate(() => {
    const a = document.querySelector("audio")!;
    a.currentTime = Math.max(0, a.duration - 0.5);
  });
  await expect(tv.getByTestId("results")).toBeVisible({ timeout: 10_000 });
  await tv.waitForTimeout(1500);
  await capture(tv, "tv-resultados", [{ box: tv.getByTestId("ranking"), n: 1 }]);
  await expect(ana.getByText("Tus dos calificaciones")).toBeVisible({ timeout: 15_000 });
  await capture(ana, "cel-mis-resultados", [{ box: ana.getByTestId("reveal-tv"), n: 1 }], { tall: true });
  await ana.getByTestId("reveal-tv").click();
  await expect(tv.getByTestId("reveal")).toContainText("Majo", { timeout: 8_000 });
  await capture(tv, "tv-revelar");
  await majo.getByTestId("skip-break").click();
  await expect(tv.getByTestId("reveal")).toHaveCount(0, { timeout: 5_000 });

  // Mi noche
  await ana.getByTestId("dock-night").click({ timeout: 15_000 });
  await expect(ana.getByTestId("my-night")).toBeVisible();
  await ana.waitForTimeout(600);
  await capture(ana, "cel-mi-noche", [{ box: ana.getByTestId("share-night"), n: 1 }]);
  await ana.keyboard.press("Escape");

  // Los Premios
  await ana.getByTestId("dock-host").click();
  await ana.getByTestId("start-awards").click();
  await expect(tv.getByTestId("awards")).toBeVisible();
  await expect(majo.getByTestId("awards-vote")).toBeVisible();
  await capture(majo, "cel-premios", [], { tall: true });
  await majo.locator(".nominee-btn:not([disabled])").first().click();
  await tv.waitForTimeout(600);
  await capture(tv, "tv-premios");
  await ana.getByRole("button", { name: "Cerrar Los Premios" }).click();
});
