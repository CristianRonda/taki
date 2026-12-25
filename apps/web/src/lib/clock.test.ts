import { describe, expect, test } from "bun:test";
import { animClock } from "./clock";

/** Un AudioContext de mentira: estado y reloj se cambian a mano. */
const audio = (state: string, currentTime: number) => ({ state, currentTime });

describe("animClock", () => {
  test("sin audio sigue el reloj de la página", () => {
    let page = 1000;
    const clock = animClock(() => page, null, 0);
    page = 1002.5;
    expect(clock(null)).toBeCloseTo(2.5);
  });

  test("con audio sonando desde el principio sigue el reloj del audio", () => {
    const ctx = audio("running", 0);
    const clock = animClock(() => 1000, ctx, 0.06);
    ctx.currentTime = 1.06;
    expect(clock(ctx)).toBeCloseTo(1);
  });

  // La app de escritorio (WKWebView) crea el AudioContext «suspended» y a los pocos
  // milisegundos pasa a «running»: la animación se quedaba congelada en el cuadro 0.
  test("si el audio nace en pausa y arranca después, la animación sigue sin saltos", () => {
    let page = 5000;
    const ctx = audio("suspended", 0);
    const clock = animClock(() => page, ctx, 0.06);
    page = 5000.1;
    expect(clock(ctx)).toBeCloseTo(0.1);
    ctx.state = "running";
    ctx.currentTime = 0.02;
    expect(clock(ctx)).toBeCloseTo(0.1);
    ctx.currentTime = 1.02;
    page = 5001.1;
    expect(clock(ctx)).toBeCloseTo(1.1);
  });

  test("empieza a mitad (`from`) con cualquiera de los dos relojes", () => {
    let page = 10;
    const clock = animClock(() => page, null, 0, 3);
    page = 11;
    expect(clock(null)).toBeCloseTo(4);
    const ctx = audio("running", 0);
    const onAudio = animClock(() => 0, ctx, 0.06, 3);
    ctx.currentTime = 0.06;
    expect(onAudio(ctx)).toBeCloseTo(3);
  });
});
