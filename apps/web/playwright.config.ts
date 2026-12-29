import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Cada archivo de prueba arranca su propio servidor real (Rust) en modo demo,
// con datos en una carpeta temporal: así cada uno empieza con la sala vacía
// (el QR de anfitrión solo aparece mientras nadie es anfitrión).
// Con TAKI_E2E_URL se prueba un servidor que ya está corriendo (ej. Docker);
// como ahí hay una sola sala, solo corre la noche completa.
const basePort = Number(process.env.TAKI_E2E_PORT ?? 7788);
const external = process.env.TAKI_E2E_URL;
const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 900 } };
const specs = external ? ["night"] : ["night", "host", "admin", "teams", "trivia", "terms", "facts"];

const server = (port: number, extra: Record<string, string> = {}) => ({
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
    TAKI_HTTPS_PORT: String(port + 1000),
    // Sin key de Groq y sin tocar el llavero de la compu (macOS pide permiso por cada binario nuevo).
    TAKI_GROQ_KEY: "",
    ...extra,
  },
});

// La trivia necesita una biblioteca con varias canciones; la de los términos, que se
// pidan; la de los datos curiosos, la IA de mentira (nada sale a internet).
const ENV: Record<string, Record<string, string>> = {
  trivia: { TAKI_DEMO_SONGS: "24" },
  terms: { TAKI_ASK_TERMS: "1" },
  facts: { TAKI_DEMO_SONGS: "8", TAKI_FAKE_AI: "1" },
};

export default defineConfig({
  testDir: "e2e",
  // En GitHub Actions la máquina es más lenta (y la noche completa corre a tiempo real):
  // ahí va de una en una y con más margen.
  timeout: process.env.CI ? 300_000 : 150_000,
  // Cada prueba abre una TV y varios celulares: con más de dos a la vez la compu se ahoga
  // y fallan por tiempo (no por la app).
  workers: process.env.CI ? 1 : 2,
  reporter: [["list"]],
  outputDir: "test-results",
  // Salida de audio falsa: el reloj del audio no depende de los parlantes de la
  // compu (si están ocupados o dormidos, la canción se queda en 0:00) y no suena nada.
  // Micrófono falso (un pitido): así se prueba la pantalla del micrófono completa.
  use: {
    launchOptions: {
      args: [
        "--autoplay-policy=no-user-gesture-required",
        "--disable-audio-output",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
      ],
    },
  },
  projects: specs.map((name, i) => ({
    name,
    testMatch: `${name}.spec.ts`,
    use: { ...desktop, baseURL: external ?? `http://localhost:${basePort + i}` },
  })),

  webServer: external ? undefined : specs.map((name, i) => server(basePort + i, ENV[name] ?? {})),
});
