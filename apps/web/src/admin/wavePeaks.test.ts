import { describe, expect, test } from "bun:test";
import { clampStart, computePeaks, followStart, hitMarker, nextStep, peakBetween, PEAKS_PER_S, zoomAround } from "./wavePeaks";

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

describe("zoom con el gesto", () => {
  test("lo que está bajo el mouse no se mueve", () => {
    const z = zoomAround(10_000, 10_000, 0.5, 15_000, 2_000, 60_000);
    expect(z.size).toBe(5_000);
    expect(z.start).toBe(12_500);
    // 15 s sigue a la mitad de la ventana
    expect((15_000 - z.start) / z.size).toBe(0.5);
  });
  test("no pasa de los límites", () => {
    expect(zoomAround(0, 3_000, 0.1, 1_000, 2_000, 60_000).size).toBe(2_000);
    expect(zoomAround(0, 50_000, 4, 1_000, 2_000, 60_000).size).toBe(60_000);
  });
  test("los botones siguen desde donde quedó", () => {
    expect(nextStep([5_000, 10_000, 20_000], 7_300, 1)).toBe(10_000);
    expect(nextStep([5_000, 10_000, 20_000], 7_300, -1)).toBe(5_000);
    expect(nextStep([5_000, 10_000, 20_000], 20_000, 1)).toBe(20_000);
  });
});
