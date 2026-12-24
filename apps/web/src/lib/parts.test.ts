import { expect, test } from "bun:test";
import { freeVoices, maxSingers, roleName, whoSings } from "./parts";

const song = (voices: string[] = []) => ({ voices }) as never;
const item = (singers: string[], roles: number[], voices: string[] = [], battle = false) => ({
  singers,
  roles,
  battle,
  song: song(voices),
});

test("con voces reconocidas canta quien eligió esa voz", () => {
  const it = item(["ana", "diego"], [1, 0], ["Romeo", "Don Omar"]);
  const parts = [0, 1, -1];
  expect(whoSings(it, parts, 0)).toEqual([1]); // Romeo: Diego
  expect(whoSings(it, parts, 1)).toEqual([0]); // Don Omar: Ana
  expect(whoSings(it, parts, 2)).toEqual([0, 1]); // todos
  expect(roleName(it, 0)).toBe("Don Omar");
});

test("una voz que nadie eligió la cantan todos; solo canta todo", () => {
  const it = item(["ana", "diego"], [0, 1], ["A", "B", "C"]);
  expect(whoSings(it, [2], 0)).toEqual([0, 1]);
  expect(freeVoices(it)).toEqual([2]);
  expect(maxSingers(it)).toBe(3);
  expect(whoSings(item(["ana"], [0], ["A", "B"]), [1], 0)).toEqual([0]);
});

test("sin voces: el reparto de siempre; en batalla cantan los dos todo", () => {
  const it = item(["ana", "diego"], [0, 1]);
  expect([0, 1, 2, 3].map((i) => whoSings(it, null, i))).toEqual([[0], [1], [0, 1], [0]]);
  const battle = item(["a", "b"], [0, 1], [], true);
  expect([0, 1, 3].map((i) => whoSings(battle, null, i))).toEqual([
    [0, 1],
    [0, 1],
    [0, 1],
  ]);
  expect(whoSings({ ...battle, song: { ...battle.song, voices: ["A", "B"] } }, [0, 1], 1)).toEqual([0, 1]);
  expect(maxSingers(item(["a"], [0]))).toBe(2);
});
