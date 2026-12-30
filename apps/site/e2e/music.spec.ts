import { expect, test } from "@playwright/test";
import { settle } from "./helpers";

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } });

const isAudio = (url: string) => /\/audio\/(taki-loop\.(opus|m4a)|beats\.json)$/.test(url);

test("la música no se pide hasta que tocas el botón, y el botón la prende y la apaga", async ({ page }) => {
  const audio: string[] = [];
  page.on("request", (r) => {
    if (isAudio(r.url())) audio.push(r.url());
  });
  await page.goto("/");
  await settle(page);
  const toggle = page.getByTestId("music-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAccessibleName("Ponle música");
  expect(audio).toEqual([]);

  const track = page.waitForRequest((r) => /\/audio\/taki-loop\.(opus|m4a)$/.test(r.url()));
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await track;
  await expect(toggle).toHaveAttribute("data-state", "on", { timeout: 10_000 });
  await expect(toggle).toHaveAccessibleName("Quitar música");
  expect(await page.evaluate(() => sessionStorage.getItem("taki-music"))).toBe("on");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAccessibleName("Ponle música");
  expect(await page.evaluate(() => sessionStorage.getItem("taki-music"))).toBe("off");
});

test("si la música no baja, el botón vuelve a quedar apagado", async ({ page }) => {
  await page.route(/\/audio\/taki-loop\./, (r) => r.abort());
  await page.goto("/");
  await settle(page);
  const toggle = page.getByTestId("music-toggle");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", { timeout: 10_000 });
});
