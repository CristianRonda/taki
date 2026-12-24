import type { Question, TeamResult, TriviaGame } from "@taki/protocol";
import { describe, expect, test } from "bun:test";
import { asTeamGame, loadingPlan, ranking, said, teamWhy, totalsUntil, truth } from "./trivia";

const q = (over: Partial<Question> = {}): Question => ({
  id: "intro:a",
  kind: "intro",
  prompt: "¿Quién la canta?",
  line: null,
  options: ["Ana", "Diego", "Majo", "Kevin"],
  answer: 1,
  clip: null,
  after: null,
  picture: null,
  song: { id: "a", title: "Luna", artist: "Diego", year: 1995, cover: null },
  playing: null,
  ...over,
});
const res = (team: number, choice: number | null, points: number, votes: [string, number][] = []): TeamResult => ({
  team,
  choice,
  ms: 1000,
  correct: points > 0,
  points,
  votes: votes.map(([player, c], i) => ({ player, choice: c, ms: 1000 + i, tag: null })),
});

describe("trivia", () => {
  test("cómo se dice la respuesta", () => {
    expect(truth(q())).toBe("Diego");
    expect(truth(q({ kind: "trueFalse", options: ["Verdadero", "Falso"], answer: 0 }))).toBe("verdadero");
    expect(said(q({ kind: "year", options: [], answer: 1995 }), 1997)).toBe("1997");
  });

  test("por qué el equipo eligió eso", () => {
    expect(
      teamWhy(
        q(),
        res(0, 1, 900, [
          ["a", 1],
          ["b", 1],
          ["c", 0],
        ]),
      ),
    ).toBe("2 de 3 dijeron Diego");
    expect(
      teamWhy(
        q(),
        res(0, 0, 0, [
          ["a", 0],
          ["b", 1],
        ]),
      ),
    ).toBe("Empate: se fueron con Ana");
    expect(teamWhy(q(), res(0, null, 0))).toBe("Nadie respondió");
    const y = q({ kind: "year", options: [], answer: 1995 });
    expect(teamWhy(y, res(0, 1995, 1000, [["a", 1995]]))).toBe("Dijo 1995 · ¡exacto!");
    expect(
      teamWhy(
        y,
        res(0, 1997, 700, [
          ["a", 1990],
          ["b", 1997],
          ["c", 2000],
        ]),
      ),
    ).toBe("El del medio: 1997 · por 2");
  });

  test("puestos con empates", () => {
    expect(ranking([500, 900, 500, 100])).toEqual([1, 0, 1, 3]);
  });

  test("la animación de armar dura lo mismo que en taki-core", () => {
    // loading_ms(2) = 6325 ms
    expect(Math.round(loadingPlan(2).D * 1000)).toBe(6325);
  });

  test("sumas y el final como si fuera Equipos", () => {
    const g = {
      teams: [
        { name: "Rojo", color: "", members: ["a"] },
        { name: "Azul", color: "", members: ["b"] },
      ],
      questions: [q(), q(), q(), q(), q()],
      results: [[res(0, 1, 900), res(1, 0, 0)], [res(0, 0, 0), res(1, 1, 800)], [res(0, 1, 700), res(1, 1, 600)], [], []],
      total: 5,
      current: 2,
      winners: [0],
      settings: { versus: false },
      roster: { settings: {} },
    } as unknown as TriviaGame;
    expect(totalsUntil(g, 3)).toEqual([1600, 1400]);
    const tg = asTeamGame({ ...g, results: g.results.slice(0, 3) });
    expect(tg.teams.map((t) => t.name)).toEqual(["Rojo", "Azul"]);
    // Una por pregunta en el final (antes eran rondas de 4 y con 8 salían solo 2).
    expect(tg.rounds.map((r) => r.song.title)).toEqual(["Pregunta 1", "Pregunta 2", "Pregunta 3"]);
    expect(tg.rounds[1].scores.find((s) => s.team === 1)?.points).toBe(800);
    // Con más de 10 no caben: de a 2.
    const many = Array.from({ length: 12 }, () => [res(0, 1, 100), res(1, 0, 0)]);
    const big = asTeamGame({ ...g, questions: many.map(() => q()), results: many, total: 12 });
    expect(big.rounds.length).toBe(6);
    expect(big.rounds[0].song.title).toBe("Preguntas 1 y 2");
    expect(big.rounds[0].scores.find((s) => s.team === 0)?.points).toBe(200);
  });
});
