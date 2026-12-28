import { describe, expect, test } from "bun:test";
import { inDesktopApp, trayPlace } from "./desktop";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("inDesktopApp", () => {
  test("la ventana de Taki abre /tv?app=1 y se recuerda al volver de la biblioteca", () => {
    const s = memory();
    expect(inDesktopApp("", s)).toBe(false);
    expect(inDesktopApp("?app=1", s)).toBe(true);
    expect(inDesktopApp("", s)).toBe(true);
  });
  test("en el navegador no", () => {
    expect(inDesktopApp("?app=0", memory())).toBe(false);
  });
});

test("dónde queda Taki al cerrar la ventana", () => {
  expect(trayPlace("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toContain("barra de menú");
  expect(trayPlace("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toContain("reloj");
});
