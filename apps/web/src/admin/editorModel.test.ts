import { describe, expect, test } from "bun:test";
import { layoutRows, movingKeys, moveRows, pickRows, ROW_GAP, ROW_H, type Row } from "./editorModel";

const rows: Row[] = [
  { key: 1, tMs: 10_000, text: "a" },
  { key: 2, tMs: 14_000, text: "b" },
  { key: 3, tMs: 14_200, text: "c" },
  { key: 4, tMs: 30_000, text: "d" },
];

describe("editor de letra", () => {
  test("cada línea va a la altura de su tiempo; si choca, justo debajo", () => {
    const ys = layoutRows(rows, 0.02); // 20 px por segundo
    expect(ys[0]).toBe(200 - ROW_H / 2);
    expect(ys[1]).toBe(280 - ROW_H / 2);
    expect(ys[2]).toBe(ys[1] + ROW_H + ROW_GAP);
    expect(ys[3]).toBe(600 - ROW_H / 2);
  });

  test("mover las elegidas o desde la elegida hasta el final", () => {
    expect([...movingKeys(rows, new Set([2]), false)]).toEqual([2]);
    expect([...movingKeys(rows, new Set([2]), true)]).toEqual([2, 3, 4]);
    const moved = moveRows(rows, movingKeys(rows, new Set([2]), true), 500);
    expect(moved.map((r) => r.tMs)).toEqual([10_000, 14_500, 14_700, 30_500]);
  });

  test("no se pasa de 0", () => {
    const moved = moveRows(rows, new Set([1, 2]), -20_000);
    expect(moved.map((r) => r.tMs)).toEqual([0, 4_000, 14_200, 30_000]);
  });

  test("elegir una, sumar con Ctrl y un rango con Shift", () => {
    expect([...pickRows(rows, new Set([1]), 1, 3, {})]).toEqual([3]);
    expect([...pickRows(rows, new Set([1]), 1, 3, { toggle: true })]).toEqual([1, 3]);
    expect([...pickRows(rows, new Set([1, 3]), 1, 3, { toggle: true })]).toEqual([1]);
    expect([...pickRows(rows, new Set([1]), 1, 3, { range: true })]).toEqual([1, 2, 3]);
  });
});
