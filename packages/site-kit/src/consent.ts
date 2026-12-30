// El consentimiento de cookies del sitio (landing, manual y wiki), en lógica pura: qué se
// guardó, si hay que preguntar y qué versión de la política se aceptó. El banner
// (ConsentBanner.astro) y la analítica (analytics.ts) solo leen lo que decide esto.

/** La llave de `localStorage`: la misma en /, /manual/ y /wiki/, que son un solo origen. */
export const CONSENT_KEY = "taki-consent";

export type ConsentChoice = "accepted" | "rejected";

export interface StoredConsent {
  choice: ConsentChoice;
  /** La versión de la sección «El sitio web» de la política que se vio al elegir. */
  version: string;
}

/**
 * - `ask`: sale el banner y no se carga nada.
 * - `granted`: aceptó esta versión de la política; se puede cargar PostHog (si hay clave).
 * - `denied`: rechazó, o el navegador manda Global Privacy Control; no sale el banner.
 */
export type ConsentDecision = "ask" | "granted" | "denied";

export interface PrivacySignals {
  /** `navigator.globalPrivacyControl`. */
  globalPrivacyControl?: boolean;
}

/**
 * Solo GPC cuenta como «Rechazar» sin preguntar: en varios lugares (California, Colorado…) la
 * ley obliga a respetarlo. Do Not Track no: lo prenden muchos navegadores y extensiones por su
 * cuenta y ninguna ley lo exige, así que con DNT el banner sale igual y la persona decide.
 */
export function blocksTracking(s: PrivacySignals): boolean {
  return s.globalPrivacyControl === true;
}

/** Lo guardado, o `null` si no hay nada o no se entiende (y entonces se vuelve a preguntar). */
export function parseConsent(raw: string | null | undefined): StoredConsent | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredConsent>;
    if ((v.choice === "accepted" || v.choice === "rejected") && typeof v.version === "string" && v.version) {
      return { choice: v.choice, version: v.version };
    }
  } catch {
    // Un valor roto (de otra versión del sitio o editado a mano) es como no haber elegido.
  }
  return null;
}

export function serializeConsent(choice: ConsentChoice, version: string): string {
  return JSON.stringify({ choice, version } satisfies StoredConsent);
}

export function decideConsent(stored: StoredConsent | null, version: string, signals: PrivacySignals): ConsentDecision {
  if (blocksTracking(signals)) return "denied";
  // Si la política cambió, lo que se eligió antes ya no vale: se pregunta otra vez.
  if (!stored || stored.version !== version) return "ask";
  return stored.choice === "accepted" ? "granted" : "denied";
}

/**
 * La versión de la sección del sitio en docs/legal/privacidad.md: la línea
 * «**Versión del sitio X**». Es aparte de la de la app (`VERSION` en terms.rs), para que un
 * cambio en el sitio no le vuelva a pedir los términos a quien usa Taki.
 */
export function sitePolicyVersion(markdown: string): string {
  const m = /\*\*Versión del sitio ([0-9][0-9.-]*[0-9])\*\*/.exec(markdown);
  if (!m?.[1]) throw new Error("docs/legal/privacidad.md no tiene la línea «**Versión del sitio …**»");
  return m[1];
}
