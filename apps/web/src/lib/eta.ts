// Cuánto falta en los trabajos largos (cargar canciones, armar o importar
// paquetes), para que nadie se quede mirando sin saber cuánto esperar.

/**
 * Lo que falta, al ritmo de lo que ya se hizo. `null` si todavía no hay con
 * qué calcular (nada hecho o muy poco tiempo).
 */
export function remainingMs(done: number, total: number, elapsedMs: number): number | null {
  if (done <= 0 || elapsedMs < 1500 || total <= done) return total <= done && done > 0 ? 0 : null;
  return (elapsedMs / done) * (total - done);
}

/** «≈ 40 s», «≈ 3 min», «≈ 1 h 20 min». */
export function fmtRemaining(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `≈ ${Math.max(5, Math.round(s / 5) * 5)} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `≈ ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `≈ ${h} h ${m} min` : `≈ ${h} h`;
}

/** A qué hora termina («a las 23:40»), para trabajos de más de 20 minutos. */
export function finishesAt(ms: number, now = new Date()): string | null {
  if (ms < 20 * 60_000) return null;
  const t = new Date(now.getTime() + ms);
  const hh = String(t.getHours()).padStart(2, "0");
  const mm = String(t.getMinutes()).padStart(2, "0");
  const tomorrow = t.getDate() !== now.getDate();
  return `${tomorrow ? "mañana " : ""}a las ${hh}:${mm}`;
}

type Timed = { state: string; startedMs: number | null; finishedMs: number | null };

/** Lo que se supone que tarda una canción antes de tener datos propios. */
export const DEFAULT_SONG_MS = 120_000;

/**
 * Cuánto falta en la carga de canciones: lo que tardan en promedio las que
 * ya se prepararon (las que «ya estaban» o fallaron no cuentan: son
 * instantáneas) por las que esperan, más lo que le queda a la de ahora.
 * `guess`: todavía no hay ninguna terminada y es un cálculo a ojo.
 */
export function batchRemaining(items: Timed[], now: number): { ms: number; guess: boolean } | null {
  const took = items
    .filter((i) => i.state === "ready" && i.startedMs != null && i.finishedMs != null)
    .map((i) => (i.finishedMs as number) - (i.startedMs as number));
  const avg = took.length ? took.reduce((a, b) => a + b, 0) / took.length : DEFAULT_SONG_MS;
  const waiting = items.filter((i) => i.state === "waiting").length;
  const working = items.find((i) => i.state === "working");
  if (!waiting && !working) return null;
  const current = working?.startedMs != null ? Math.max(avg * 0.1, avg - (now - working.startedMs)) : 0;
  return { ms: waiting * avg + current, guess: took.length === 0 };
}
