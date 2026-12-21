// Energía de graves del audio que suena, para que el escenario 3D baile al ritmo.
import { useEffect, useRef } from "react";
import { log } from "./logger";

export type Beat = { energy: number; beat: boolean };

const sources = new WeakMap<HTMLMediaElement, { ctx: AudioContext; an: AnalyserNode }>();

/** Conecta un analizador al <audio> (una sola vez por elemento) y lee la energía en cada cuadro. */
export function useBeat(audio: React.RefObject<HTMLAudioElement | null>, enabled: boolean) {
  const out = useRef<Beat>({ energy: 0, beat: false });
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let stop = false;
    let avg = 0;
    let last = 0;
    (async () => {
      const el = audio.current;
      if (!el) return;
      let s = sources.get(el);
      if (!s) {
        const ctx = new AudioContext();
        await ctx.resume().catch(() => {});
        // Si el navegador no deja arrancar el audio, no se toca: el <audio> sigue sonando solo.
        if (ctx.state !== "running") {
          log("info", "Escenario 3D: sin análisis de ritmo (el navegador no dejó abrir el audio)");
          ctx.close().catch(() => {});
          return;
        }
        const src = ctx.createMediaElementSource(el);
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        src.connect(an);
        an.connect(ctx.destination);
        s = { ctx, an };
        sources.set(el, s);
      }
      const bins = new Uint8Array(s.an.frequencyBinCount);
      const loop = (now: number) => {
        if (stop) return;
        s!.an.getByteFrequencyData(bins);
        let e = 0;
        for (let i = 1; i < 10; i++) e += bins[i];
        e /= 9 * 255;
        avg = avg * 0.95 + e * 0.05;
        const beat = e > avg * 1.25 && e > 0.25 && now - last > 280;
        if (beat) last = now;
        out.current = { energy: e, beat };
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    })();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
  }, [enabled, audio]);
  return out;
}
