// La parte pura del editor de letra: dónde se dibuja cada línea en la línea de
// tiempo vertical, cómo se mueven juntas y qué queda elegido.

/** `part`: qué voz la canta (índice en las voces; -1 o sin valor: todos). */
export type Row = { key: number; tMs: number; text: string; part?: number };

/** Alto de una línea en la vista vertical y separación mínima entre dos. */
export const ROW_H = 44;
export const ROW_GAP = 4;

/**
 * Altura (px) de cada línea: a la altura de su tiempo, salvo que choque con la
 * anterior; entonces va justo debajo (y una guía la une con su tiempo real).
 */
export function layoutRows(rows: Row[], pxPerMs: number, top = 0): number[] {
  const ys: number[] = [];
  let prev = -Infinity;
  for (const r of rows) {
    const y = Math.max(top + r.tMs * pxPerMs - ROW_H / 2, prev + ROW_H + ROW_GAP, top);
    ys.push(y);
    prev = y;
  }
  return ys;
}

/**
 * Las líneas que se mueven: las elegidas o, con `following`, desde la primera
 * elegida hasta el final.
 */
export function movingKeys(rows: Row[], selected: Set<number>, following: boolean): Set<number> {
  if (!following) return new Set(selected);
  const first = rows.findIndex((r) => selected.has(r.key));
  return new Set(first < 0 ? [] : rows.slice(first).map((r) => r.key));
}

/** Corre `keys` en `dMs` (sin tiempos negativos: si alguna llegaría a 0, todas se frenan ahí). */
export function moveRows(rows: Row[], keys: Set<number>, dMs: number): Row[] {
  if (!keys.size || dMs === 0) return rows;
  const min = Math.min(...rows.filter((r) => keys.has(r.key)).map((r) => r.tMs));
  const d = Math.max(dMs, -min);
  if (d === 0) return rows;
  return rows.map((r) => (keys.has(r.key) ? { ...r, tMs: r.tMs + d } : r));
}

/**
 * Elegir con el mouse: solo esa; con Ctrl/⌘ se suma o se quita; con Shift,
 * todas entre la última tocada y esta.
 */
export function pickRows(
  rows: Row[],
  selected: Set<number>,
  anchor: number | null,
  key: number,
  mod: { toggle?: boolean; range?: boolean },
): Set<number> {
  if (mod.range && anchor != null) {
    const a = rows.findIndex((r) => r.key === anchor);
    const b = rows.findIndex((r) => r.key === key);
    if (a >= 0 && b >= 0) {
      const [i, j] = a < b ? [a, b] : [b, a];
      return new Set(rows.slice(i, j + 1).map((r) => r.key));
    }
  }
  if (mod.toggle) {
    const next = new Set(selected);
    if (next.has(key) && next.size > 1) next.delete(key);
    else next.add(key);
    return next;
  }
  return new Set([key]);
}
