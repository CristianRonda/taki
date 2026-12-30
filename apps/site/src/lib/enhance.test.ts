import { describe, expect, test } from "bun:test";
import { canEnhance, canUseCursorNotes, type DeviceHints } from "./enhance";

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
