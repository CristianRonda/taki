import { expect, test, type Page, type Request } from "@playwright/test";
import { gunzipSync } from "node:zlib";
import { overflowOf } from "./helpers";

// El banner de cookies y PostHog. El build de prueba no trae clave (scripts/build-site.sh): la
// clave falsa entra por window.__TAKI_POSTHOG_KEY__ y todo pedido a PostHog se intercepta, así
// que nada llega al proyecto real.
const FAKE_KEY = "phc_prueba_de_taki";
const POSTHOG = "**/*.posthog.com/**";

interface Captured {
  event: string;
  properties: Record<string, unknown>;
}

// PostHog manda los eventos en JSON, comprimidos con gzip o en base64 dentro de «data=».
function eventsOf(req: Request): Captured[] {
  const body = req.postDataBuffer();
  if (!body?.length) return [];
  let text: string;
  if (body[0] === 0x1f && body[1] === 0x8b) text = gunzipSync(body).toString("utf8");
  else {
    text = body.toString("utf8");
    const data = new URLSearchParams(text).get("data");
    if (data && !text.trimStart().startsWith("{") && !text.trimStart().startsWith("[")) text = Buffer.from(data, "base64").toString("utf8");
  }
  try {
    const parsed = JSON.parse(text) as Captured | Captured[] | { batch: Captured[] };
    if (Array.isArray(parsed)) return parsed;
    if ("batch" in parsed) return parsed.batch;
    return [parsed];
  } catch {
    return [];
  }
}

// Cuenta los pedidos a PostHog (y a su librería) y junta los eventos que llevan.
async function watchPosthog(page: Page) {
  const requests: string[] = [];
  const events: Captured[] = [];
  await page.route(POSTHOG, (route) => {
    requests.push(route.request().url());
    events.push(...eventsOf(route.request()));
    return route.fulfill({ status: 200, contentType: "application/json", body: '{"status":1}' });
  });
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (/module\.slim|posthog/i.test(r.url()) && !/posthog\.com/.test(r.url())) chunks.push(r.url());
  });
  return { requests, events, chunks };
}

const withFakeKey = (page: Page) =>
  page.addInitScript((key) => {
    (window as Window & { __TAKI_POSTHOG_KEY__?: string }).__TAKI_POSTHOG_KEY__ = key;
  }, FAKE_KEY);

const storedConsent = (page: Page) => page.evaluate(() => localStorage.getItem("taki-consent"));

test.beforeEach(async ({ page }) => {
  await withFakeKey(page);
});

test("sin tocar nada no se pide nada a PostHog ni se guarda ninguna cookie", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/");
  const banner = page.getByTestId("consent-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute("role", "region");
  await expect(banner).toHaveAttribute("aria-label", "Cookies");
  await expect(banner.getByRole("link", { name: "Lee la política" })).toHaveAttribute("href", "/privacidad/");
  await page.waitForTimeout(1500);
  expect(ph.requests).toEqual([]);
  expect(ph.chunks).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe("");
  expect(await storedConsent(page)).toBeNull();
});

test("«Aceptar» y «Rechazar» miden lo mismo", async ({ page }) => {
  await page.goto("/");
  const accept = await page.getByTestId("consent-accept").boundingBox();
  const reject = await page.getByTestId("consent-reject").boundingBox();
  expect(accept && reject).toBeTruthy();
  expect(Math.abs(accept!.width - reject!.width)).toBeLessThan(1);
  expect(Math.abs(accept!.height - reject!.height)).toBeLessThan(1);
  const style = (id: string) =>
    page.getByTestId(id).evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.fontWeight, s.backgroundColor, s.color, s.borderColor].join("|");
    });
  expect(await style("consent-accept")).toBe(await style("consent-reject"));
});

test("con «Rechazar» no se pide nada, no hay cookies y el banner no vuelve al recargar", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/");
  await page.getByTestId("consent-reject").click();
  await expect(page.getByTestId("consent-banner")).toBeHidden();
  expect(JSON.parse((await storedConsent(page))!)).toMatchObject({ choice: "rejected" });
  await page.reload();
  await page.waitForTimeout(1000);
  await expect(page.getByTestId("consent-banner")).toBeHidden();
  expect(ph.requests).toEqual([]);
  expect(ph.chunks).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe("");
});

