import { describe, expect, test } from "bun:test";
import { gate, summarize, tooFar, toDb } from "./calib";

const c = { voiceDb: -20, ambientDb: -50, at: 0 };

describe("calibración del micrófono", () => {
  test("tu voz pasa y la de al lado (8 dB más bajo y más) no", () => {
    expect(gate(-20, c).mine).toBe(true);
    expect(gate(-20, c).level).toBe(0);
    expect(gate(-29, c).mine).toBe(true);
    expect(gate(-31, c).mine).toBe(false);
  });
  test("en una sala ruidosa manda el ruido", () => {
    const loud = { voiceDb: -20, ambientDb: -28, at: 0 };
    expect(gate(-24, loud).mine).toBe(false);
    expect(gate(-21, loud).mine).toBe(true);
  });
  test("cantar lejos del celular avisa", () => {
    expect(tooFar(-38, c)).toBe(true);
    expect(tooFar(-20, c)).toBe(false);
    expect(tooFar(-48, c)).toBe(false);
  });
  test("resumen: la mitad más fuerte para la voz", () => {
    expect(summarize([-60, -60, -22, -20, -18, -60], true)).toBe(-20);
    expect(summarize([-50, -52, -48], false)).toBe(-50);
    expect(Math.round(toDb(0.1))).toBe(-20);
  });
});
