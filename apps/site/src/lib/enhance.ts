// Cuándo vale la pena el 3D y las partículas. Con movimiento reducido o ahorro de datos,
// nunca. En celulares con poca memoria tampoco, porque el 3D los calienta y traba el scroll.
// La compu siempre lo ve si tiene WebGL.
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
