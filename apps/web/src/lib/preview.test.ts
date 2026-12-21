import { expect, test } from "bun:test";
import { previewStart } from "./preview";

test("la muestra empieza a un tercio y nunca pasa del final", () => {
  expect(previewStart(180)).toBe(59);
  expect(previewStart(40)).toBe(13);
  expect(previewStart(20)).toBe(0);
  expect(previewStart(0)).toBe(0);
});
