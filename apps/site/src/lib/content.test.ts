import { describe, expect, test } from "bun:test";
import { FAQ } from "./content";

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