test("con «Aceptar» se carga PostHog y sale la visita con surface: site", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/");
  await page.getByTestId("consent-accept").click();
  await expect(page.getByTestId("consent-banner")).toBeHidden();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("$pageview");
  const pageview = ph.events.find((e) => e.event === "$pageview")!;
  expect(pageview.properties.surface).toBe("site");
  await expect
    .poll(() => ph.events.find((e) => e.event === "site_consent")?.properties, { timeout: 15_000 })
    .toMatchObject({
      accepted: true,
      surface: "site",
    });
  // Nada de autocaptura ni grabación: solo eventos de la lista.
  for (const e of ph.events) expect(e.event).toMatch(/^(\$pageview|\$pageleave|site_[a-z_]+)$/);
  // Al recargar ya no pregunta y manda la visita sola.
  await page.reload();
  await expect(page.getByTestId("consent-banner")).toBeHidden();
  await expect.poll(() => ph.events.filter((e) => e.event === "$pageview").length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
});

test("con «Aceptar», «Descargar» manda desde dónde se tocó y la versión", async ({ page }) => {
  const ph = await watchPosthog(page);
  // El enlace lleva a GitHub: se contesta aquí para no salir a internet.
  await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" }));
  await page.goto("/");
  await page.getByTestId("consent-accept").click();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("$pageview");
  await page.getByTestId("download").click();
  await expect
    .poll(() => ph.events.find((e) => e.event === "site_download_clicked")?.properties, { timeout: 15_000 })
    .toMatchObject({ from: "hero", surface: "site", version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
});

test("con «Aceptar», los botones para apoyar mandan por dónde", async ({ page, context }) => {
  const ph = await watchPosthog(page);
  // PayPal se abre en otra pestaña: se contesta aquí para no salir a internet.
  await context.route("https://www.paypal.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" }));
  await page.goto("/apoyar/");
  await page.getByTestId("consent-accept").click();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("$pageview");
  const popup = page.waitForEvent("popup");
  await page.getByTestId("paypal").click();
  await (await popup).close();
  await page.getByTestId("deuna-save").click();
  await expect
    .poll(() => ph.events.filter((e) => e.event === "site_support_clicked").map((e) => e.properties.via), { timeout: 15_000 })
    .toEqual(["paypal", "deuna"]);
  for (const e of ph.events.filter((e) => e.event === "site_support_clicked")) expect(e.properties.surface).toBe("site");
});

test("con GPC el banner no sale y no se pide nada; «Preferencias de cookies» lo explica", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
  const ph = await watchPosthog(page);
  await page.goto("/");
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("consent-banner")).toBeHidden();
  expect(ph.requests).toEqual([]);
  expect(ph.chunks).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe("");

  await page.getByTestId("consent-prefs").click();
  await expect(page.getByTestId("consent-blocked")).toBeVisible();
  await expect(page.getByTestId("consent-accept")).toBeHidden();
  await page.getByTestId("consent-close").click();
  await expect(page.getByTestId("consent-banner")).toBeHidden();
});

test("«Preferencias de cookies» vuelve a abrir el banner, y rechazar después de aceptar borra lo de PostHog", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/");
  await page.getByTestId("consent-accept").click();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("$pageview");

  const prefs = page.getByTestId("consent-prefs");
  await prefs.scrollIntoViewIfNeeded();
  await prefs.click();
  const banner = page.getByTestId("consent-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toBeFocused();
  await page.getByTestId("consent-reject").click();
  await expect(banner).toBeHidden();
  // El foco vuelve al botón del pie.
  await expect(prefs).toBeFocused();
  expect(JSON.parse((await storedConsent(page))!)).toMatchObject({ choice: "rejected" });
  const leftovers = await page.evaluate(() => ({
    cookies: document.cookie,
    storage: Object.keys(localStorage).filter((k) => k.startsWith("ph_") || k.startsWith("__ph")),
  }));
  expect(leftovers).toEqual({ cookies: "", storage: [] });
});

