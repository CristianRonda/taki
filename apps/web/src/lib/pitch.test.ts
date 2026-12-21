import { expect, test } from "bun:test";
import { hzToCents, yin } from "./pitch";

const tone = (hz: number, rate = 16000, n = 1024) =>
  Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate) * 0.5);

test("YIN encuentra la nota (igual que en Rust)", () => {
  expect(Math.abs(yin(tone(440), 16000)! - 440)).toBeLessThan(2);
  expect(Math.abs(yin(tone(196), 16000)! - 196)).toBeLessThan(1.5);
  expect(yin(new Float32Array(1024), 16000)).toBeNull();
  expect(hzToCents(440)).toBe(6900);
  expect(hzToCents(261.63)).toBe(6000);
});
