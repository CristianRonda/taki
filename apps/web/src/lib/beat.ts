// Escucha la música que suena para que los personajes del escenario 3D bailen con
// ella: fuerza (RMS), graves y agudos, golpes del bombo, tempo estimado y si la
// canción subió de energía (el coro).
import { useEffect, useRef } from "react";
import { log } from "./logger";

export type Beat = {
  /** Graves (0–1), lo de siempre: lo usan los efectos de luz. */
  energy: number;
  /** Hubo golpe en este cuadro. */
  beat: boolean;
  /** Volumen suavizado (0–1). */
  loud: number;
  low: number;
  high: number;
  /** Tiempos transcurridos (sube 1 por tiempo, sin saltos). */
  phase: number;
  /** Segundos por tiempo. */
  period: number;
  /** Sección fuerte (coro) frente a lo que venía sonando. */
  hype: boolean;
  /** Ya se midió el tempo con suficientes golpes. */
  locked: boolean;
};

export const quietBeat = (): Beat => ({
  energy: 0,
  beat: false,
  loud: 0,
  low: 0,
  high: 0,
  phase: 0,
  period: 0.6,
  hype: false,
  locked: false,
});

const sources = new WeakMap<HTMLMediaElement, { ctx: AudioContext; an: AnalyserNode }>();
const follow = (cur: number, x: number, up: number, down: number) => cur + (x - cur) * (x > cur ? up : down);

/** Mide una banda de frecuencias (magnitud media, lineal). */
function band(arr: Float32Array, sr: number, lo: number, hi: number) {
  const hz = sr / 2 / arr.length;
  let s = 0;
  let n = 0;
  for (let i = Math.max(1, Math.floor(lo / hz)); i <= Math.min(arr.length - 1, Math.ceil(hi / hz)); i++) {
    s += 10 ** (arr[i] / 20);
    n++;
  }
  return n ? s / n : 0;
}

/** Conecta un analizador al <audio> (una sola vez por elemento) y lo lee en cada cuadro. */
export function useBeat(audio: React.RefObject<HTMLAudioElement | null>, enabled: boolean) {
  const out = useRef<Beat>(quietBeat());
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let stop = false;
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
        an.fftSize = 2048;
        an.smoothingTimeConstant = 0.35;
        src.connect(an);
        an.connect(ctx.destination);
        s = { ctx, an };
        sources.set(el, s);
      }
      const { ctx, an } = s;
      const freq = new Float32Array(an.frequencyBinCount);
      const time = new Float32Array(an.fftSize);
      const st = { prevLow: 0, flux: 0, lastOn: 0, iois: [] as number[], err: 0, shortE: 0, longE: 0.0001, lastT: performance.now() };
      const b = out.current;
      const loop = (nowMs: number) => {
        if (stop) return;
        const dt = Math.min(0.05, (nowMs - st.lastT) / 1000);
        st.lastT = nowMs;
        const now = nowMs / 1000;
        if (el.paused) {
          b.loud *= 0.92;
          b.low *= 0.9;
          b.high *= 0.9;
          b.energy *= 0.9;
          b.beat = false;
          b.phase += dt / b.period;
          raf = requestAnimationFrame(loop);
          return;
        }
        an.getFloatFrequencyData(freq);
        an.getFloatTimeDomainData(time);
        let sq = 0;
        for (let i = 0; i < time.length; i++) sq += time[i] * time[i];
        const sr = ctx.sampleRate;
        b.loud = follow(b.loud, Math.min(1, Math.sqrt(sq / time.length) * 2.2), 0.5, 0.06);
        const low = band(freq, sr, 40, 150);
        b.low = follow(b.low, Math.min(1, low * 12), 0.6, 0.12);
        b.high = follow(b.high, Math.min(1, band(freq, sr, 6000, 12000) * 900), 0.6, 0.15);
        b.energy = b.low;
        // Golpes: subida brusca de los graves sobre su promedio.
        const flux = Math.max(0, low - st.prevLow);
        st.prevLow = low;
        st.flux = st.flux * 0.97 + flux * 0.03;
        b.beat = false;
        if (flux > st.flux * 2.6 + 0.0015 && now - st.lastOn > 0.22) {
          const ioi = now - st.lastOn;
          st.lastOn = now;
          b.beat = true;
          if (ioi < 2.2) {
            st.iois.push(ioi);
            if (st.iois.length > 12) st.iois.shift();
          }
          const sorted = [...st.iois].sort((x, y) => x - y);
          let p = sorted[Math.floor(sorted.length / 2)] || b.period;
          while (p < 0.42) p *= 2;
          while (p > 1.2) p /= 2;
          b.period += (p - b.period) * 0.25;
          b.locked = st.iois.length > 3;
          // La fase se corrige poco a poco, para que el baile no salte.
          st.err = b.phase - Math.round(b.phase);
        }
        const fix = st.err * Math.min(1, dt * 3);
        st.err -= fix;
        b.phase += dt / b.period - fix;
        // Sección: energía del último segundo contra la de los últimos 9.
        st.shortE += (b.loud - st.shortE) * Math.min(1, dt / 1.2);
        st.longE += (b.loud - st.longE) * Math.min(1, dt / 9);
        b.hype = st.shortE > st.longE * 1.12 && st.shortE > 0.2;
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
