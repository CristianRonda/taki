import { devices, expect, test, type Page } from "@playwright/test";

/** Va a una sección del menú del admin (abre su grupo del acordeón si está cerrado). */
async function nav(page: Page, name: string) {
  const item = page.locator(".admin-nav").getByRole("button", { name, exact: true });
  if (!(await item.isVisible())) {
    const closed = page.locator('.admin-nav .nav-ghead[aria-expanded="false"]');
    while (!(await item.isVisible()) && (await closed.count()) > 0) await closed.first().click();
  }
  await item.click();
}

// La biblioteca (/admin): revisar, corregir, volver a analizar y borrar.
// Tiene su propio servidor en modo demo (ver playwright.config.ts).

test("la biblioteca corrige, analiza y borra canciones", async ({ page, browser, baseURL }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // La página de inicio lleva a la TV y a la biblioteca
  await page.goto("/");
  await expect(page.getByTestId("home-status")).toContainText("Listo en tu WiFi");
  await expect(page.getByTestId("home-admin")).toContainText("Todavía vacía");

  // Una canción en la biblioteca: alguien la agrega desde el celular
  await page.goto("/tv");
  await page.getByTestId("open-room").click();
  const hostUrl = new URL((await page.getByTestId("host-qr").getAttribute("data-url"))!);
  const phone = await (await browser.newContext({ ...devices["Pixel 7"], baseURL })).newPage();
  await phone.goto(hostUrl.pathname + hostUrl.search);
  await phone.getByPlaceholder("Ej. Ana").fill("Vale");
  await phone.getByRole("button", { name: "Entrar" }).click();
  await phone.getByTestId("open-for-all").click();
  await phone.getByTestId("dock-add").click();
  await phone.getByTestId("add-link").click();
  await phone.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/AdminSong01");
  await phone.getByRole("button", { name: "Agregar a la cola" }).click();
  await expect(page.getByTestId("queue")).toContainText("Lista", { timeout: 15_000 });
  await phone.getByTestId("add-sheet").getByRole("button", { name: "Cerrar" }).click();
  await expect(phone.getByTestId("add-sheet")).toHaveCount(0);

  // La biblioteca la muestra; mientras está en la cola no se puede borrar
  await page.goto("/admin");
  const card = page.locator("[data-song='AdminSong01']");
  await expect(card).toBeVisible();
  // Las demo no tienen portada: va el degradado de su ritmo, no un cuadro gris.
  await expect(card.locator(".cover.blank")).toHaveCSS("background-image", /gradient/);
  await page.screenshot({ path: "test-results/shots/library.png" });
  // El título (el centro de la fila ahora cae en el estado o la trivia).
  await card.locator(".st-what").click();
  const panel = page.getByTestId("song-panel");
  await expect(panel.getByTestId("delete-song")).toBeDisabled();

  // Volver a analizar dice qué hizo
  await panel.getByTestId("reanalyze").click();
  await expect(panel.getByTestId("reanalyze-notes")).toBeVisible({ timeout: 15_000 });

  // Corregir a mano: título, disco y año
  await panel.getByRole("textbox", { name: "Título" }).fill("Título corregido");
  await panel.getByRole("textbox", { name: "Disco" }).fill("Disco de prueba");
  await panel.getByRole("textbox", { name: "Año" }).fill("1999");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.getByText("Guardado ✓")).toBeVisible();
  await expect(card).toContainText("Título corregido");
  await expect(card).toContainText("Disco de prueba · 1999");

  // Letra: sin Whisper (demo) avisa qué falta; en el editor se cambia el
  // texto, se mueve un tiempo, se agrega una línea y se guarda
  const tools = panel.getByTestId("lyrics-tools");
  await tools.getByTestId("resync-lyrics").click();
  await expect(tools.locator(".err-text")).toContainText("Whisper");
  await tools.getByRole("button", { name: "Elegir otra letra" }).click();
  const pick = page.getByTestId("pick-lyrics");
  await expect(pick).toContainText("LRCLIB no tiene otras versiones");
  await page.keyboard.press("Escape");
  await expect(pick).toBeHidden();
  await tools.getByTestId("edit-lyrics").click();
  const editor = page.getByTestId("lyrics-editor");
  await expect(editor.getByTestId("waveform")).toBeVisible();
  await expect(editor.getByLabel(/Arrastra una marca/)).toBeVisible({ timeout: 10_000 });
  // Sale al centro de la pantalla, no encerrado en el panel de vidrio de la canción.
  const box = (await editor.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(30);
  await page.screenshot({ path: "test-results/shots/lyrics-editor.png" });
  const first = editor.getByLabel("Texto de la línea 1");
  await first.fill("Primera línea corregida");
  await editor.getByLabel("Tiempo de la línea 1").fill("0:01.5");
  await editor.getByLabel("Tiempo de la línea 1").press("Enter");
  await expect(editor.getByLabel("Tiempo de la línea 1")).toHaveValue("0:01.5");
  await editor.getByRole("button", { name: "Más opciones de la línea 1" }).click();
  await editor.getByRole("menuitem", { name: "Agregar una vacía debajo" }).click();
  await editor.getByLabel("Texto de la línea 2").fill("Una línea nueva");
  // Una línea que se repite: se duplica abajo y queda entre las dos vecinas.
  await editor.getByRole("button", { name: "Más opciones de la línea 2" }).click();
  await page.screenshot({ path: "test-results/shots/lyrics-line-menu.png" });
  await editor.getByRole("menuitem", { name: /Duplicar abajo/ }).click();
  await expect(editor.getByLabel("Texto de la línea 3")).toHaveValue("Una línea nueva");
  // Teclado: Esc sale del texto sin cerrar el editor; espacio escucha y pausa;
  // las flechas mueven la canción.
  await editor.getByLabel("Texto de la línea 3").focus();
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  const at = () => editor.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(at).toBeGreaterThanOrEqual(5.9);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(at).toBeLessThan(5.5);
  // La onda también va en vertical, y la vertical va adonde se salta en la de arriba.
  await expect(editor.locator(".tl-wave")).toBeVisible();
  const scrolled = () => editor.locator(".tl-scroll").evaluate((e) => e.scrollTop);
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(at).toBeGreaterThan(20);
  await expect.poll(scrolled).toBeGreaterThan(300);
  await expect(editor.locator(".tl-now")).toBeInViewport();
  await page.keyboard.press(" ");
  await expect(editor.getByRole("button", { name: "Pausa", exact: true })).toBeVisible();
  await page.keyboard.press(" ");
  await expect(editor.getByRole("button", { name: "Escuchar", exact: true })).toBeVisible();
  // Línea de tiempo vertical: elegir varias con Ctrl/⌘, moverlas, deshacer y rehacer.
  const time = (n: number) => editor.getByLabel(`Tiempo de la línea ${n}`);
  const grip = (n: number) => editor.locator("li", { has: page.getByLabel(`Texto de la línea ${n}`) }).locator(".grip");
  await expect(time(4)).toHaveValue("0:06.3");
  await grip(4).click();
  await grip(5).click({ modifiers: ["ControlOrMeta"] });
  await expect(editor.getByText("2 líneas elegidas")).toBeVisible();
  await editor.getByRole("button", { name: "Correr las elegidas 0.5 s", exact: true }).click();
  await expect(time(4)).toHaveValue("0:06.8");
  await expect(time(5)).toHaveValue("0:11.1");
  await editor.getByRole("button", { name: /Deshacer/ }).click();
  await expect(time(4)).toHaveValue("0:06.3");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(time(5)).toHaveValue("0:11.1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(time(5)).toHaveValue("0:10.6");
  // «Mover también las siguientes»: desde la elegida hasta el final.
  await grip(4).click();
  await editor.getByTestId("move-following").check();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(time(4)).toHaveValue("0:06.4");
  await expect(time(5)).toHaveValue("0:10.7");
  await expect(time(3)).toHaveValue("0:05.1");
  await page.keyboard.press("ControlOrMeta+z");
  await editor.getByTestId("move-following").uncheck();
  // Arrastrar una línea hacia abajo: 40 px a 40 px/s = 1 s; la canción va a ese instante.
  const g = (await grip(4).boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + 20, { steps: 4 });
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + 40, { steps: 4 });
  await page.mouse.up();
  await expect(time(4)).toHaveValue("0:07.3");
  await expect.poll(at).toBeCloseTo(7.3, 1);
  await page.screenshot({ path: "test-results/shots/lyrics-timeline.png" });
  await page.keyboard.press("ControlOrMeta+z");
  await expect(time(4)).toHaveValue("0:06.3");
  // Ctrl/⌘ + arrastrar: se mueven también todas las de abajo (y las de arriba no)
  const g2 = (await grip(4).boundingBox())!;
  await page.keyboard.down("ControlOrMeta");
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
  await page.mouse.down();
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2 + 20, { steps: 4 });
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2 + 40, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("ControlOrMeta");
  await expect(time(4)).toHaveValue("0:07.3");
  await expect(time(5)).toHaveValue("0:11.6");
  await expect(time(3)).toHaveValue("0:05.1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(time(5)).toHaveValue("0:10.6");
  // La velocidad: la bolita va por paradas (0,5× · 1× · 1,5× · 2×) y el audio la sigue
  const speed = editor.getByTestId("editor-speed");
  await expect(speed).toHaveAttribute("aria-valuetext", "Normal");
  const rate = () => editor.locator("audio").evaluate((a: HTMLAudioElement) => a.playbackRate);
  const sb = (await speed.boundingBox())!;
  await page.mouse.click(sb.x + sb.width - 2, sb.y + sb.height / 2);
  await expect(speed).toHaveAttribute("aria-valuenow", "2");
  await expect.poll(rate).toBe(2);
  await speed.press("ArrowLeft");
  await expect(speed).toHaveAttribute("aria-valuenow", "1.5");
  await page.screenshot({ path: "test-results/shots/lyrics-speed.png" });
  await speed.press("Home");
  await expect.poll(rate).toBe(0.5);
  await speed.press("ArrowRight");
  await expect.poll(rate).toBe(1);
  // «+» en la onda vertical: una línea nueva justo en ese punto (y se deshace).
  const lines = editor.locator(".editor-lines li");
  const before = await lines.count();
  const gut = (await editor.locator(".tl-gutter").boundingBox())!;
  await page.mouse.move(gut.x + 100, gut.y + 200);
  await expect(editor.getByRole("button", { name: /Agregar una línea en/ })).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/shots/lyrics-add-here.png" });
  await editor.getByRole("button", { name: /Agregar una línea en/ }).click();
  await expect(lines).toHaveCount(before + 1);
  await expect(page.locator(":focus")).toHaveClass(/line-text/);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(lines).toHaveCount(before);
  // Zoom con el gesto (pellizcar llega como Ctrl + rueda) en las dos ondas; los botones siguen.
  const wave = (await editor.getByTestId("waveform").locator("canvas").first().boundingBox())!;
  await page.mouse.move(wave.x + wave.width / 2, wave.y + 40);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -60);
  await page.keyboard.up("Control");
  await expect(editor.getByTestId("waveform").getByText("10 s", { exact: true })).toHaveCount(0);
  await page.mouse.move(gut.x + 300, gut.y + 150);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -60);
  await page.keyboard.up("Control");
  await expect(editor.getByText("40 px/s")).toHaveCount(0);
  await page.screenshot({ path: "test-results/shots/lyrics-zoom.png" });
  // Guardar no cierra el editor; al cerrarlo, la biblioteca se entera.
  await editor.getByTestId("save-lyrics").click();
  await expect(editor.getByText("Letra guardada ✓")).toBeVisible();
  await expect(editor.getByTestId("save-lyrics")).toBeDisabled();
  // «Sacar la letra del audio» desde el editor: trae la letra y el editor sigue abierto.
  // (Aquí no hay Whisper: se simula que el servidor la sacó y la guardó.)
  await page.route("**/lyrics/from-audio", (r) =>
    r.fulfill({ json: { saved: true, message: "Listo: 5 líneas sacadas de lo que se canta en el audio" } }),
  );
  await editor.getByTestId("editor-from-audio").click();
  await expect(editor.getByText(/Listo: 5 líneas sacadas/)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(editor).toBeVisible();
  await page.unroute("**/lyrics/from-audio");
  await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(tools.getByText("Letra guardada ✓")).toBeVisible();
  await expect(panel.getByText("10 líneas con tiempos")).toBeVisible();
  const edited = await (await page.request.get(`${baseURL}/api/songs/AdminSong01`)).json();
  expect(edited.lyrics[0]).toEqual({ tMs: 1500, text: "Primera línea corregida" });
  expect(edited.lyrics.filter((l: { text: string }) => l.text === "Una línea nueva")).toHaveLength(2);

  // Voces: la canta un dúo; se nombran las voces y se dice quién canta cada línea
  const voicesEd = panel.getByTestId("voices-editor");
  await voicesEd.getByRole("button", { name: "Agregar voz" }).click();
  await voicesEd.getByRole("button", { name: "Agregar voz" }).click();
  await voicesEd.getByLabel("Nombre de la voz 1").fill("Romeo");
  await voicesEd.getByLabel("Nombre de la voz 2").fill("Don Omar");
  await voicesEd.getByRole("button", { name: "Quién canta cada línea" }).click();
  await voicesEd.getByRole("radio", { name: "Don Omar" }).first().click();
  await voicesEd.getByTestId("save-voices").click();
  await expect(voicesEd.getByText("Voces guardadas ✓")).toBeVisible();
  const saved = await page.evaluate(() => fetch("/api/admin/songs/AdminSong01/voices").then((r) => r.json()));
  expect(saved.voices).toEqual(["Romeo", "Don Omar"]);
  expect(saved.parts[0]).toBe(1);
  // El celular de Vale (que canta) ya puede elegir con qué voz cantar
  await phone.getByTestId("queue-toggle").click();
  await phone.getByRole("button", { name: /Más opciones/ }).click();
  await expect(phone.getByRole("combobox", { name: /Tu voz/ })).toBeVisible();

  // Con problemas: la letra va en su pestaña y lo que falta (portada…) en «Datos».
  // Sin Whisper (demo) «Revisar letras» dice qué falta instalar.
  await page.getByRole("button", { name: /^Con problemas/ }).click();
  await expect(page.getByRole("tab", { name: /Letras/ })).toHaveAttribute("aria-selected", "true");
  const review = page.getByTestId("review-status");
  await expect(review).toContainText("hace falta Whisper");
  await expect(review.getByTestId("review-start")).toBeDisabled();
  await page.screenshot({ path: "test-results/shots/issues-lyrics.png" });
  await page.getByRole("tab", { name: /Datos/ }).click();
  await expect(page.getByTestId("admin-songs")).toContainText("Título corregido");
  await page.screenshot({ path: "test-results/shots/issues-data.png" });

  // El panel de la canción es un cajón: Esc lo cierra. El menú de la izquierda
  // se achica a solo íconos (un ícono por grupo, con su nombre en un tooltip) y vuelve.
  await page.locator("[data-song='AdminSong01'] .st-what").click();
  await expect(page.getByTestId("song-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("song-panel")).toHaveCount(0);
  await page.getByRole("button", { name: "Dejar solo los íconos" }).click();
  await expect(page.locator(".admin")).toHaveClass(/nav-mini/);
  await expect(page.getByTestId("nav-group-songs")).toHaveAttribute("data-tip", "Canciones");
  await page.screenshot({ path: "test-results/shots/admin-nav-mini.png" });
  await page.getByRole("button", { name: "Mostrar el menú completo" }).click();
  await expect(page.locator(".admin")).not.toHaveClass(/nav-mini/);

  // Agrupada por disco y por década; filtros por año y por nombre
  await nav(page, "Discos");
  await expect(page.getByRole("button", { name: /Disco de prueba/ })).toBeVisible();
  // Un disco abierto: el disco a la izquierda y sus canciones en la tabla, con
  // su semáforo; el clic derecho abre el menú de la canción.
  await page.getByRole("button", { name: /Disco de prueba/ }).click();
  await expect(page.locator(".album-side")).toContainText("Disco de prueba");
  const row = page.locator("[data-song='AdminSong01']");
  await expect(row.locator(".st-light")).toBeVisible();
  await row.click({ button: "right", position: { x: 300, y: 20 } });
  const menu = page.getByRole("menu", { name: /Opciones de Título corregido/ });
  await expect(menu.getByRole("menuitem", { name: /Editar letra/ })).toBeVisible();
  await page.screenshot({ path: "test-results/shots/album-menu.png" });
  await menu.getByRole("menuitem", { name: /Editar letra/ }).click();
  await expect(page.getByTestId("lyrics-editor")).toBeVisible();
  await page.getByTestId("lyrics-editor").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByTestId("lyrics-editor")).toHaveCount(0);
  // El estado se cambia desde el semáforo: «está bien» y «volver a revisarla».
  const status = () => page.getByRole("menu", { name: /Opciones de Título corregido/ });
  await row.locator(".st-light").click();
  await expect(status().getByRole("menuitem", { name: "Volver a revisarla" })).toBeDisabled();
  await status()
    .getByRole("menuitem", { name: /La letra está bien/ })
    .click();
  await expect(async () => {
    await row.locator(".st-light").click();
    await expect(status().getByRole("menuitem", { name: "Volver a revisarla" })).toBeEnabled({ timeout: 500 });
  }).toPass();
  await status().getByRole("menuitem", { name: "Volver a revisarla" }).click();
  await expect(async () => {
    await row.locator(".st-light").click();
    await expect(status().getByRole("menuitem", { name: "Volver a revisarla" })).toBeDisabled({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  // Un artista: sus discos y «Todas sus canciones».
  await nav(page, "Artistas");
  await page.locator(".group-tile").first().click();
  await expect(page.getByRole("button", { name: /Todas sus canciones/ })).toBeVisible();
  await page.getByRole("button", { name: /Todas sus canciones/ }).click();
  await expect(page.getByTestId("admin-songs").locator(".st-row").first()).toBeVisible();
  await nav(page, "Décadas");
  await page.getByRole("button", { name: /Los 90/ }).click();
  await expect(page.getByTestId("admin-songs")).toContainText("Título corregido");
  await nav(page, "Todas");
  await page.getByRole("main").getByRole("textbox", { name: "Año" }).fill("2001");
  await expect(page.getByTestId("admin-songs")).toContainText("Nada con esos filtros");
  await page.getByRole("main").getByRole("textbox", { name: "Año" }).fill("1999");
  await expect(page.getByTestId("admin-songs")).toContainText("Título corregido");
  await page
    .getByRole("main")
    .getByRole("combobox", { name: /Ordenar/ })
    .selectOption("title");
  await page.screenshot({ path: "test-results/admin.png" });
  await page.goto("/");
  await expect(page.getByTestId("home-admin")).toContainText("1 canción lista");
  await page.screenshot({ path: "test-results/home.png" });
  await page.goto("/admin");
  await page.locator("[data-song='AdminSong01'] .st-what").click();

  // Un género nuevo: la canción lo toma al elegirlo, y aparece en «Por género»
  await nav(page, "Editar géneros");
  await expect(page.getByTestId("genres-admin")).toContainText("Bachata");
  await page.getByTestId("new-genre").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Rock andino");
  await page.getByLabel("Palabras clave, separadas por coma").fill("rock andino");
  await page.getByRole("button", { name: "Crear género" }).click();
  await expect(page.getByTestId("genres-admin")).toContainText("Rock andino");
  await nav(page, "Todas");
  await page.locator("[data-song='AdminSong01'] .st-what").click();
  await page
    .getByTestId("song-panel")
    .getByRole("combobox", { name: /Género/ })
    .selectOption({ label: "Rock andino" });
  await page.getByTestId("song-panel").getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByTestId("song-panel").getByText("Guardado ✓")).toBeVisible();
  await nav(page, "Por género");
  await expect(page.getByRole("button", { name: /Rock andino/ })).toBeVisible();

  // Sale de la cola y ya se puede borrar
  await phone.getByRole("button", { name: "Quitar" }).click();
  await page.goto("/admin");
  await page.locator("[data-song='AdminSong01'] .st-what").click();
  await page.getByTestId("delete-song").click();
  // La pregunta es la de Taki, no la del navegador (en la app de escritorio esa no sale)
  await expect(page.getByTestId("confirm")).toContainText("¿Borrar «");
  await page.waitForTimeout(300); // que termine de aparecer
  await page.screenshot({ path: "test-results/admin-confirm.png" });
  await page.getByTestId("confirm-ok").click();
  await expect(page.locator("[data-song='AdminSong01']")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("se busca una canción por nombre en YouTube y la que ya está no se vuelve a bajar", async ({ page }) => {
  await page.goto("/admin");
  await nav(page, "Agregar canciones");
  const panel = page.getByTestId("import-panel");
  // Buscar por nombre es lo primero que se ve.
  await panel.getByLabel("Buscar en YouTube").fill("Luna de Neón");
  const yt = panel.getByTestId("yt-results");
  const row = yt.locator("[data-yt]").first();
  await expect(row).toContainText("Luna de Neón");
  await row.getByRole("button", { name: "Agregar" }).click();
  await expect(row).toContainText("En la lista");
  await expect(panel.locator(".import-list li.ready")).toHaveCount(1, { timeout: 30_000 });
  // Ya bajada: la misma búsqueda avisa que ya la tienes y no ofrece bajarla otra vez.
  await panel.getByLabel("Buscar en YouTube").fill("Luna de Neón Los Takis");
  await expect(yt.locator("[data-yt]").first()).toContainText("Ya la tienes");
  await expect(yt.locator("[data-yt]").first().getByRole("button", { name: "Agregar" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/shots/yt-search.png" });
  await panel.getByRole("button", { name: "Quitar las terminadas" }).click();
  await expect(panel.locator(".import-list li")).toHaveCount(0);
});

test("se pueden agregar muchas canciones de una vez", async ({ page }) => {
  await page.goto("/admin");
  await nav(page, "Agregar canciones");
  const panel = page.getByTestId("import-panel");
  await panel.getByRole("tab", { name: "Pegar links" }).click();
  await panel
    .getByLabel("Links de YouTube")
    .fill(
      "https://youtu.be/ImportOne01\nhttps://www.youtube.com/watch?v=ImportTwo02\nhttps://youtu.be/ImportTre03\nhttps://youtu.be/ImportFor04\nno-es-un-link",
    );
  await panel.getByRole("button", { name: "Agregar 5 canciones" }).click();
  await expect(panel.getByText("4 canciones entraron a la lista · 1 no parece de YouTube")).toBeVisible();
  // La burbuja de actividad cuenta la carga; se abre al tocarla y se arrastra a
  // otro borde, donde se queda aunque se recargue la página.
  const bubble = page.getByTestId("activity");
  await expect(bubble).toContainText("Cargando");
  const pill = (await bubble.getByRole("button", { name: /Actividad/ }).boundingBox())!;
  await page.mouse.move(pill.x + 20, pill.y + 20);
  await page.mouse.down();
  await page.mouse.move(120, 160, { steps: 6 });
  await page.mouse.up();
  await bubble.getByRole("button", { name: /Actividad/ }).click();
  await expect(page.getByTestId("activity-panel")).toContainText("Cargando canciones");
  await page.screenshot({ path: "test-results/shots/activity.png" });
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem("taki.activity.admin")))!).side).toBe("left");
  await expect(panel.getByTestId("import-counter")).toHaveText("4 de 4", { timeout: 30_000 });
  // Al terminar, la burbuja se va sola.
  await expect(bubble).toHaveCount(0, { timeout: 10_000 });
  await expect(panel.locator(".import-list li.ready")).toHaveCount(4);
  await panel.getByRole("button", { name: "Quitar las terminadas" }).click();
  await expect(panel.locator(".import-list li")).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.locator("[data-song='ImportOne01']")).toBeVisible();
});

test("se exporta un paquete .taki y al importarlo otra vez no se duplica", async ({ page }) => {
  await page.goto("/admin");
  await nav(page, "Exportar e importar");
  const panel = page.getByTestId("share-panel");
  await expect(panel.getByTestId("export-estimate")).toContainText("MB");
  const [download] = await Promise.all([page.waitForEvent("download"), panel.getByTestId("export-package").click()]);
  expect(download.suggestedFilename()).toMatch(/^taki-biblioteca-\d{4}-\d{2}-\d{2}\.taki$/);
  const file = await download.path();
  await panel.getByTestId("import-file").setInputFiles(file);
  const results = panel.getByTestId("import-results");
  await expect(results).toContainText("0 agregadas");
  await expect(results.locator("li.exists").first()).toBeVisible();
  await expect(results.locator("li.added")).toHaveCount(0);
});

test("la carga de canciones se puede detener y seguir", async ({ page }) => {
  await page.goto("/admin");
  await nav(page, "Agregar canciones");
  const panel = page.getByTestId("import-panel");
  const links = ["StopOne0001", "StopTwo0002", "StopThr0003", "StopFou0004"].map((id) => `https://youtu.be/${id}`).join("\n");
  await panel.getByRole("tab", { name: "Pegar links" }).click();
  await panel.getByLabel("Links de YouTube").fill(links);
  await panel.getByRole("button", { name: "Agregar 4 canciones" }).click();
  await expect(panel.getByTestId("import-progress")).toContainText("quedan");
  await panel.getByTestId("import-stop").click();
  const resume = panel.getByTestId("import-resume");
  await expect(resume).toBeVisible();
  await expect(panel.locator(".import-list li.stopped").first()).toBeVisible();
  await resume.click();
  // Todas terminadas (la lista puede traer las de otra prueba).
  await expect(panel.getByTestId("import-counter")).toHaveText(/^(\d+) de \1$/, { timeout: 40_000 });
  await expect(panel.locator(".import-list li.stopped")).toHaveCount(0);
});

test("en el celular el admin cabe en la pantalla y el menú se abre y se cierra", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], baseURL });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const fits = async () => {
    await page.waitForTimeout(300);
    const [w, sw] = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
    expect(sw, `la página mide ${sw} px en una pantalla de ${w}`).toBeLessThanOrEqual(w);
  };

  for (const slug of ["canciones", "artistas", "agregar", "exportar", "personas", "ia", "preguntas"]) {
    await page.goto(`/admin/${slug}`);
    await expect(page.locator(".admin-top h1")).toBeVisible();
    await fits();
  }

  // El menú está guardado a un lado y se abre con el botón de la barra
  const menu = page.locator(".admin-nav");
  await expect(menu).not.toBeInViewport();
  await page.getByTestId("admin-menu").click();
  await expect(menu).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeInViewport();

  // Elegir una sección lo cierra solo
  await page.getByTestId("admin-menu").click();
  await nav(page, "Artistas");
  await expect(page.locator(".admin-top h1")).toHaveText(/Artistas/);
  await expect(menu).not.toBeInViewport();

  // Tocar afuera también lo cierra
  await page.getByTestId("admin-menu").click();
  await page.mouse.click(380, 400);
  await expect(menu).not.toBeInViewport();

  // El feedback está en la barra de arriba
  await page.getByTestId("feedback-open-mbar").click();
  await expect(page.getByTestId("feedback")).toBeVisible();

  expect(errors).toEqual([]);
  await ctx.close();
});

