// Cuándo vale la pena el 3D y las partículas. Con movimiento reducido o ahorro de datos,
// nunca. En celulares con poca memoria tampoco, porque el 3D los calienta y traba el scroll.
// La compu siempre lo ve si tiene WebGL 2 (three 0.170 ya no dibuja con WebGL 1).
export interface DeviceHints {
  reducedMotion: boolean;
  saveData: boolean;
  deviceMemory?: number;
  coarsePointer: boolean;
  webgl: boolean;
}

export function canEnhance(h: DeviceHints): boolean {
  if (!h.webgl || h.reducedMotion || h.saveData) return false;
  if (h.coarsePointer && h.deviceMemory !== undefined && h.deviceMemory <= 4) return false;
  return true;
}

export function canUseCursorNotes(h: DeviceHints): boolean {
  return !h.reducedMotion && !h.coarsePointer;
}

// Safari (todo iOS y iPadOS) no dice cuánta memoria tiene, y cuántos núcleos dice no sirve
// para separar un iPhone viejo de uno nuevo. Ahí no se adivina: la historia 3D carga y mide
// sus primeros cuadros (fpsVerdict); si no aguanta, vuelve a la versión de CSS.
export function needsFpsProbe(h: DeviceHints): boolean {
  return h.coarsePointer && h.deviceMemory === undefined;
}

// Los primeros cuadros no cuentan: ahí se compilan los shaders y se suben las texturas.
// Después se mira la mediana (un tirón suelto no la mueve) de un segundo, más o menos.
export const FPS_PROBE = { warmup: 12, frames: 48, minFps: 50 };

// Recibe los milisegundos entre cuadros desde que la 3D empezó a dibujar.
export function fpsVerdict(dts: readonly number[]): "wait" | "keep" | "drop" {
  const { warmup, frames, minFps } = FPS_PROBE;
  if (dts.length < warmup + frames) return "wait";
  const sample = dts.slice(warmup, warmup + frames).sort((a, b) => a - b);
  const median = sample[Math.floor(sample.length / 2)]!;
  return 1000 / median >= minFps ? "keep" : "drop";
}
