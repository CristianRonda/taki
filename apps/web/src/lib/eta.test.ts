import { describe, expect, test } from "bun:test";
import { batchRemaining, DEFAULT_SONG_MS, finishesAt, fmtRemaining, remainingMs } from "./eta";

describe("cuánto falta", () => {
  test("al ritmo de lo hecho", () => {
    expect(remainingMs(10, 40, 60_000)).toBe(180_000);
    expect(remainingMs(0, 40, 60_000)).toBeNull();
    expect(remainingMs(40, 40, 60_000)).toBe(0);
  });

  test("en palabras", () => {
    expect(fmtRemaining(12_000)).toBe("≈ 10 s");
    expect(fmtRemaining(3 * 60_000)).toBe("≈ 3 min");
    expect(fmtRemaining(80 * 60_000)).toBe("≈ 1 h 20 min");
    expect(fmtRemaining(120 * 60_000)).toBe("≈ 2 h");
  });

  test("a qué hora termina, solo si es largo", () => {
    const now = new Date(2026, 11, 21, 22, 0);
    expect(finishesAt(5 * 60_000, now)).toBeNull();
    expect(finishesAt(100 * 60_000, now)).toBe("a las 23:40");
    expect(finishesAt(3 * 3600_000, now)).toBe("mañana a las 01:00");
  });

  test("la carga de canciones usa lo que van tardando", () => {
    const now = 1_000_000;
    const items = [
      { state: "ready", startedMs: 0, finishedMs: 100_000 },
      { state: "ready", startedMs: 100_000, finishedMs: 300_000 },
      { state: "exists", startedMs: 300_000, finishedMs: 300_100 },
      { state: "working", startedMs: now - 50_000, finishedMs: null },
      { state: "waiting", startedMs: null, finishedMs: null },
      { state: "waiting", startedMs: null, finishedMs: null },
    ];
    // Promedio 150 s: dos que esperan (300 s) + a la de ahora le faltan 100 s.
    expect(batchRemaining(items, now)).toEqual({ ms: 400_000, guess: false });
    const fresh = [{ state: "waiting", startedMs: null, finishedMs: null }];
    expect(batchRemaining(fresh, now)).toEqual({ ms: DEFAULT_SONG_MS, guess: true });
    expect(batchRemaining([{ state: "ready", startedMs: 0, finishedMs: 1 }], now)).toBeNull();
  });
});