test("desde la TV se entra a la biblioteca y se vuelve sin perder la sala", async ({ page }) => {
  // En el Doctor, antes de abrir la sala
  await page.goto("/tv");
  await page.getByTestId("tv-admin").click();
  await expect(page).toHaveURL(/\/admin(\/|$)/);
  await page.getByRole("link", { name: "Volver a la TV" }).first().click();
  await expect(page).toHaveURL(/\/tv$/);

  // Con la sala abierta: el botón y la tecla A llevan al admin, y al volver la sala sigue abierta
  await page.getByTestId("open-room").click();
  await page.getByTestId("tv-admin").click();
  await expect(page).toHaveURL(/\/admin(\/|$)/);
  await page.goto("/tv");
  await expect(page.getByTestId("open-room")).toHaveCount(0);
  await expect(page.getByTestId("tv-admin")).toBeVisible();
  await page.keyboard.press("a");
  await expect(page).toHaveURL(/\/admin(\/|$)/);
});

test("en la app de escritorio se elige si la TV va en la ventana o en el navegador", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 760 });
  // La app de escritorio abre /tv?app=1 (en el navegador normal esta pantalla no sale)
  await page.goto("/tv?app=1");
  await page.getByTestId("open-room").click();
  await expect(page.getByTestId("launch")).toContainText("¿Dónde va la TV?");
  // La dirección para una TV con navegador (Android TV) en la misma WiFi
  await expect(page.getByTestId("launch-tv-url")).toContainText(/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/tv$/);
  await page.screenshot({ path: "test-results/tv-launch.png" });

  // En el navegador: la ventana se queda con «Taki está corriendo» y no se conecta como TV
  await page.getByTestId("launch-browser").click();
  await expect(page.getByTestId("running")).toContainText("Taki está corriendo");
  await expect(page.getByTestId("host-qr")).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/tv-running.png" });
  // Al recargar (o volver de la biblioteca) sigue igual
  await page.goto("/tv");
  await expect(page.getByTestId("running")).toBeVisible();

  // «Mejor aquí»: la sala se abre en la ventana
  await page.getByTestId("running-here").click();
  await expect(page.getByTestId("running")).toHaveCount(0);
  await expect(page.getByTestId("tv-admin")).toBeVisible();
  expect(errors).toEqual([]);
});

test("con el menú angosto cada grupo se despliega al lado", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Dejar solo los íconos" }).click();
  // Un ícono por grupo, no todas las vistas sueltas
  await expect(page.getByRole("button", { name: "Discos" })).toHaveCount(0);
  await page.getByTestId("nav-group-songs").click();
  const fly = page.getByTestId("nav-fly-songs");
  await expect(fly).toContainText("Canciones");
  await expect(fly.getByRole("menuitem", { name: "Discos" })).toBeVisible();
  await page.screenshot({ path: "test-results/admin-nav-mini.png" });
  await fly.getByRole("menuitem", { name: "Discos" }).click();
  await expect(fly).toHaveCount(0);
  await expect(page.locator(".admin-top h1")).toContainText("Discos");
  // Escape lo cierra, y el menú vuelve a ser ancho
  await page.getByTestId("nav-group-trivia").click();
  await expect(page.getByTestId("nav-fly-trivia")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nav-fly-trivia")).toHaveCount(0);
  await page.getByRole("button", { name: "Mostrar el menú completo" }).click();
  await expect(page.getByTestId("nav-group-songs")).toContainText("Canciones");
});
