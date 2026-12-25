// Animaciones del Modo Equipos: todo sale de `t` (segundos), como en el canvas.
// El reloj es el del audio (Web Audio) para que el sonido y la imagen vayan juntos.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { animClock } from "../../lib/clock";

/** `"left:10px;top:4px"` → `{ left: "10px", top: "4px" }` (los estilos del canvas tal cual). */
export function sx(css: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const part of css.split(";")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    const key = k.startsWith("--") ? k : k.replace(/^-webkit-/, "Webkit-").replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    out[key] = part.slice(i + 1).trim();
  }
  return out as CSSProperties;
}

// Colores desde los tokens, para escribir los estilos como en el canvas.
export const INK = "var(--ink)";
export const SOFT = "var(--ink-soft)";
export const MUTED = "var(--ink-muted)";
export const PINK = "var(--brand)";
export const ON = "var(--on-brand)";
export const SHADE = "var(--shade)";
/** Blanco (tinta) con transparencia: `wa(.22)`. */
export const wa = (a: number) => `color-mix(in srgb, var(--ink) ${(a * 100).toFixed(1)}%, transparent)`;
/** Un color con transparencia: `ca(PINK, .5)`. */
export const ca = (c: string, a: number) => `color-mix(in srgb, ${c} ${(Math.max(0, Math.min(1, a)) * 100).toFixed(1)}%, transparent)`;

/** Funciones de tiempo atadas a `t` (resortes, rampas…). */
export function easing(t: number) {
  const cl = (x: number) => Math.max(0, Math.min(1, x));
  const pr = (a: number, b: number) => cl((t - a) / (b - a));
  const eo = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
  const sp = (a: number) => {
    const x = t - a;
    return x <= 0 ? 0 : 1 - Math.exp(-9 * x) * Math.cos(11 * x);
  };
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
  return { cl, pr, eo, sp, lerp };
}

/** Azar con semilla (igual que el canvas: Park–Miller, calentado 6 veces). */
export function seeded(seed: number) {
  let s = Math.abs(Math.floor(seed)) % 2147483646 || 1;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < 6; i++) rnd();
  return rnd;
}

/** Adelanto con que se programan los sonidos: lo que se agenda en el pasado no suena. */
const LEAD = 0.06;

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Reproduce una animación de `dur` segundos una vez al montar (o cuando cambia
 * `key`). Con sonido, el reloj es el del audio. Devuelve `t`.
 */
export function useTimeline(dur: number, schedule: ((ctx: BaseAudioContext, t0: number) => void) | null, key: string, from = 0) {
  const [t, setT] = useState(() => (reduced() ? dur : from));
  const raf = useRef(0);
  useEffect(() => {
    if (reduced()) {
      setT(dur);
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    let ctx: AudioContext | null = null;
    if (schedule && AC) {
      try {
        ctx = new AC();
        schedule(ctx, ctx.currentTime + LEAD - from);
      } catch {
        ctx = null;
      }
    }
    // Si el navegador no deja sonar sin un toque, el audio queda en pausa y sigue el reloj de la página.
    const clock = animClock(() => performance.now() / 1000, ctx, LEAD, from);
    const loop = () => {
      const now = clock(ctx);
      if (now >= dur) {
        setT(dur);
        return;
      }
      setT(Math.max(0, now));
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf.current);
      const c = ctx;
      if (c) setTimeout(() => void c.close(), 2500);
    };
  }, [key]);
  return t;
}

