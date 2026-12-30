// Lo que mide el sitio entero en el navegador: la landing lo arranca en boot.ts y el manual y
// la wiki en DocsConsent.astro (está en el pie de cada página). Un solo listener de clics para
// toda la página, las secciones de la landing, las preguntas frecuentes, el buscador y el
// scroll. Todo pasa por track(), que no hace nada sin consentimiento y clave. Lo que se manda
// una sola vez (secciones y scroll) solo se marca como mandado si la analítica está prendida:
// así, al tocar «Aceptar», sale lo que ya está a la vista (ANALYTICS_ON_EVENT).
import { ANALYTICS_ON_EVENT, analyticsOn, track } from "./analytics";
import { areaOf, classifyLink, downloadProps, isDocsArea, newDepths, searchResults, sectionSeen } from "./clicks";
import type { ScrollDepth } from "./events";

export interface TrackerOptions {
  /** La versión de Taki que ofrece el sitio, para las descargas que no la dicen en el enlace. */
  version?: string;
}

let started = false;

export function startSiteTracking(opts: TrackerOptions = {}): void {
  if (started) return;
  started = true;
  trackClicks(opts.version ?? "");
  trackFaq();
  trackScrollDepth();
  if (areaOf(location.pathname) === "landing") trackSections();
  if (isDocsArea(areaOf(location.pathname))) trackDocsSearch();
}

/** La parte de la página del enlace: la marcada con data-track-from, su sección o la del sitio. */
function fromOf(el: Element): string {
  const area = areaOf(location.pathname);
  const marked = el.closest<HTMLElement>("[data-track-from]")?.dataset.trackFrom;
  if (marked) return marked;
  if (isDocsArea(area)) return area;
  return el.closest("section[id]")?.id || area;
}

function trackClicks(version: string): void {
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("a[href], [data-support]");
    if (!el) return;
    const page = location.pathname;

    // Los botones para apoyar y «Copiar para IA» tienen su propio evento: no se cuentan dos veces.
    const via = el.closest<HTMLElement>("[data-support]")?.dataset.support;
    if (via === "paypal" || via === "deuna") return track("site_support_clicked", { via }, { instant: true });
    if (via === "nav") return track("site_support_opened", { from: "nav" }, { instant: true });
    if (el.closest("[data-ai-actions]") || !(el instanceof HTMLAnchorElement)) return;

    const click = classifyLink(el.href, { origin: location.origin, pathname: page });
    if (!click) return;
    const from = fromOf(el);
    if (click.kind === "download") {
      const props = downloadProps({
        from: el.dataset.downloadFrom ?? from,
        cardOs: el.dataset.downloadOs,
        ua: navigator.userAgent,
        platform: navigator.platform,
        version: el.dataset.version ?? version,
      });
      track("site_download_clicked", { ...props, page }, { instant: true });
    } else if (click.kind === "github") track("site_github_clicked", { from, target: click.target, page }, { instant: true });
    else if (click.kind === "outbound") track("site_outbound_clicked", { host: click.host, from, page }, { instant: true });
    // Un salto dentro de la misma página no la deja: puede ir en el lote.
    else track("site_link_clicked", { to: click.to, target: click.target, from, page }, { instant: click.to !== "section" });
  });
}

function trackSections(): void {
  if (!("IntersectionObserver" in window)) return;
  // Las secciones que faltan por mandar.
  const pending = new Set(document.querySelectorAll<HTMLElement>("main section[id], main [data-hero]"));
  const thresholds = Array.from({ length: 21 }, (_, i) => i / 20);
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const viewport = entry.rootBounds?.height ?? window.innerHeight;
        if (!analyticsOn() || !sectionSeen(entry.intersectionRect.height, entry.boundingClientRect.height, viewport)) continue;
        io.unobserve(el);
        pending.delete(el);
        track("site_section_viewed", { id: el.id || el.dataset.trackFrom || "" });
      }
    },
    { threshold: thresholds },
  );
  for (const el of pending) io.observe(el);
  // Volver a observar hace que el navegador avise otra vez qué está a la vista ahora.
  window.addEventListener(ANALYTICS_ON_EVENT, () => {
    for (const el of pending) {
      io.unobserve(el);
      io.observe(el);
    }
  });
}

function trackFaq(): void {
  // «toggle» no sube por el DOM: se escucha en la fase de captura.
  document.addEventListener(
    "toggle",
    (e) => {
      const details = e.target;
      if (!(details instanceof HTMLDetailsElement) || !details.open || details.dataset.faqIndex === undefined) return;
      track("site_faq_opened", { index: Number(details.dataset.faqIndex) });
    },
    true,
  );
}

function trackScrollDepth(): void {
  const sent = new Set<ScrollDepth>();
  let queued = false;
  const check = () => {
    queued = false;
    if (!analyticsOn()) return;
    const root = document.documentElement;
    for (const depth of newDepths(window.scrollY, window.innerHeight, root.scrollHeight, sent)) {
      sent.add(depth);
      track("site_scroll_depth", { page: location.pathname, depth });
    }
  };
  window.addEventListener(
    "scroll",
    () => {
      if (queued || sent.size === 4) return;
      queued = true;
      requestAnimationFrame(check);
    },
    { passive: true },
  );
  window.addEventListener(ANALYTICS_ON_EVENT, check);
}

// Se manda cuando deja de escribir, no con cada letra; y solo cuántas letras, nunca cuáles.
const SEARCH_QUIET_MS = 1200;
const SEARCH_RETRY_MS = 300;
const SEARCH_RETRIES = 10;

function trackDocsSearch(): void {
  const area = areaOf(location.pathname);
  if (!isDocsArea(area)) return;
  let timer = 0;
  // Lo último que se contó, para no mandar dos veces la misma búsqueda. No sale de aquí.
  let last = "";
  document.addEventListener("input", (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || !input.matches(".pagefind-ui__search-input")) return;
    window.clearTimeout(timer);
    const report = (tries: number) => {
      const query = input.value.trim();
      if (!query || query === last) return;
      const message = input.closest(".pagefind-ui")?.querySelector(".pagefind-ui__message")?.textContent ?? "";
      const results = searchResults(message);
      if (results === null) {
        // Pagefind todavía está buscando (o bajando su índice): se espera un poco más.
        if (tries > 0) timer = window.setTimeout(() => report(tries - 1), SEARCH_RETRY_MS);
        return;
      }
      last = query;
      track("site_docs_search", { area, results, length: query.length });
    };
    timer = window.setTimeout(() => report(SEARCH_RETRIES), SEARCH_QUIET_MS);
  });
}
