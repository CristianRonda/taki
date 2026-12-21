import { describe, expect, test } from "bun:test";
import { clampStart, computePeaks, followStart, hitMarker, peakBetween, PEAKS_PER_S } from "./wavePeaks";

describe("forma de onda", () => {
  test("un pico por cada 10 ms, normalizado y mezclando canales", () => {
    const rate = 1000; // 10 muestras por pico
    const l = new Float32Array(30);
    const r = new Float32Array(30);
    l[3] = 0.5;
    r[15] = -1;
    l[25] = 0.25;
    const p = computePeaks([l, r], rate);
    expect(p.length).toBe(3);
    expect(Array.from(p)).toEqual([0.5, 1, 0.25]);
  });

  test("el pico de un tramo", () => {
    const p = new Float32Array(PEAKS_PER_S * 2);
    p[150] = 0.8; // en 1,5 s
    expect(peakBetween(p, 1400, 1600)).toBeCloseTo(0.8);
    expect(peakBetween(p, 0, 1000)).toBe(0);
  });

  test("se agarra la marca más cercana", () => {
    const marks = [
      { key: 1, tMs: 1000 },
      { key: 2, tMs: 1200 },
    ];
    // 10 ms por pixel desde 0: la marca 1 está en x=100, la 2 en x=120.
    expect(hitMarker(marks, 103, 0, 10)).toBe(1);
    expect(hitMarker(marks, 117, 0, 10)).toBe(2);
    expect(hitMarker(marks, 140, 0, 10)).toBeNull();
  });

  test("la ventana sigue a la canción sin saltar a cada rato", () => {
    expect(followStart(0, 5000, 10_000, 200_000)).toBe(0);
    expect(followStart(0, 9000, 10_000, 200_000)).toBe(6500);
    expect(followStart(50_000, 1000, 10_000, 200_000)).toBe(0);
    expect(clampStart(199_000, 10_000, 200_000)).toBe(190_000);
  });
});
