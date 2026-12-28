import { expect, test } from "@playwright/test";
import { capture } from "./support/annotate";

// La app de escritorio después del Doctor: ¿la TV va en la ventana o en el navegador?
// La app abre `/tv?app=1`; en el navegador normal estas pantallas no salen.

const TV = { width: 1600, height: 900 };

test("la app de escritorio", async ({ browser, baseURL }) => {
  const tv = await (await browser.newContext({ baseURL, viewport: TV })).newPage();
  await tv.goto("/tv?app=1");
  await tv.getByTestId("open-room").click();
  await expect(tv.getByTestId("launch")).toBeVisible();
  await capture(tv, "tv-donde", [
    { box: tv.getByTestId("launch-here"), n: 1 },
    { box: tv.getByTestId("launch-browser"), n: 2 },
    { box: tv.getByTestId("launch-tv-url"), n: 3 },
  ]);
  await tv.getByTestId("launch-browser").click();
  await expect(tv.getByTestId("running")).toBeVisible();
  await capture(tv, "tv-corriendo", [
    { box: tv.getByTestId("running-browser"), n: 1 },
    { box: tv.getByTestId("running-here"), n: 2 },
  ]);
});
