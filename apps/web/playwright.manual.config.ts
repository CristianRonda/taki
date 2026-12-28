import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Capturas del manual de usuario (apps/manual): el servidor real en modo demo, con
// datos en una carpeta temporal (cada corrida parte de la sala vacía y produce las
// mismas imágenes). No es una suite de pruebas: cada «test» recorre un flujo y
// guarda capturas marcadas en apps/manual/src/assets/capturas/. Corre cuando
// cambia una pantalla: `bun run manual:capturas` (usa la web compilada).
const port = Number(process.env.TAKI_MANUAL_PORT ?? 7795);

export default defineConfig({
  testDir: "manual-captures",
  testMatch: "**/*.capture.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "es-EC",
    timezoneId: "America/Guayaquil",
    colorScheme: "dark",
    trace: "off",
    // Micrófono falso (un pitido) para la pantalla de quien canta; sin sonido en la compu.
    launchOptions: {
      args: [
        "--autoplay-policy=no-user-gesture-required",
        "--disable-audio-output",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
      ],
    },
  },
  webServer: {
    command: `cargo run -q -p taki-server -- serve --port ${port} --no-auto-update`,
    cwd: "../..",
    url: `http://localhost:${port}/api/health`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: {
      TAKI_DEMO: "1",
      TAKI_DEMO_DELAY_MS: "400",
      TAKI_DEMO_SONGS: "8",
      TAKI_DATA_DIR: mkdtempSync(join(tmpdir(), "taki-manual-")),
      TAKI_WEB_DIR: "apps/web/dist",
      // En las capturas sale una IP de ejemplo, no la de la casa (la TV necesita una IP).
      TAKI_PUBLIC_HOST: "192.168.0.10",
      TAKI_HTTPS_PORT: String(port + 1000),
      TAKI_GROQ_KEY: "",
    },
  },
});
