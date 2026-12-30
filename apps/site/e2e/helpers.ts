import { expect, type Page } from "@playwright/test";

// Sin GPU, el primer contexto WebGL de la página (la prueba de boot.ts, antes de poner
// data-enhance) tarda unos 3 s en SwiftShader, y montar la historia 3D otros tantos.
export const SOFTWARE_GL_MS = 15_000;

export const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Espera dos cuadros: el scroll ya se leyó (un cuadro) y lo que cambió ya se pintó (el otro).
export const nextFrames = (page: Page) =>
  page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

// Espera a que boot.ts decida los efectos y, si hay 3D, a que la historia ya escuche el
// scroll: Lenis toma el scroll al arrancar, y un scroll de la prueba antes de eso se pierde.
export async function settle(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("data-enhance", /on|off/, { timeout: SOFTWARE_GL_MS });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          if (document.documentElement.dataset.enhance === "off") return true;
          return Boolean(document.querySelector<HTMLElement>("[data-story]")?.dataset.story3d);
        }),
      { timeout: SOFTWARE_GL_MS },
    )
    .toBe(true);
}

// Lleva el scroll a una posición exacta; «instant» porque Lenis intercepta el scroll suave.
export async function scrollToY(page: Page, y: number) {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
  await nextFrames(page);
}

// Lleva el scroll a una fracción del recorrido de «Cómo funciona».
export async function scrollStory(page: Page, f: number) {
  await page.evaluate((f) => {
    const s = document.querySelector<HTMLElement>("[data-testid=story]")!;
    const top = s.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + (s.offsetHeight - window.innerHeight) * f, behavior: "instant" });
  }, f);
  await nextFrames(page);
}
