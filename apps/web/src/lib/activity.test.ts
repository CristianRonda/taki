import { describe, expect, test } from "bun:test";
import { countLine, detailLine, progressOf, shortLine, titleOf, type Task } from "./activity";

const task = (t: Partial<Task>): Task => ({
  kind: "review",
  title: null,
  artist: null,
  stage: null,
  pct: null,
  done: null,
  total: null,
  found: null,
  waiting: null,
  sinceMs: null,
  ...t,
});

describe("burbuja de actividad", () => {
  test("cuántas van, en una línea corta", () => {
    expect(shortLine(task({ done: 12, total: 107 }))).toBe("Letras · 12 de 107");
    expect(shortLine(task({ kind: "separate", total: 5 }))).toBe("IA · quedan 5");
    expect(shortLine(task({ kind: "queue", stage: "download", pct: 40 }))).toBe("Cola · bajando 40 %");
    expect(shortLine(task({ kind: "import", done: 1, total: 3, waiting: "singing" }))).toBe("Cargando · en pausa");
    expect(shortLine(task({ kind: "review", done: 1, total: 3, waiting: "paused" }))).toBe("Letras · en pausa");
    expect(shortLine(task({ kind: "review", done: 1, total: 3, waiting: "busy" }))).toBe("Letras · esperando");
    // «Arreglar todas».
    const fix = task({ kind: "fixAll", what: "shift", title: "Lo Dudo", artist: "José José", done: 2, total: 15, found: 2 });
    expect(shortLine(fix)).toBe("Arreglos · 2 de 15");
    expect(titleOf(fix)).toBe("Arreglando letras");
    expect(detailLine(fix)).toBe("Corriendo «Lo Dudo» de José José");
    expect(countLine(fix)).toBe("2 de 15 · 2 ya quedaron bien");
  });

  test("el avance sale de cuántas van o del porcentaje", () => {
    expect(progressOf(task({ done: 1, total: 4 }))).toBe(0.25);
    expect(progressOf(task({ kind: "queue", pct: 60 }))).toBe(0.6);
    expect(progressOf(task({ kind: "separate", total: 3 }))).toBeNull();
    expect(progressOf(task({}))).toBeNull();
  });

  test("qué hace con la canción de ahora", () => {
    expect(detailLine(task({ title: "Lo Dudo", artist: "José José" }))).toBe("Escuchando «Lo Dudo» de José José");
    expect(detailLine(task({ kind: "import", title: "Afuera", stage: "lyrics" }))).toBe("«Afuera»: buscando la letra");
  });
});

test("un arreglo pedido desde el admin dice cuál es y de qué canción", () => {
  const t: Task = {
    kind: "fix",
    what: "fromAudio",
    title: "Lo Dudo",
    artist: "José José",
    stage: null,
    pct: null,
    done: null,
    total: null,
    found: null,
    waiting: null,
    sinceMs: 1,
  };
  expect(titleOf(t)).toBe("Sacando la letra del audio");
  expect(shortLine(t)).toBe("Letra del audio");
  expect(detailLine(t)).toBe("Escuchando «Lo Dudo» de José José");
  expect(progressOf(t)).toBeNull();
});
