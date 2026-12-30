import { describe, expect, test } from "bun:test";
import * as content from "./content";
import { FAQ, PRIVACY } from "./content";

// Formas del voseo que se cuelan al escribir rápido: la landing va con tuteo, como la app.
// Con lookarounds de Unicode y no \b: para \b la «á» final no es letra y «tocá» no daría match.
const VOSEO = /(?<!\p{L})(podés|tenés|querés|sabés|hacé|tocá|pegá|escaneá|mirá|bajá|poné|elegí|permití|aceptá|entrá|usá|revisá)(?!\p{L})/iu;

describe("FAQ", () => {
  test("tiene entre 8 y 10 preguntas", () => {
    expect(FAQ.length).toBeGreaterThanOrEqual(8);
    expect(FAQ.length).toBeLessThanOrEqual(10);
  });
  test("ninguna respuesta pasa de 320 caracteres", () => {
    for (const { a } of FAQ) expect(a.length).toBeLessThanOrEqual(320);
  });
  test("las preguntas no se repiten y terminan con signo de pregunta", () => {
    const qs = FAQ.map((f) => f.q);
    expect(new Set(qs).size).toBe(qs.length);
    for (const q of qs) expect(q).toMatch(/^¿.+\?$/);
  });
  test("el detector de voseo reconoce las formas y deja pasar el tuteo", () => {
    expect("Tocá el QR.").toMatch(VOSEO);
    expect("Si podés, escaneá").toMatch(VOSEO);
    expect("Toca el QR, escanea y acepta.").not.toMatch(VOSEO);
  });
  test("nada de voseo", () => {
    for (const { q, a } of FAQ) {
      expect(q).not.toMatch(VOSEO);
      expect(a).not.toMatch(VOSEO);
    }
  });
});

// Todos los textos de content.ts, recorridos a cualquier profundidad.
function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

describe("todos los textos", () => {
  test("hay muchos que revisar (si no, el recorrido se rompió)", () => {
    expect(strings(content).length).toBeGreaterThan(40);
  });
  test("nada de voseo en ninguna sección", () => {
    for (const s of strings(content)) expect(s).not.toMatch(VOSEO);
  });
});

describe("privacidad", () => {
  // La privacidad del manual: con key, Groq recibe el audio y también títulos y artistas para la trivia.
  test("lo de Groq no promete de menos: dice el audio y la trivia, sin «solo»", () => {
    for (const text of [PRIVACY.points.join(" "), FAQ.find((f) => f.q.includes("datos salen"))!.a]) {
      const groq = text.slice(text.indexOf("Groq"));
      expect(groq).toContain("audio");
      expect(groq).toContain("trivia");
      expect(groq).not.toMatch(/Groq solo/);
    }
  });
  test("el registro de uso dice que no se apaga", () => {
    expect(PRIVACY.points.join(" ")).toContain("no se apaga");
  });
});
