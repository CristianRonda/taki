import { expect, test } from "bun:test";
import { dropIndex } from "./drag";

test("el puesto donde cae depende de cuánto se arrastró", () => {
  expect(dropIndex(2, 0, 80, 1, 5)).toBe(2);
  expect(dropIndex(2, 170, 80, 1, 5)).toBe(4);
  expect(dropIndex(2, -90, 80, 1, 5)).toBe(1);
  // No pasa delante de lo que suena (min) ni más allá del final (max).
  expect(dropIndex(2, -400, 80, 1, 5)).toBe(1);
  expect(dropIndex(2, 900, 80, 1, 5)).toBe(5);
});
