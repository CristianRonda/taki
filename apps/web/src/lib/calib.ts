// Calibración del micrófono para el Modo Equipos: qué tan fuerte llega tu voz
// («aaa» con el celular como micrófono) y qué tan fuerte es la sala en silencio.
// Con eso cada celular manda su volumen relativo y el servidor sabe de quién es cada nota.

export type Calib = { voiceDb: number; ambientDb: number; at: number };

// v2: desde que Android graba sin cancelación de eco (las de antes medían otra cosa).
const KEY = "taki.mic.calib.v2";
/** Debajo de esto (relativo a tu «aaa») ya no es tu voz: es la de al lado o la TV. */
export const OWN_FLOOR_DB = -10;
/** Sobre el ruido de la sala hay que estar al menos esto. */
export const AMBIENT_MARGIN_DB = 6;
/** La voz tiene que sonar al menos esto más que el silencio para que la calibración valga. */
export const MIN_SPREAD_DB = 10;

export const toDb = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-6));

export function loadCalib(): Calib | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null") as Calib | null;
    return c && Number.isFinite(c.voiceDb) && Number.isFinite(c.ambientDb) ? c : null;
  } catch {
    return null;
  }
}

export function saveCalib(c: Calib) {
  localStorage.setItem(KEY, JSON.stringify(c));
}

/** El valor típico de una tanda de mediciones (la mediana de la mitad más fuerte para la voz). */
export function summarize(dbs: number[], loudHalf: boolean): number {
  const s = [...dbs].sort((a, b) => a - b);
  if (!s.length) return -100;
  const part = loudHalf ? s.slice(Math.floor(s.length / 2)) : s;
  return part[Math.floor(part.length / 2)];
}

/** ¿Esta medición cuenta como tu voz? Devuelve el volumen relativo y si pasa el filtro. */
export function gate(db: number, c: Calib): { level: number; mine: boolean } {
  const level = Math.round((db - c.voiceDb) * 10) / 10;
  const floor = Math.max(c.voiceDb + OWN_FLOOR_DB, c.ambientDb + AMBIENT_MARGIN_DB);
  return { level, mine: db >= floor };
}

/** Cantas pero llega bajito: el celular está lejos de la boca. */
export function tooFar(db: number, c: Calib): boolean {
  return db >= c.ambientDb + AMBIENT_MARGIN_DB && db < c.voiceDb + OWN_FLOOR_DB;
}