test("si cambia la versión de la política, se vuelve a preguntar", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("taki-consent"))
      localStorage.setItem("taki-consent", JSON.stringify({ choice: "rejected", version: "2000-01-01.1" }));
  });
  await page.goto("/");
  await expect(page.getByTestId("consent-banner")).toBeVisible();
});

test("el manual y la wiki tienen el banner, y lo elegido en la landing vale ahí", async ({ page }) => {
  await page.goto("/manual/");
  const banner = page.getByTestId("consent-banner");
  await expect(banner).toBeVisible();
  await expect(page.getByTestId("docs-privacy")).toHaveAttribute("href", "/privacidad/");
  await page.getByTestId("consent-reject").click();
  await page.goto("/wiki/");
  await expect(page.getByTestId("consent-prefs")).toBeAttached();
  await page.waitForTimeout(500);
  await expect(banner).toBeHidden();
  await page.getByTestId("consent-prefs").click();
  await expect(banner).toBeVisible();
});

test("la página de privacidad publica la política con la sección del sitio", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-privacy-page")).toHaveAttribute("href", "/privacidad/");
  await page.goto("/privacidad/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Política de privacidad/);
  await expect(page.getByRole("heading", { name: "El sitio web de Taki" })).toBeVisible();
  await expect(page.getByTestId("privacy-page")).toContainText("Versión del sitio");
  await expect(page.getByTestId("privacy-page")).toContainText("Estados Unidos");
});

test("con el banner abierto la página cabe sin scroll de lado y el banner entra en la pantalla", async ({ page }) => {
  for (const path of ["/", "/manual/", "/privacidad/"]) {
    await page.goto(path);
    const banner = page.getByTestId("consent-banner");
    await expect(banner).toBeVisible();
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    const box = (await banner.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    // Que no se coma la pantalla: deja ver la mayor parte de la página.
    expect(box.height).toBeLessThan(viewport.height * 0.3);
    if (path !== "/") continue;
    // Ni tapa los botones de la landing: la barra de arriba y las descargas del hero.
    for (const control of [page.locator(".topbar"), page.getByTestId("download"), page.getByTestId("github")]) {
      const c = (await control.boundingBox())!;
      const overlaps = c.x < box.x + box.width && box.x < c.x + c.width && c.y < box.y + box.height && box.y < c.y + c.height;
      expect(overlaps).toBe(false);
    }
  }
});

test.describe("sin JS", () => {
  test.use({ javaScriptEnabled: false });
  test("no sale el banner ni «Preferencias de cookies»", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("consent-banner")).toBeHidden();
    await expect(page.getByTestId("consent-prefs")).toBeHidden();
  });
});

test("con «Aceptar», «Copiar para IA» del manual manda la página y la opción", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/manual/empezar/instalar/");
  await page.getByTestId("consent-accept").click();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("$pageview");
  await page.getByTestId("ai-copy").click();
  await expect
    .poll(() => ph.events.find((e) => e.event === "site_copy_for_ai")?.properties, { timeout: 15_000 })
    .toMatchObject({ page: "/manual/empezar/instalar/", action: "copy", surface: "site" });
});

// Acepta y espera la visita: desde ahí track() ya manda.
async function accept(page: Page, ph: { events: Captured[] }) {
  await page.getByTestId("consent-accept").click();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("$pageview");
}

const props = (ph: { events: Captured[] }, name: string) => ph.events.filter((e) => e.event === name).map((e) => e.properties);

test("sin aceptar, ni los clics, ni las secciones, ni el scroll mandan nada", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" }));
  await page.goto("/");
  await page.getByTestId("sec-faq").scrollIntoViewIfNeeded();
  await page.getByTestId("faq-0").locator("summary").click();
  await page.getByTestId("footer-github").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  await page.getByTestId("footer-github").click();
  await page.waitForTimeout(1000);
  expect(ph.requests).toEqual([]);
  expect(ph.chunks).toEqual([]);
});

