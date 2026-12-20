import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Levanta el servidor real (Rust) en modo demo, con datos en una carpeta temporal.
const port = Number(process.env.TAKI_E2E_PORT ?? 7788);
const external = process.env.TAKI_E2E_URL;

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: external ?? `http://localhost:${port}`,
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 900 } } }],
  webServer: external
    ? undefined
    : {
        command: `cargo run -q -p taki-server -- serve --port ${port} --no-auto-update`,
        cwd: "../..",
        url: `http://localhost:${port}/api/health`,
        timeout: 300_000,
        reuseExistingServer: false,
        env: {
          TAKI_DEMO: "1",
          TAKI_DEMO_DELAY_MS: "600",
          TAKI_DATA_DIR: mkdtempSync(join(tmpdir(), "taki-e2e-")),
          TAKI_WEB_DIR: "apps/web/dist",
          TAKI_PUBLIC_HOST: "localhost",
        },
      },
});
