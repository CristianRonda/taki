import { describe, expect, test } from "bun:test";
import { canEnhance, canUseCursorNotes, FPS_PROBE, fpsVerdict, needsFpsProbe, type DeviceHints } from "./enhance";

const ok: DeviceHints = { reducedMotion: false, saveData: false, deviceMemory: 8, coarsePointer: false, webgl: true };

describe("canEnhance", () => {
  test("una compu normal con WebGL ve el 3D", () => expect(canEnhance(ok)).toBe(true));
  test("sin WebGL, con movimiento reducido o ahorro de datos, no", () => {
    expect(canEnhance({ ...ok, webgl: false })).toBe(false);
    expect(canEnhance({ ...ok, reducedMotion: true })).toBe(false);
    expect(canEnhance({ ...ok, saveData: true })).toBe(false);
  });
  test("un celular con poca memoria no; uno con memoria, sí; sin dato de memoria, sí", () => {
    expect(canEnhance({ ...ok, coarsePointer: true, deviceMemory: 4 })).toBe(false);
    expect(canEnhance({ ...ok, coarsePointer: true, deviceMemory: 8 })).toBe(true);
    expect(canEnhance({ ...ok, coarsePointer: true, deviceMemory: undefined })).toBe(true);
  });
  test("una compu con poca memoria igual lo ve (el límite es para celulares)", () => {
    expect(canEnhance({ ...ok, deviceMemory: 4 })).toBe(true);
  });
});

describe("canUseCursorNotes", () => {
  test("solo con puntero fino y sin movimiento reducido", () => {
    expect(canUseCursorNotes(ok)).toBe(true);
    expect(canUseCursorNotes({ ...ok, coarsePointer: true })).toBe(false);
    expect(canUseCursorNotes({ ...ok, reducedMotion: true })).toBe(false);
  });
});

describe("needsFpsProbe", () => {
  test("un iPhone (táctil y sin dato de memoria) mide sus cuadros; un Android o una compu, no", () => {
    expect(needsFpsProbe({ ...ok, coarsePointer: true, deviceMemory: undefined })).toBe(true);
    expect(needsFpsProbe({ ...ok, coarsePointer: true, deviceMemory: 8 })).toBe(false);
    expect(needsFpsProbe({ ...ok, deviceMemory: undefined })).toBe(false);
  });
});

describe("fpsVerdict", () => {
  const frames = (n: number, ms: number) => Array.from({ length: n }, () => ms);
  const total = FPS_PROBE.warmup + FPS_PROBE.frames;
  test("espera hasta tener los cuadros de la muestra", () => {
    expect(fpsVerdict([])).toBe("wait");
    expect(fpsVerdict(frames(total - 1, 16.7))).toBe("wait");
  });
  test("a 60 o a 120 cuadros se queda; a 30 o a 40, se apaga", () => {
    expect(fpsVerdict(frames(total, 16.7))).toBe("keep");
    expect(fpsVerdict(frames(total, 8.3))).toBe("keep");
    expect(fpsVerdict(frames(total, 33.3))).toBe("drop");
    expect(fpsVerdict(frames(total, 25))).toBe("drop");
  });
  test("los cuadros lentos del arranque y un tirón suelto no la apagan", () => {
    const slowStart = [...frames(FPS_PROBE.warmup, 200), ...frames(FPS_PROBE.frames, 16.7)];
    expect(fpsVerdict(slowStart)).toBe("keep");
    const hitch = [...frames(FPS_PROBE.warmup, 16.7), 120, 90, ...frames(FPS_PROBE.frames - 2, 16.7)];
    expect(fpsVerdict(hitch)).toBe("keep");
  });
});
