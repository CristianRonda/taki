import { expect, test } from "@playwright/test";
import { settle } from "./helpers";

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } });

const isAudio = (url: string) => /\/audio\/(taki-loop\.(opus|m4a)|beats\.json)$/.test(url);

test("la música no se pide hasta que tocas el botón, suena al toque y pasa al loop", async ({ page }) => {
  const audio: string[] = [];
  page.on("request", (r) => {
    if (isAudio(r.url())) audio.push(r.url());
  });
  // El loop entero (el fetch) se queda esperando hasta que la prueba lo suelte: así se ve que
  // el <audio> ya suena mientras el loop todavía no está.
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(/\/audio\/taki-loop\./, async (r) => {
    if (r.request().resourceType() !== "media") await gate;
    await r.continue();
  });
  await page.goto("/");
  await settle(page);
  const toggle = page.getByTestId("music-toggle");
  const html = page.locator("html");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAccessibleName("Ponle música");
  expect(audio).toEqual([]);

  // Fase 1: suena el <audio> enseguida, sin esperar el loop.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAttribute("data-state", "on", { timeout: 1_500 });
  await expect(html).toHaveAttribute("data-music-source", "media");
  await expect(toggle).toHaveAccessibleName("Quitar música");
  expect(await page.evaluate(() => sessionStorage.getItem("taki-music"))).toBe("on");

  // Se apaga y se vuelve a prender mientras el loop sigue bajando.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAccessibleName("Ponle música");
  expect(await page.evaluate(() => sessionStorage.getItem("taki-music"))).toBe("off");
  await page.waitForTimeout(500);
  await toggle.click();
  await expect(toggle).toHaveAttribute("data-state", "on", { timeout: 1_500 });

  // Fase 2: llega el loop y le pasa la posta al <audio>.
  release();
  await expect(html).toHaveAttribute("data-music-source", "buffer", { timeout: 10_000 });
  await expect(toggle).toHaveAttribute("data-state", "on");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => sessionStorage.getItem("taki-music"))).toBe("off");
  await toggle.click();
  await expect(toggle).toHaveAttribute("data-state", "on");
  await expect(html).toHaveAttribute("data-music-source", "buffer");
});

test("si la música no baja, el botón vuelve a quedar apagado", async ({ page }) => {
  await page.route(/\/audio\/taki-loop\./, (r) => r.abort());
  await page.goto("/");
  await settle(page);
  const toggle = page.getByTestId("music-toggle");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", { timeout: 10_000 });
});
