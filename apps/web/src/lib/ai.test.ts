import { expect, test } from "bun:test";
import { estimate, pickRows, usd, type Model } from "./ai";

const m = (id: string, o: Partial<Model> = {}): Model => ({
  id,
  name: id,
  owner: "",
  kind: "text",
  priceIn: 0.17,
  priceOut: 0.36,
  perHour: null,
  tps: 500,
  quality: 3,
  preview: false,
  active: true,
  status: "",
  note: "",
  ...o,
});

const MODELS: Model[] = [
  m("openai/gpt-oss-20b", { tps: 1000 }),
  m("openai/gpt-oss-120b", { priceIn: 0.33, priceOut: 0.71, quality: 4 }),
  m("qwen/qwen3.8-27b", { priceIn: 0.8, priceOut: 4, quality: 4, tps: 450, preview: true, status: "new" }),
  m("minimax", { priceIn: null, priceOut: null, quality: 5 }),
  m("llama-old", { priceIn: 0.05, priceOut: 0.08, active: false, status: "gone" }),
  m("whisper-large-v3-turbo", { kind: "audio", priceIn: null, priceOut: null, perHour: 0.04 }),
];

test("cuesta por cada 100", () => {
  // 100 × (160 × 0,17 + 60 × 0,36) / 1e6
  expect(estimate(MODELS[0], "trivia")).toBeCloseTo(0.00488, 6);
  // 100 canciones de 3,8 min a US$ 0,04 la hora
  expect(estimate(MODELS[5], "lyrics")).toBeCloseTo(0.2533, 3);
  expect(estimate(MODELS[3], "trivia")).toBeNull();
});

test("el selector pone primero el recomendado y al final lo que no sirve", () => {
  const rows = pickRows(MODELS, "trivia", "rec");
  expect(rows.map((r) => r.m.id)).toEqual(["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "minimax", "llama-old"]);
  const first = rows[0].tags.map((t) => t.label);
  expect(first).toEqual(["Recomendado", "Más barato", "Más rápido"]);
  expect(rows[1].tags.map((t) => t.label)).toEqual(["Mejor"]);
  expect(rows[2].tags.map((t) => t.label)).toEqual(["Nuevo", "Vista previa"]);
  expect(rows[3].off && rows[3].note.includes("no publica")).toBe(true);
  expect(rows[4].tags.at(-1)?.label).toBe("Retirado");
  // Solo los de audio para la letra.
  expect(pickRows(MODELS, "lyrics", "rec").map((r) => r.m.id)).toEqual(["whisper-large-v3-turbo"]);
});

test("ordenar por mejor y más rápido", () => {
  expect(pickRows(MODELS, "trivia", "best")[0].m.id).toBe("openai/gpt-oss-120b");
  expect(pickRows(MODELS, "trivia", "fast")[0].m.id).toBe("openai/gpt-oss-20b");
  expect(pickRows(MODELS, "trivia", "cheap")[0].m.id).toBe("openai/gpt-oss-20b");
});

test("dólares a la ecuatoriana", () => {
  expect(usd(0.00004)).toBe("US$ 0,00004");
  expect(usd(0.0123)).toBe("US$ 0,012");
  expect(usd(1.25)).toBe("US$ 1,25");
  expect(usd(0)).toBe("US$ 0,00");
  expect(usd(null)).toBe("—");
});
