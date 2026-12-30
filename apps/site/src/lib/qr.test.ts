import { describe, expect, test } from "bun:test";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { color } from "@taki/design-tokens";
import { qrPng, qrSvg } from "./qr";
import { DEUNA_QR } from "./support";

// Pinta el SVG que sale del build, módulo por módulo, y lo lee con jsQR: así se prueba el
// dibujo que ve la gente y no solo el dato. qrcode dibuja los módulos oscuros como trazos
// horizontales de un módulo de alto («M x y h n» con movimientos relativos «m dx dy»).
function rasterizeSvg(svg: string, scale = 8): { data: Uint8ClampedArray; width: number; height: number } {
  const size = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)![1]);
  const d = /<path stroke="[^"]+" d="([^"]+)"/.exec(svg)![1];
  const width = size * scale;
  const px = new Uint8ClampedArray(width * width * 4).fill(255);
  let x = 0;
  let y = 0;
  for (const [, cmd, a, b] of d.matchAll(/([MmHh])(-?[\d.]+)(?:\s(-?[\d.]+))?/g)) {
    if (cmd === "M" || cmd === "m") {
      x = (cmd === "M" ? 0 : x) + Number(a);
      y = (cmd === "M" ? 0 : y) + Number(b);
      continue;
    }
    const len = Number(a);
    const row = Math.floor(y);
    for (let col = x; col < x + len; col++)
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const i = ((row * scale + dy) * width + col * scale + dx) * 4;
          px[i] = px[i + 1] = px[i + 2] = 0;
        }
    x += len;
  }
  return { data: px, width, height: width };
}

describe("el QR de Deuna", () => {
  test("el SVG se lee igual, byte por byte, que el contenido guardado", async () => {
    const { data, width, height } = rasterizeSvg(await qrSvg());
    const read = jsQR(data, width, height);
    expect(read).not.toBeNull();
    // Con equals y no toEqual: si falla, no imprime el link de cobro (trae datos de la cuenta).
    expect(Buffer.from(read!.binaryData).equals(Buffer.from(DEUNA_QR, "utf8"))).toBe(true);
  });

  test("el PNG de «Guardar QR» también", async () => {
    const png = PNG.sync.read(await qrPng());
    const read = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    expect(read?.data === DEUNA_QR).toBe(true);
  });

  test("lleva los colores de los tokens y no trae logo ni imágenes", async () => {
    const svg = await qrSvg();
    expect(svg).toContain(`fill="${color.ink}"`);
    expect(svg).toContain(`stroke="${color["surface-0"]}"`);
    expect(svg).not.toMatch(/<image|<text/);
  });

  test("el contenido es un link de cobro de Deuna", () => {
    expect(new URL(DEUNA_QR).host).toBe("pagar.deuna.app");
  });
});
