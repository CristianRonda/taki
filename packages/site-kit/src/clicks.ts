// Qué cuenta la analítica de cada enlace, sección y búsqueda del sitio, en lógica pura (la
// prueba clicks.test.ts). tracker.ts lo conecta con la página. Solo salen rutas del sitio,
// el dominio de un enlace de afuera y números: nunca la dirección entera de afuera (puede
// llevar datos en «?…»), ni lo que alguien escribe.
import { type DocsArea, type Os, type ScrollDepth, type SiteArea, detectArch, detectOs } from "./events";

const REPO = "/cristianronda/taki";

/** La parte del sitio de una ruta. */
export function areaOf(pathname: string): SiteArea {
  const p = pathname.toLowerCase();
  if (p === "/" || p === "/index.html") return "landing";
  for (const area of ["manual", "wiki", "apoyar", "privacidad"] as const) {
    if (p === `/${area}` || p.startsWith(`/${area}/`)) return area;
  }
  return "other";
}

export const isDocsArea = (area: SiteArea): area is DocsArea => area === "manual" || area === "wiki";

export type LinkClick =
  | { kind: "download" }
  | { kind: "github"; target: string }
  | { kind: "link"; to: SiteArea | "section"; target: string }
  | { kind: "outbound"; host: string };

const samePath = (a: string, b: string) => a.replace(/\/index\.html$|\/$/, "") === b.replace(/\/index\.html$|\/$/, "");

/**
 * Qué evento le toca a un enlace, o `null` si no se cuenta: los que no salen de la misma
 * parte del sitio (en el manual, de una página a otra) ya los cuenta la visita (`$pageview`).
 */
export function classifyLink(href: string, here: { origin: string; pathname: string }): LinkClick | null {
  let url: URL;
  try {
    url = new URL(href, here.origin + here.pathname);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase();
  if (host === "github.com" || host === "www.github.com") {
    const path = url.pathname.toLowerCase().replace(/\/+$/, "");
    if (path === `${REPO}/releases` || path.startsWith(`${REPO}/releases/`)) return { kind: "download" };
    if (path === REPO || path.startsWith(`${REPO}/`)) return { kind: "github", target: url.pathname.slice(REPO.length) || "/" };
  }

  if (url.origin !== here.origin) return { kind: "outbound", host };

  if (samePath(url.pathname, here.pathname)) return url.hash ? { kind: "link", to: "section", target: url.hash } : null;
  const to = areaOf(url.pathname);
  if (to === areaOf(here.pathname)) return null;
  return { kind: "link", to, target: url.pathname + url.hash };
}

export interface DownloadClick {
  from: string;
  /** El sistema de la tarjeta, si se tocó una tarjeta de «Bájalo gratis». */
  cardOs?: string;
  ua: string;
  platform?: string;
  version: string;
}

const OSES: readonly Os[] = ["mac", "windows", "linux"];

/** Para qué sistema fue la descarga. Las tarjetas dicen su sistema; lo demás, el detectado. */
export function downloadProps(c: DownloadClick) {
  const card = OSES.find((o) => o === c.cardOs);
  const os = card ?? detectOs(c.ua, c.platform) ?? "unknown";
  // La arquitectura solo vale si la tarjeta es del mismo sistema que el navegador.
  const sameOs = !card || card === detectOs(c.ua, c.platform);
  return { os, arch: sameOs ? detectArch(c.ua) : "unknown", version: c.version, from: c.from };
}

/**
 * Si una sección cuenta como vista: el 40 % de ella a la vista o, si es más alta que la
 * pantalla (como «Cómo funciona», que se queda pegada mientras bajas), el 40 % de la pantalla.
 */
export function sectionSeen(visibleHeight: number, sectionHeight: number, viewportHeight: number): boolean {
  const needed = 0.4 * Math.min(sectionHeight, viewportHeight);
  return needed > 0 && visibleHeight >= needed;
}

const DEPTHS: readonly ScrollDepth[] = [25, 50, 75, 100];

/** Las marcas de scroll alcanzadas que todavía no se mandaron. Una página sin scroll no cuenta. */
export function newDepths(scrollTop: number, viewportHeight: number, pageHeight: number, sent: ReadonlySet<ScrollDepth>): ScrollDepth[] {
  if (pageHeight <= viewportHeight + 1) return [];
  const seen = (scrollTop + viewportHeight) / pageHeight;
  // Al final casi nunca se llega al píxel exacto (barras del navegador, redondeos).
  return DEPTHS.filter((d) => !sent.has(d) && seen >= (d === 100 ? 0.98 : d / 100));
}

/**
 * Cuántos resultados dice el mensaje del buscador (Pagefind, en español): «3 resultados
 * para: …» → 3; «Ningún resultado…» → 0. `null` mientras busca o si todavía no dice nada.
 * El número va al inicio a propósito: el texto buscado, que va después, nunca se lee.
 */
export function searchResults(message: string): number | null {
  const m = /^\s*(\d+)\s/.exec(message);
  if (m) return Number(m[1]);
  if (/^\s*(ningún|ningun|no )/i.test(message)) return 0;
  return null;
}
