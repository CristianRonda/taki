import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { blocksTracking, decideConsent, parseConsent, serializeConsent, sitePolicyVersion } from "./consent";

const V = "2026-12-30.1";

describe("decideConsent", () => {
  test("sin nada guardado, se pregunta", () => {
    expect(decideConsent(null, V, {})).toBe("ask");
  });

  test("lo elegido con esta versión vale", () => {
    expect(decideConsent({ choice: "accepted", version: V }, V, {})).toBe("granted");
    expect(decideConsent({ choice: "rejected", version: V }, V, {})).toBe("denied");
  });

  test("si cambió la versión de la política, se vuelve a preguntar (aceptado o no)", () => {
    expect(decideConsent({ choice: "accepted", version: "2026-01-01.1" }, V, {})).toBe("ask");
    expect(decideConsent({ choice: "rejected", version: "2026-01-01.1" }, V, {})).toBe("ask");
  });

  test("GPC o DNT cuentan como rechazo, sin preguntar, aunque antes haya aceptado", () => {
    expect(decideConsent(null, V, { globalPrivacyControl: true })).toBe("denied");
    expect(decideConsent(null, V, { doNotTrack: "1" })).toBe("denied");
    expect(decideConsent({ choice: "accepted", version: V }, V, { globalPrivacyControl: true })).toBe("denied");
  });

  test("DNT apagado o sin decir no bloquea", () => {
    expect(blocksTracking({ doNotTrack: "0" })).toBe(false);
    expect(blocksTracking({ doNotTrack: "unspecified", globalPrivacyControl: false })).toBe(false);
    expect(blocksTracking({ doNotTrack: null })).toBe(false);
  });
});

describe("lo guardado", () => {
  test("ida y vuelta", () => {
    expect(parseConsent(serializeConsent("accepted", V))).toEqual({ choice: "accepted", version: V });
  });

  test("lo roto o incompleto es como no haber elegido", () => {
    for (const raw of [
      null,
      "",
      "sí",
      "{}",
      '{"choice":"maybe","version":"1"}',
      '{"choice":"accepted"}',
      '{"choice":"accepted","version":""}',
    ]) {
      expect(parseConsent(raw)).toBeNull();
    }
  });
});

describe("sitePolicyVersion", () => {
  test("lee la versión del sitio de la política de verdad, aparte de la de la app", () => {
    const md = readFileSync(new URL("../../../docs/legal/privacidad.md", import.meta.url), "utf8");
    const terms = readFileSync(new URL("../../../crates/taki-server/src/terms.rs", import.meta.url), "utf8");
    const appVersion = /pub const VERSION: &str = "([^"]+)"/.exec(terms)?.[1];
    expect(sitePolicyVersion(md)).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(md).toContain(`**Versión ${appVersion}**`);
  });

  test("sin la línea, falla el build en vez de guardar una versión vacía", () => {
    expect(() => sitePolicyVersion("# Política")).toThrow();
  });
});