test("con «Aceptar», un enlace a las descargas en el manual cuenta como descarga desde el manual", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" }));
  await page.goto("/manual/empezar/instalar/");
  await accept(page, ph);
  await page.locator('main a[href*="github.com/CristianRonda/taki/releases"]').first().click();
  await expect
    .poll(() => props(ph, "site_download_clicked")[0], { timeout: 15_000 })
    .toMatchObject({
      from: "manual",
      page: "/manual/empezar/instalar/",
      surface: "site",
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
    });
  expect(props(ph, "site_github_clicked")).toEqual([]);
  expect(props(ph, "site_outbound_clicked")).toEqual([]);
});

test("con «Aceptar», GitHub del pie manda desde dónde, sin contarse dos veces", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" }));
  await page.goto("/");
  await accept(page, ph);
  const github = page.getByTestId("footer-github");
  await github.scrollIntoViewIfNeeded();
  await github.click();
  await expect
    .poll(() => props(ph, "site_github_clicked")[0], { timeout: 15_000 })
    .toMatchObject({ from: "footer", target: "/", page: "/", surface: "site" });
  expect(props(ph, "site_outbound_clicked")).toEqual([]);
  expect(props(ph, "site_link_clicked")).toEqual([]);
});

test("con «Aceptar», la landing cuenta las secciones vistas, el scroll, las preguntas y los enlaces al manual", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/");
  await accept(page, ph);
  // La de arriba ya estaba a la vista al aceptar: sale igual.
  await expect.poll(() => props(ph, "site_section_viewed").map((p) => p.id), { timeout: 15_000 }).toContain("hero");
  await page.getByTestId("sec-downloads").scrollIntoViewIfNeeded();
  await expect.poll(() => props(ph, "site_section_viewed").map((p) => p.id), { timeout: 15_000 }).toContain("descargar");
  await page.getByTestId("faq-1").scrollIntoViewIfNeeded();
  await page.getByTestId("faq-1").locator("summary").click();
  await expect.poll(() => props(ph, "site_faq_opened"), { timeout: 15_000 }).toEqual([expect.objectContaining({ index: 1 })]);
  await expect.poll(() => props(ph, "site_scroll_depth").map((p) => p.depth), { timeout: 15_000 }).toContain(50);
  // Cada sección y cada marca de scroll, una sola vez.
  const ids = props(ph, "site_section_viewed").map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length);
  const depths = props(ph, "site_scroll_depth").map((p) => p.depth);
  expect(new Set(depths).size).toBe(depths.length);

  await page.getByTestId("link-manual").scrollIntoViewIfNeeded();
  await page.getByTestId("link-manual").click();
  await page.waitForURL("**/manual/");
  await expect
    .poll(() => props(ph, "site_link_clicked")[0], { timeout: 15_000 })
    .toMatchObject({ to: "manual", target: "/manual/", from: "footer", page: "/" });
});

test("con «Aceptar», buscar en la wiki manda cuántos resultados y letras, nunca lo que se escribió", async ({ page }) => {
  const ph = await watchPosthog(page);
  await page.goto("/wiki/");
  await accept(page, ph);
  await page.locator("button[data-open-modal]").first().click();
  const input = page.locator(".pagefind-ui__search-input");
  await expect(input).toBeVisible();
  await input.pressSequentially("whisper", { delay: 80 });
  await expect.poll(() => props(ph, "site_docs_search"), { timeout: 15_000 }).toHaveLength(1);
  const search = props(ph, "site_docs_search")[0]!;
  expect(search).toMatchObject({ area: "wiki", length: 7, surface: "site" });
  expect(search.results).toBeGreaterThan(0);
  // Una sola vez al dejar de escribir, no una por letra; y el texto no sale en ningún evento.
  await page.waitForTimeout(2000);
  expect(props(ph, "site_docs_search")).toHaveLength(1);
  expect(JSON.stringify(ph.events)).not.toContain("whisper");
});

test("con Do Not Track el banner sale igual y no se manda nada hasta «Aceptar»", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "doNotTrack", { get: () => "1" }));
  const ph = await watchPosthog(page);
  await page.goto("/");
  await expect(page.getByTestId("consent-banner")).toBeVisible();
  await page.waitForTimeout(800);
  expect(ph.requests).toEqual([]);
  await page.getByTestId("consent-accept").click();
  await expect.poll(() => ph.events.map((e) => e.event), { timeout: 15_000 }).toContain("site_consent");
});
