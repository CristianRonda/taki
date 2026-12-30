// La analítica del sitio en el navegador. `track()` es lo único que llama el resto del sitio:
// no hace nada hasta que alguien acepta las cookies y el build trae la clave. PostHog se baja
// con import() recién entonces; antes no se pide nada a PostHog ni se guarda ninguna cookie.
// La «slim» sin scripts externos: solo manda eventos (ver posthogOptions en events.ts).
import type { PostHog } from "posthog-js/dist/module.slim.no-external.js";
import { type SiteEventName, type SiteEvents, SURFACE, eventProps, posthogOptions } from "./events";

type Pending = [name: string, props: Record<string, unknown>, instant: boolean];

let client: PostHog | null = null;
let starting: Promise<void> | null = null;
let enabled = false;
// Lo que se toca mientras baja la librería (unos milisegundos tras «Aceptar») no se pierde.
let pending: Pending[] = [];

function send(name: string, props: Record<string, unknown>, instant: boolean): void {
  if (!enabled) return;
  // Un clic que lleva a otra página (GitHub, la descarga) sale al tiro y no espera al lote.
  if (client) client.capture(name, props, instant ? { send_instantly: true } : undefined);
  else if (pending.length < 50) pending.push([name, props, instant]);
}

/**
 * Se avisa en `window` cuando la analítica arranca (aceptó ahora o ya había aceptado), para
 * que tracker.ts mande lo que ya está a la vista: la sección de arriba y el scroll que se vio
 * antes de «Aceptar» no se pierden, y antes de aceptar no se guarda nada para mandar después.
 */
export const ANALYTICS_ON_EVENT = "taki:analytics-on";

/** Si track() manda algo ahora (hay consentimiento y clave). */
export function analyticsOn(): boolean {
  return enabled;
}

/** Manda un evento del sitio. Sin consentimiento o sin clave no hace nada. */
export function track<E extends SiteEventName>(name: E, props: SiteEvents[E], opts: { instant?: boolean } = {}): void {
  send(name, eventProps<E>(props) as unknown as Record<string, unknown>, opts.instant ?? false);
}

/**
 * Carga PostHog y manda la visita. Se llama solo con consentimiento y con clave. `testing` es
 * para la e2e (la clave falsa de window.__TAKI_POSTHOG_KEY__): PostHog descarta los eventos
 * de un navegador automático, y la prueba necesita verlos salir.
 */
export function startAnalytics(key: string, { testing = false } = {}): Promise<void> {
  enabled = true;
  window.dispatchEvent(new Event(ANALYTICS_ON_EVENT));
  if (client) {
    // Volvió a aceptar en la misma página: sin el `$opt_in` de PostHog, que no está en la política.
    client.opt_in_capturing({ captureEventName: false });
    client.register(SURFACE);
    client.capture("$pageview");
    return Promise.resolve();
  }
  starting ??= import("posthog-js/dist/module.slim.no-external.js")
    .then(({ default: posthog }) => {
      posthog.init(key, { ...posthogOptions(), opt_out_useragent_filter: testing });
      posthog.register(SURFACE);
      client = posthog;
      if (!enabled) return stopAnalytics();
      posthog.capture("$pageview");
      for (const [name, props, instant] of pending) send(name, props, instant);
      pending = [];
    })
    .catch((e) => {
      // Sin analítica el sitio funciona igual: solo queda el aviso para quien revise.
      console.warn("No se pudo cargar la analítica del sitio.", e);
      starting = null;
    });
  return starting;
}

/**
 * Retira el consentimiento: no se manda nada más y se borra lo que PostHog guardó (su
 * cookie y lo suyo en localStorage), para que quede como si nunca se hubiera aceptado.
 */
export function stopAnalytics(): void {
  enabled = false;
  pending = [];
  client?.opt_out_capturing();
  forgetPosthogStorage();
}

function forgetPosthogStorage(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("ph_") || k.startsWith("__ph")) localStorage.removeItem(k);
  } catch {
    // Sin localStorage no hay nada que borrar.
  }
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0]?.trim();
    if (name && (name.startsWith("ph_") || name.startsWith("__ph"))) {
      document.cookie = `${name}=; Max-Age=0; path=/`;
      document.cookie = `${name}=; Max-Age=0; path=/; domain=${location.hostname}`;
    }
  }
}
