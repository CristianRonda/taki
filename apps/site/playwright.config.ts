import { defineConfig, devices } from "@playwright/test";

// Prueba el sitio ya armado (bash scripts/build-site.sh) servido como en Cloudflare.
// 4341 y no 4340: así la prueba corre aunque tengas el sitio abierto con serve-site (4340).
const port = Number(process.env.TAKI_SITE_PORT ?? 4341);

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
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
