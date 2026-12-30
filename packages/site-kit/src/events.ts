// Los eventos del sitio y cómo se configura PostHog, en lógica pura. Ningún evento lleva
// datos personales: solo rutas del sitio, de dónde se tocó algo, el dominio de un enlace de
// afuera, el sistema y la versión; nunca lo que alguien escribe. La tabla está en
// docs/ANALYTICS.md («Sitio web») y en la sección del sitio de docs/legal/privacidad.md.

export const POSTHOG_HOST = "https://us.i.posthog.com";

/** Las partes del sitio, según la ruta (ver areaOf en clicks.ts). */
export type SiteArea = "landing" | "manual" | "wiki" | "apoyar" | "privacidad" | "other";
export type DocsArea = "manual" | "wiki";

/** Lo que manda cada evento propio (todos llevan además `surface: "site"`). */
export interface SiteEvents {
  /** `page` es la ruta donde se tocó; `from`, la parte de la página (o «manual»/«wiki»). */
  site_download_clicked: { os: string; arch: string; version: string; from: string; page: string };
  /** `target` es la ruta dentro del repo («/», «/blob/main/CONTRIBUTING.md»…). */
  site_github_clicked: { from: string; target: string; page: string };
  /** Un enlace a otra parte del sitio, o a una sección de la misma página («section»). */
  site_link_clicked: { to: Exclude<SiteArea, "other"> | "section" | "other"; target: string; from: string; page: string };
  /** Un enlace a otro sitio: solo el dominio, nunca la dirección entera. */
  site_outbound_clicked: { host: string; from: string; page: string };
  /** Una sección de la landing a la vista (40 % o más), una vez por visita a la página. */
  site_section_viewed: { id: string };
  /** Abrió una pregunta frecuente (su número, desde 0). */
  site_faq_opened: { index: number };
  /** Buscó en el manual o la wiki: cuántos resultados y cuántas letras, nunca qué escribió. */
  site_docs_search: { area: DocsArea; results: number; length: number };
  /** Bajó hasta ese porcentaje de la página, una vez cada uno. */
  site_scroll_depth: { page: string; depth: ScrollDepth };
  site_music_toggled: { on: boolean };
  /** El paso de «Cómo funciona» alcanzado, de 1 a 3. */
  site_story_step: { step: number };
  /** Tocó «Invitar con PayPal» o «Guardar QR» de Deuna («Invítame un café» y /apoyar/). */
  site_support_clicked: { via: "paypal" | "deuna" };
  /** Tocó «Apoyar» de la barra de arriba, que lleva a /apoyar/. */
  site_support_opened: { from: "nav" };
  site_copy_for_ai: { page: string; action: "copy" | "markdown" | "chatgpt" | "claude" };
  /** Solo se manda si acepta: si rechaza, no se manda nada. */
  site_consent: { accepted: true };
}

export type ScrollDepth = 25 | 50 | 75 | 100;

export type SiteEventName = keyof SiteEvents;

export const SITE_EVENTS = [
  "site_download_clicked",
  "site_github_clicked",
  "site_link_clicked",
  "site_outbound_clicked",
  "site_section_viewed",
  "site_faq_opened",
  "site_docs_search",
  "site_scroll_depth",
  "site_music_toggled",
  "site_story_step",
  "site_support_clicked",
  "site_support_opened",
  "site_copy_for_ai",
  "site_consent",
] as const satisfies readonly SiteEventName[];

/** La propiedad que separa el sitio de la app en el mismo proyecto de PostHog. */
export const SURFACE = { surface: "site" } as const;

export function eventProps<E extends SiteEventName>(props: SiteEvents[E]): SiteEvents[E] & typeof SURFACE {
  return { ...props, ...SURFACE };
}

export type Os = "mac" | "windows" | "linux";

/** Qué instalador le toca a este navegador. En un celular o tablet ninguno: Taki va en la compu. */
export function detectOs(ua: string, platform = ""): Os | null {
  if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua) || /iPad|iPhone/i.test(platform)) return null;
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Windows NT/i.test(ua)) return "windows";
  if (/Linux|X11|CrOS/i.test(ua)) return "linux";
  return null;
}

/**
 * La arquitectura del instalador según el navegador, sin pedir nada más: Windows y Linux la
 * dicen en el user agent; la Mac siempre dice «Intel», así que ahí no se sabe.
 */
export function detectArch(ua: string): "x64" | "arm64" | "unknown" {
  if (/Macintosh|iPhone|iPad|Android/i.test(ua)) return "unknown";
  if (/\b(arm64|aarch64)\b/i.test(ua)) return "arm64";
  if (/\b(x64|x86_64|Win64|WOW64|amd64)\b/i.test(ua)) return "x64";
  return "unknown";
}

/**
 * Las opciones de `posthog.init`: solo los eventos que mandamos a mano y las visitas. Sin
 * autocaptura, grabación de sesiones, encuestas, mapas de calor, errores, rendimiento ni
 * banderas: todo eso mandaría más de lo que dice la política. La librería es la «slim» sin
 * scripts externos, así que tampoco puede bajar nada de PostHog aparte de mandar eventos.
 */
export function posthogOptions() {
  return {
    api_host: POSTHOG_HOST,
    // La cookie (el código al azar de la visita) se queda en este dominio, no en de-ley.com.
    persistence: "localStorage+cookie",
    cross_subdomain_cookie: false,
    secure_cookie: true,
    // Sin perfiles de persona: cada visita es anónima.
    person_profiles: "identified_only",
    // La visita la mandamos nosotros, después de registrar `surface`, para que la lleve.
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: false,
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    // Tapa en la URL lo que pudiera ser de alguien (correos, ids de campaña con nombre…).
    mask_personal_data_properties: true,
    // Pedirle el modelo del celular al navegador es más de lo que hace falta.
    disableDeviceModel: true,
  } as const;
}
