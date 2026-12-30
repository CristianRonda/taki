import { defineConfig, devices } from "@playwright/test";

// Prueba el sitio ya armado (bash scripts/build-site.sh) servido como en Cloudflare.
// 4341 y no 4340: así la prueba corre aunque tengas el sitio abierto con serve-site (4340).
const port = Number(process.env.TAKI_SITE_PORT ?? 4341);

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  // Pocos a la vez a propósito: Chromium headless dibuja el WebGL con SwiftShader, que usa
  // la CPU. Con la mitad de los núcleos (el valor por defecto) los navegadores se pelean la
  // CPU y solo crear el primer contexto WebGL de la página (la prueba de boot.ts) tarda más
  // de 10 s, así que la página llega tarde a data-enhance y la prueba que la baja entera se
  // pasa de tiempo. Con dos, ese primer contexto tarda unos 3 s.
  workers: 2,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    // Chromium con el perfil del iPhone 14: así no hace falta instalar WebKit (igual que las e2e de la app).
    { name: "celular", use: { ...devices["iPhone 14"], defaultBrowserType: "chromium" } },
  ],
  webServer: {
    command: `bun scripts/serve-site.ts dist-site ${port}`,
    cwd: "../..",
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
