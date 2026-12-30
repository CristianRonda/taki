import { describe, expect, test } from "bun:test";
import { color } from "@taki/design-tokens";
import { CURSOR_HOTSPOT, CURSOR_SIZE, micCursorCss, micSvg } from "./cursor";

describe("cursor de micrófono", () => {
  test("es un SVG de 32 px y el punto de clic cae dentro", () => {
    const svg = micSvg("default");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(`width="${CURSOR_SIZE}"`);
    expect(CURSOR_HOTSPOT.x).toBeLessThan(CURSOR_SIZE);
    expect(CURSOR_HOTSPOT.y).toBeLessThan(CURSOR_SIZE);
  });

  test("sobre un enlace la rejilla se prende con los colores de marca y suenan ondas", () => {
    const off = micSvg("default");
    const on = micSvg("pointer");
    expect(on).toContain(color.brand);
    expect(on).toContain(color.gold);
    expect(on.length).toBeGreaterThan(off.length);
  });

  test("el CSS trae el cursor del sistema de respaldo", () => {
    expect(micCursorCss("default")).toMatch(/^url\("data:image\/svg\+xml,.+"\) 8 4, auto$/);
    expect(micCursorCss("pointer")).toMatch(/, pointer$/);
  });

  test("no deja comillas sin escapar que rompan el url() del CSS", () => {
    const uri = micCursorCss("pointer").match(/^url\("(.+)"\)/)?.[1] ?? "";
    expect(uri).not.toContain('"');
  });
});
