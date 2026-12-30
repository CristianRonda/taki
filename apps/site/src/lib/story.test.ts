import { describe, expect, test } from "bun:test";
import { KEYFRAMES, ease, entryStyle, storyPose, storyProgress, storyStep } from "./story";

describe("storyProgress", () => {
  test("va de 0 a 1 mientras la sección fija recorre su alto", () => {
    // Sección en top=1000, alto 4000, ventana 1000: recorre 3000 px.
    expect(storyProgress(0, 1000, 4000, 1000)).toBe(0);
    expect(storyProgress(1000, 1000, 4000, 1000)).toBe(0);
    expect(storyProgress(2500, 1000, 4000, 1000)).toBeCloseTo(0.5);
    expect(storyProgress(4000, 1000, 4000, 1000)).toBe(1);
    expect(storyProgress(9000, 1000, 4000, 1000)).toBe(1);
  });
  test("una sección no más alta que la ventana no divide por cero", () => {
    expect(storyProgress(500, 0, 800, 1000)).toBe(1);
  });
});

describe("storyStep", () => {
  test("tres pasos iguales", () => {
    expect(storyStep(0)).toBe(0);
    expect(storyStep(0.32)).toBe(0);
    expect(storyStep(0.34)).toBe(1);
    expect(storyStep(0.66)).toBe(1);
    expect(storyStep(0.67)).toBe(2);
    expect(storyStep(1)).toBe(2);
  });
});

describe("storyPose", () => {
  test("al empezar la TV llega chica, tenue y girada; el celular está fuera", () => {
    const p = storyPose(0);
    expect(p.tv.opacity).toBeLessThan(0.5);
    expect(p.tv.s).toBeLessThan(1);
    expect(p.tv.ry).toBeLessThan(-0.3);
    expect(p.phone.opacity).toBe(0);
  });
  test("la entrada solo cambia lo que el CSS puede repetir: escala, opacidad y el corrido del celular", () => {
    const [a, b] = [KEYFRAMES[0]!, KEYFRAMES[1]!];
    for (const k of ["x", "y", "z", "ry", "rx"] as const) expect(a.tv[k]).toBe(b.tv[k]);
    for (const k of ["y", "z", "ry", "rz", "s"] as const) expect(a.phone[k]).toBe(b.phone[k]);
  });
  test("en el paso 2 los dos se ven y el celular está casi de frente", () => {
    const p = storyPose(0.5);
    expect(p.tv.opacity).toBe(1);
    expect(p.phone.opacity).toBe(1);
    expect(Math.abs(p.phone.ry)).toBeLessThan(0.4);
  });
  test("la pose cambia de forma continua (sin saltos al cruzar de paso)", () => {
    for (const edge of [1 / 3, 2 / 3]) {
      const a = storyPose(edge - 0.001),
        b = storyPose(edge + 0.001);
      expect(Math.abs(a.tv.ry - b.tv.ry)).toBeLessThan(0.02);
      expect(Math.abs(a.phone.x - b.phone.x)).toBeLessThan(0.02);
    }
  });
  test("fuera de 0..1 se queda en los extremos", () => {
    expect(storyPose(-1)).toEqual(storyPose(0));
    expect(storyPose(2)).toEqual(storyPose(1));
  });
});

describe("entryStyle", () => {
  test("sigue a storyPose en la entrada y después se queda en la pose 1", () => {
    for (const p of [0, 0.05, 0.1, 0.2, 0.3]) {
      const e = entryStyle(p),
        pose = storyPose(p);
      expect(e.tvScale).toBeCloseTo(pose.tv.s);
      expect(e.tvOpacity).toBeCloseTo(pose.tv.opacity);
      expect(e.phoneOpacity).toBeCloseTo(pose.phone.opacity);
      expect(e.phoneDx).toBeCloseTo(pose.phone.x - KEYFRAMES[1]!.phone.x);
    }
    expect(entryStyle(0.5)).toEqual({ tvScale: 1, tvOpacity: 1, phoneOpacity: 1, phoneDx: 0 });
    expect(entryStyle(0).phoneOpacity).toBe(0);
  });
});

describe("ease", () => {
  test("empieza en 0, termina en 1 y no se pasa", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    for (let t = 0; t <= 1; t += 0.1) expect(ease(t)).toBeGreaterThanOrEqual(0);
  });
});