/** Los sonidos del canvas (bombo, aplauso, platillo, tic, barrido, subida, acorde, golpe, campana, colchón). */
export function soundKit(ctx: BaseAudioContext, T0: number, from = 0) {
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -16;
  out.ratio.value = 4;
  out.attack.value = 0.003;
  out.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = 0.7;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -4;
  lim.knee.value = 0;
  lim.ratio.value = 20;
  lim.attack.value = 0.001;
  lim.release.value = 0.08;
  out.connect(master);
  master.connect(lim);
  lim.connect(ctx.destination);
  const rev = ctx.createConvolver();
  const ir = ctx.createBuffer(2, ctx.sampleRate * 1.8, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  }
  rev.buffer = ir;
  const send = ctx.createGain();
  send.gain.value = 0.28;
  send.connect(rev);
  rev.connect(out);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  {
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const ok = (t: number) => t >= from - 0.01;
  const at = (t: number) => T0 + t;
  const env = (g: GainNode, t: number, peak: number, dec: number) => {
    g.gain.setValueAtTime(0.0001, at(t));
    g.gain.exponentialRampToValueAtTime(peak, at(t) + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at(t) + dec);
  };
  const src = (t: number, dur: number) => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.start(at(t));
    s.stop(at(t) + dur);
    return s;
  };
  const osc = (type: OscillatorType = "sine") => {
    const o = ctx.createOscillator();
    o.type = type;
    return o;
  };
  const filt = (type: BiquadFilterType, hz: number, q?: number) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    if (q != null) f.Q.value = q;
    return f;
  };
  return {
    kick(t: number, v = 1) {
      if (!ok(t)) return;
      const o = osc(),
        g = ctx.createGain();
      o.frequency.setValueAtTime(160, at(t));
      o.frequency.exponentialRampToValueAtTime(42, at(t) + 0.13);
      env(g, t, v, 0.45);
      o.connect(g);
      g.connect(out);
      o.start(at(t));
      o.stop(at(t) + 0.5);
    },
    clap(t: number, v = 1) {
      if (!ok(t)) return;
      const f = filt("bandpass", 1700, 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at(t));
      [0, 0.011, 0.022].forEach((d) => {
        g.gain.setValueAtTime(v, at(t + d));
        g.gain.exponentialRampToValueAtTime(v * 0.25, at(t + d) + 0.009);
      });
      g.gain.exponentialRampToValueAtTime(0.0001, at(t) + 0.22);
      src(t, 0.3).connect(f);
      f.connect(g);
      g.connect(out);
      g.connect(send);
    },
    hat(t: number, v = 0.25) {
      if (!ok(t)) return;
      const f = filt("highpass", 7500);
      const g = ctx.createGain();
      env(g, t, v, 0.05);
      src(t, 0.08).connect(f);
      f.connect(g);
      g.connect(out);
    },
    tick(t: number, hz: number, v = 0.4) {
      if (!ok(t)) return;
      const o = osc("square"),
        g = ctx.createGain(),
        f = filt("highpass", 1100);
      o.frequency.value = hz;
      env(g, t, v, 0.06);
      o.connect(f);
      f.connect(g);
      g.connect(out);
      o.start(at(t));
      o.stop(at(t) + 0.08);
    },
    whoosh(t: number, dur = 0.35, v = 0.35) {
      if (!ok(t)) return;
      const f = filt("bandpass", 400, 2);
      f.frequency.setValueAtTime(400, at(t));
      f.frequency.exponentialRampToValueAtTime(3200, at(t) + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at(t));
      g.gain.exponentialRampToValueAtTime(v, at(t) + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, at(t) + dur);
      src(t, dur + 0.05).connect(f);
      f.connect(g);
      g.connect(out);
    },
    riser(a: number, b: number, v = 0.45) {
      if (!ok(a)) return;
      const f = filt("bandpass", 300, 4);
      f.frequency.setValueAtTime(300, at(a));
      f.frequency.exponentialRampToValueAtTime(7000, at(b));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, at(a));
      g.gain.linearRampToValueAtTime(v, at(b));
      g.gain.linearRampToValueAtTime(0.0001, at(b) + 0.03);
      src(a, b - a + 0.05).connect(f);
      f.connect(g);
      g.connect(out);
      const o = osc("sawtooth"),
        og = ctx.createGain(),
        lp = filt("lowpass", 1800);
      o.frequency.setValueAtTime(110, at(a));
      o.frequency.exponentialRampToValueAtTime(440, at(b));
      og.gain.setValueAtTime(0.01, at(a));
      og.gain.linearRampToValueAtTime(0.12, at(b));
      og.gain.linearRampToValueAtTime(0.0001, at(b) + 0.03);
      o.connect(lp);
      lp.connect(og);
      og.connect(out);
      o.start(at(a));
      o.stop(at(b) + 0.05);
    },
    stab(t: number, root: number, v = 0.32, dec = 0.7) {
      if (!ok(t)) return;
      const lp = filt("lowpass", 4200);
      lp.frequency.setValueAtTime(4200, at(t));
      lp.frequency.exponentialRampToValueAtTime(380, at(t) + dec);
      const g = ctx.createGain();
      env(g, t, v, dec);
      lp.connect(g);
      g.connect(out);
      g.connect(send);
      [1, 1.26, 1.5, 2].forEach((m, k) => {
        const o = osc("sawtooth");
        o.frequency.value = root * m;
        o.detune.value = (k - 1.5) * 6;
        o.connect(lp);
        o.start(at(t));
        o.stop(at(t) + dec + 0.05);
      });
    },
    boom(t: number, v = 1) {
      if (!ok(t)) return;
      const o = osc(),
        g = ctx.createGain();
      o.frequency.setValueAtTime(70, at(t));
      o.frequency.exponentialRampToValueAtTime(28, at(t) + 1.2);
      env(g, t, v, 1.5);
      o.connect(g);
      g.connect(out);
      o.start(at(t));
      o.stop(at(t) + 1.6);
      const f = filt("highpass", 4500);
      const cg = ctx.createGain();
      env(cg, t, 0.35, 1.9);
      src(t, 2).connect(f);
      f.connect(cg);
      cg.connect(out);
      cg.connect(send);
    },
    bell(t: number) {
      if (!ok(t)) return;
      (
        [
          [1318.5, 0.22],
          [1975.5, 0.12],
          [2637, 0.08],
        ] as const
      ).forEach(([hz, v]) => {
        const o = osc(),
          g = ctx.createGain();
        o.frequency.value = hz;
        env(g, t, v, 1.6);
        o.connect(g);
        g.connect(out);
        g.connect(send);
        o.start(at(t));
        o.stop(at(t) + 1.7);
      });
    },
    pad(t: number, dur: number, root: number) {
      if (!ok(t)) return;
      const lp = filt("lowpass", 1100);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at(t));
      g.gain.linearRampToValueAtTime(0.14, at(t) + 0.15);
      g.gain.linearRampToValueAtTime(0.0001, at(t) + dur);
      lp.connect(g);
      g.connect(out);
      g.connect(send);
      [1, 1.26, 1.5, 1.89].forEach((m) =>
        [-7, 7].forEach((d) => {
          const o = osc("sawtooth");
          o.frequency.value = root * m;
          o.detune.value = d;
          o.connect(lp);
          o.start(at(t));
          o.stop(at(t) + dur + 0.05);
        }),
      );
    },
  };
}
export type SoundKit = ReturnType<typeof soundKit>;
