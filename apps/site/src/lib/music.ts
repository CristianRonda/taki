// La música de fondo de la landing, sin pantalla ni audio: qué archivo pedir, cómo leer el
// mapa de golpes (public/audio/beats.json, lo escribe scripts/music.py --final) y en qué
// golpe va la canción, y cómo pasar del <audio> que arranca al toque al loop sin cortes.
// El reproductor (scripts/music.ts) usa esto y lo prueba music.test.ts.

export const MUSIC_BASE = "/audio/";
export const BEATS_URL = `${MUSIC_BASE}beats.json`;

// Bajita a propósito: es fondo, no una canción para escuchar. Entra rápido para que el toque
// se sienta contestado, pero sin golpe; y se va todavía más rápido.
export const MUSIC_GAIN = 0.5;
export const FADE_IN_S = 0.5;
export const FADE_OUT_S = 0.3;

// Solo para esta pestaña: si la prendiste, al volver de otra página sigue; mañana empieza callada.
export const MUSIC_STORAGE_KEY = "taki-music";

export type MusicFormat = "opus" | "m4a";

const MIME: Record<MusicFormat, string> = {
  opus: 'audio/ogg; codecs="opus"',
  m4a: 'audio/mp4; codecs="mp4a.40.2"',
};

export const musicUrl = (f: MusicFormat) => `${MUSIC_BASE}taki-loop.${f}`;

// En qué orden probar los formatos. Opus pesa menos; los Safari que no lo decodifican dicen
// que no con canPlayType y van directo al .m4a. Igual se deja el otro de respaldo, porque
// «maybe» no garantiza que decodeAudioData lo acepte.
export function formatOrder(canPlayType: (mime: string) => string): MusicFormat[] {
  return canPlayType(MIME.opus) === "" ? ["m4a", "opus"] : ["opus", "m4a"];
}

export interface Beats {
  bpm: number;
  duration: number;
  beats: number[];
  bars: number[];
}

const isTimes = (v: unknown): v is number[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.every((x, i) => typeof x === "number" && Number.isFinite(x) && x >= 0 && (i === 0 || x > (v[i - 1] as number)));

// Un beats.json roto no puede romper la música: sin mapa, suena igual y solo no late.
export function parseBeats(data: unknown): Beats | null {
  if (typeof data !== "object" || data === null) return null;
  const { bpm, duration, beats, bars } = data as Record<string, unknown>;
  if (typeof bpm !== "number" || !(bpm > 0) || typeof duration !== "number" || !(duration > 0)) return null;
  if (!isTimes(beats) || !isTimes(bars)) return null;
  if ((beats.at(-1) as number) >= duration || (bars.at(-1) as number) >= duration) return null;
  return { bpm, duration, beats, bars };
}

// El último índice con times[i] <= t (búsqueda binaria; -1 si t va antes del primero).
function lastAtOrBefore(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] as number) <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export interface BeatPosition {
  /** Índice del golpe en `beats`. */
  index: number;
  /** Segundos desde ese golpe. */
  since: number;
  /** Si ese golpe es el primero de un compás. */
  downbeat: boolean;
}

// En qué golpe va la canción a los `elapsed` segundos de haber empezado. Como da vueltas,
// el tiempo se lleva a la vuelta actual; antes del primer golpe cuenta el último de la vuelta
// anterior.
export function beatAt(b: Beats, elapsed: number): BeatPosition {
  const t = ((elapsed % b.duration) + b.duration) % b.duration;
  let index = lastAtOrBefore(b.beats, t);
  let since: number;
  if (index < 0) {
    index = b.beats.length - 1;
    since = t + b.duration - (b.beats[index] as number);
  } else since = t - (b.beats[index] as number);
  const at = b.beats[index] as number;
  const downbeat = b.bars.some((x) => Math.abs(x - at) < 1e-3);
  return { index, since, downbeat };
}

// Cuánto late la página en ese momento, de 0 a 1: un golpe que se apaga rápido, más fuerte
// en el primero del compás. Suave a propósito: acompaña, no parpadea.
export const PULSE_DECAY_S = 0.18;
export function pulseAt(b: Beats, elapsed: number): number {
  const { since, downbeat } = beatAt(b, elapsed);
  return (downbeat ? 1 : 0.55) * Math.exp(-since / PULSE_DECAY_S);
}

// Al toque suena un <audio> que va bajando el archivo (arranca en cuanto llega el primer
// pedazo), y mientras tanto se baja y decodifica el archivo entero para el loop sin huequito.
// El relevo se agenda un poquito en el futuro, para que el loop arranque justo donde va el
// <audio> y no a destiempo por lo que tarda en llegar la orden al hilo del audio. Los dos se
// cruzan en unos milisegundos: es el mismo sonido alineado, así que no se nota.
export const HANDOVER_LEAD_S = 0.05;
export const CROSSFADE_S = 0.03;

export interface Handover {
  /** Cuándo arranca el loop, en el reloj del AudioContext. */
  when: number;
  /** Desde qué segundo de la canción arranca. */
  offset: number;
  /** Cuándo habría empezado la canción en ese reloj: el mismo `startedAt` que llevaba el <audio>. */
  startedAt: number;
}

export function planHandover(mediaTime: number, ctxNow: number, duration: number, lead = HANDOVER_LEAD_S): Handover {
  const when = ctxNow + lead;
  const offset = (((mediaTime + lead) % duration) + duration) % duration;
  return { when, offset, startedAt: when - offset };
}

// Un solo reloj para los golpes, antes y después del relevo: los segundos de la canción son
// ctx.currentTime - startedAt. Con el <audio>, `startedAt` se ancla a su currentTime, que en
// algunos navegadores avanza a saltos; por eso se sigue el reloj del AudioContext (que es
// suave) y solo se vuelve a anclar si el <audio> se desvía de verdad (se trabó bajando, dio
// la vuelta o lo pausaron).
export const CLOCK_TOLERANCE_S = 0.05;
export function followMedia(startedAt: number | null, ctxNow: number, mediaTime: number, tolerance = CLOCK_TOLERANCE_S): number {
  const anchored = ctxNow - mediaTime;
  if (startedAt === null) return anchored;
  return Math.abs(startedAt - anchored) > tolerance ? anchored : startedAt;
}
