import { expect, test } from "bun:test";
import { choreo, damp, danceStyle, type Spring, vowelAt } from "./dance3d";

test("cada género de la biblioteca tiene su baile", () => {
  expect(danceStyle("rock")).toBe("rock");
  expect(danceStyle("urbano")).toBe("regg");
  expect(danceStyle("andina")).toBe("cumbia");
  expect(danceStyle(null)).toBe("pop");
});

test("el resorte llega al objetivo sin pasarse", () => {
  const st: Record<string, Spring> = {};
  damp(st, "x", 0, 0.2, 0.016);
  let max = 0;
  let v = 0;
  for (let i = 0; i < 200; i++) {
    v = damp(st, "x", 1, 0.2, 0.016);
    max = Math.max(max, v);
  }
  expect(v).toBeCloseTo(1, 3);
  expect(max).toBeLessThanOrEqual(1.0001);
});

test("el baile es continuo entre un tiempo y el siguiente (sin saltos)", () => {
  for (const s of ["rock", "regg", "balada", "salsa", "cumbia", "pop"] as const) {
    const a = choreo(s, 2.9999, 1, false, true);
    const b = choreo(s, 3.0001, 1, false, true);
    for (const k of ["hipX", "hipY", "hipZ", "rz", "ry", "hp", "hr", "ax", "az"] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.01);
  }
});

test("la vocal de la letra da la forma de la boca", () => {
  expect(vowelAt("Canta conmigo", 0)).toBe("a");
  expect(vowelAt("Canta conmigo", 0.99)).toBe("o");
  expect(vowelAt("", 0.5)).toBeNull();
});
