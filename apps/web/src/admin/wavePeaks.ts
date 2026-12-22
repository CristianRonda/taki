// Cálculos de la forma de onda del editor de letra (sin DOM, con tests).

/** Cuántos picos por segundo se guardan (uno cada 10 ms). */
export const PEAKS_PER_S = 100;

/**
 * Picos de la señal: el valor absoluto más alto de cada tramo de 10 ms,
 * mezclando los canales. Normalizados a 0–1 contra el pico más alto.
 */
export function computePeaks(channels: Float32Array[], sampleRate: number): Float32Array {
  const len = channels[0]?.length ?? 0;
  const per = Math.max(1, Math.round(sampleRate / PEAKS_PER_S));
  const out = new Float32Array(Math.ceil(len / per));
  let max = 0;
  for (let b = 0; b < out.length; b++) {
    let p = 0;
    const end = Math.min(len, (b + 1) * per);
    for (const ch of channels) {
      for (let i = b * per; i < end; i++) {
        const v = Math.abs(ch[i]);
        if (v > p) p = v;
      }
    }
    out[b] = p;
    if (p > max) max = p;
  }
  if (max > 0) for (let b = 0; b < out.length; b++) out[b] /= max;
  return out;
}

/** El pico más alto entre dos tiempos (ms), para dibujar una columna. */
export function peakBetween(peaks: Float32Array, fromMs: number, toMs: number): number {
  const a = Math.max(0, Math.floor((fromMs / 1000) * PEAKS_PER_S));
  const b = Math.min(peaks.length, Math.max(a + 1, Math.ceil((toMs / 1000) * PEAKS_PER_S)));
  let p = 0;
  for (let i = a; i < b; i++) if (peaks[i] > p) p = peaks[i];
  return p;
}

/** La marca (línea) más cercana a `x` dentro de `tolerancePx`, o `null`. */
export function hitMarker(
  marks: { key: number; tMs: number }[],
  x: number,
  startMs: number,
  msPerPx: number,
  tolerancePx = 6,
): number | null {
  let best: number | null = null;
  let bestD = tolerancePx + 1;
  for (const m of marks) {
    const d = Math.abs((m.tMs - startMs) / msPerPx - x);
    if (d <= tolerancePx && d < bestD) {
      best = m.key;
      bestD = d;
    }
  }
  return best;
}

/**
 * Dónde empieza la ventana para que `nowMs` se vea: si ya se ve (entre el 10 %
 * y el 80 %), no se mueve; si no, `nowMs` queda a un cuarto desde la izquierda.
 */
export function followStart(startMs: number, nowMs: number, windowMs: number, totalMs: number): number {
  const rel = (nowMs - startMs) / windowMs;
  if (rel >= 0.1 && rel <= 0.8) return startMs;
  return clampStart(nowMs - windowMs * 0.25, windowMs, totalMs);
}

export function clampStart(startMs: number, windowMs: number, totalMs: number): number {
  return Math.max(0, Math.min(startMs, Math.max(0, totalMs - windowMs)));
}

/**
 * Acercar o alejar con el gesto (pellizcar o Ctrl + rueda): el tamaño nuevo,
 * dentro de `[min, max]`, y dónde empieza para que `anchorMs` (lo que está bajo
 * el mouse) quede en el mismo lugar de la pantalla.
 */
export function zoomAround(
  startMs: number,
  sizeMs: number,
  factor: number,
  anchorMs: number,
  min: number,
  max: number,
): { start: number; size: number } {
  const size = Math.max(min, Math.min(max, sizeMs * factor));
  return { start: anchorMs - (anchorMs - startMs) * (size / sizeMs), size };
}

/** El siguiente paso de los botones de zoom desde un tamaño cualquiera (después de pellizcar). */
export function nextStep(steps: number[], value: number, dir: 1 | -1): number {
  if (dir > 0) return steps.find((s) => s > value * 1.001) ?? steps[steps.length - 1];
  return [...steps].reverse().find((s) => s < value * 0.999) ?? steps[0];
}
