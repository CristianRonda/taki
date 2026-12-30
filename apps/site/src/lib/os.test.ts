import { describe, expect, test } from "bun:test";
import { detectOs } from "./os";

describe("detectOs", () => {
  test("reconoce Mac, Windows y Linux por el user agent", () => {
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15")).toBe("mac");
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")).toBe("windows");
    expect(detectOs("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")).toBe("linux");
  });
  test("en un celular o tablet no ofrece instalador (Taki va en la compu)", () => {
    expect(detectOs("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBeNull();
    expect(detectOs("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile")).toBeNull();
    expect(detectOs("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)")).toBeNull();
  });
  test("un iPad que se hace pasar por Mac se detecta por la plataforma táctil", () => {
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "iPad")).toBeNull();
  });
  test("lo desconocido da null", () => {
    expect(detectOs("")).toBeNull();
    expect(detectOs("curl/8.0")).toBeNull();
  });
});
