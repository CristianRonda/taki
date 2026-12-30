import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Beats, beatAt, formatOrder, musicUrl, parseBeats, pulseAt } from "./music";

// Cuatro golpes por segundo y un compás cada cuatro: fácil de razonar.
const B: Beats = { bpm: 240, duration: 2, beats: [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75], bars: [0, 1] };

describe("formatOrder", () => {
  test("prefiere Opus si el navegador lo toca, con el .m4a de respaldo", () => {
    expect(formatOrder(() => "probably")).toEqual(["opus", "m4a"]);
    expect(formatOrder(() => "maybe")).toEqual(["opus", "m4a"]);
  });
  test("un Safari sin Opus va directo al .m4a", () => {
    expect(formatOrder((m) => (m.includes("opus") ? "" : "maybe"))).toEqual(["m4a", "opus"]);
  });
  test("las URL apuntan a public/audio", () => {
    expect(musicUrl("opus")).toBe("/audio/taki-loop.opus");
    expect(musicUrl("m4a")).toBe("/audio/taki-loop.m4a");
  });
});

describe("parseBeats", () => {
  test("acepta un mapa bien formado", () => {
    expect(parseBeats(B)).toEqual(B);
  });
  test("lo roto da null y la música suena igual sin latir", () => {
    expect(parseBeats(null)).toBeNull();
    expect(parseBeats("hola")).toBeNull();
    expect(parseBeats({ ...B, bpm: 0 })).toBeNull();
    expect(parseBeats({ ...B, duration: -1 })).toBeNull();
    expect(parseBeats({ ...B, beats: [] })).toBeNull();
    expect(parseBeats({ ...B, beats: [0, 0.5, 0.25] })).toBeNull();
    expect(parseBeats({ ...B, beats: [0, "1"] })).toBeNull();
    expect(parseBeats({ ...B, bars: [0, 2] })).toBeNull();
  });
  test("el beats.json que se publica es válido y calza con su tempo", () => {
    const raw = JSON.parse(readFileSync(join(import.meta.dir, "../../public/audio/beats.json"), "utf8"));
    const b = parseBeats(raw);
    expect(b).not.toBeNull();
    const beat = 60 / b!.bpm;
    expect(b!.beats.length * beat).toBeCloseTo(b!.duration, 2);
    expect(b!.bars.length * 4).toBe(b!.beats.length);
    expect(b!.duration).toBeGreaterThanOrEqual(60);
    expect(b!.duration).toBeLessThanOrEqual(90);
  });
});

describe("beatAt", () => {
  test("encuentra el golpe y los segundos desde él", () => {
    expect(beatAt(B, 0)).toEqual({ index: 0, since: 0, downbeat: true });
    const p = beatAt(B, 0.6);
    expect(p.index).toBe(2);
    expect(p.since).toBeCloseTo(0.1);
    expect(p.downbeat).toBe(false);
    expect(beatAt(B, 1.1).downbeat).toBe(true);
  });
  test("da la vuelta como el loop", () => {
    const p = beatAt(B, 2.3);
    expect(p.index).toBe(1);
    expect(p.since).toBeCloseTo(0.05);
    expect(beatAt(B, 41).index).toBe(4);
  });
  test("si el primer golpe no está en 0, antes de él cuenta el último de la vuelta anterior", () => {
    const late: Beats = { ...B, beats: [0.1, 1.1], bars: [0.1] };
    const p = beatAt(late, 0.05);
    expect(p.index).toBe(1);
    expect(p.since).toBeCloseTo(0.95);
  });
});

describe("pulseAt", () => {
  test("late fuerte en el compás, menos en los otros golpes y se apaga entre golpes", () => {
    expect(pulseAt(B, 0)).toBeCloseTo(1);
    expect(pulseAt(B, 0.25)).toBeCloseTo(0.55);
    expect(pulseAt(B, 0.2)).toBeLessThan(0.4);
    for (let t = 0; t < 4; t += 0.01) {
      const v = pulseAt(B, t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});
