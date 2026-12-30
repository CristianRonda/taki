import { describe, expect, test } from "bun:test";
import { PHONE_LOOK, SCREEN_ASPECT, cssPaint, phoneCssVars, rgbaPaint, screenFigures, screenSvg } from "./phone";

const island = () => screenFigures().find((f) => f.kind === "rect" && f.r === f.h / 2 && f.y < 0.1)!;

describe("el celular de «Cómo funciona»", () => {
  test("tiene la silueta de un teléfono grande de hoy (unos 9:19,5)", () => {
    expect(PHONE_LOOK.aspect).toBeGreaterThan(2.0);
    expect(PHONE_LOOK.aspect).toBeLessThan(2.2);
    // Marco fino y parejo, y la esquina de la pantalla sigue a la del cuerpo.
    expect(PHONE_LOOK.inset).toBeLessThan(0.05);
    expect(PHONE_LOOK.screen.r).toBeCloseTo(PHONE_LOOK.radius - PHONE_LOOK.inset);
  });

  test("el clip no se estira y solo pierde margen por los lados", () => {
    const { clip } = PHONE_LOOK;
    expect(clip.h / clip.w).toBeCloseTo(682 / 406);
    // Los clips dejan unos 17 px de margen por lado en 406: se pierden menos de 10 y centrado.
    expect((-clip.x / clip.w) * 406).toBeLessThan(10);
    expect(clip.x + clip.w / 2).toBeCloseTo(0.5);
  });

  test("la isla no tapa el clip y el clip termina antes de la barra del navegador", () => {
    const { clip } = PHONE_LOOK;
    const i = island();
    expect(i.kind).toBe("rect");
    if (i.kind !== "rect") return;
    expect(i.y + i.h).toBeLessThanOrEqual(clip.y);
    const pill = screenFigures().find((f) => f.kind === "rect" && f.y > clip.y + clip.h && f.r === f.h / 2)!;
    expect(pill).toBeDefined();
    if (pill.kind !== "rect") return;
    expect(pill.y + pill.h).toBeLessThan(SCREEN_ASPECT);
  });

  test("todo lo que se pinta cabe en la pantalla", () => {
    for (const f of screenFigures()) {
      if (f.kind === "text") continue;
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.y + f.h).toBeLessThanOrEqual(SCREEN_ASPECT + 1e-9);
    }
  });

  test("los colores salen de los tokens: variables en el CSS, el mismo tono en el canvas", () => {
    const html = screenSvg() + phoneCssVars();
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(cssPaint({ a: "surface-0", b: "brand", t: 0.14, alpha: 0.5 })).toBe(
      "color-mix(in srgb, color-mix(in srgb, var(--surface-0), var(--brand) 14%) 50%, transparent)",
    );
    // surface-0 #0B0A14 con un 50 % de ink #F4F2FF, mezclado en sRGB.
    expect(rgbaPaint({ a: "surface-0", b: "ink", t: 0.5 })).toBe("rgba(128, 126, 138, 1)");
  });
});
