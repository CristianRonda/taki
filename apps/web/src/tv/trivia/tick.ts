// El tic-tac de la trivia: suena cuando no hay música mientras se responde
// («Portada borrosa», o «Completa la letra» después de que se calla la canción).
// Sintetizado en vivo: un tic y un tac de madera suaves, un bajo cada cuatro
// tiempos y, en los últimos 5 s, más rápido y más agudo, para apurar.
import { log } from "../../lib/logger";

/** Un tiempo normal (s): 112 por minuto. */
const BEAT = 60 / 112;
/** En los últimos segundos va al doble. */
const HURRY_MS = 5_000;
const VOL = 0.32;

type Opts = {
  /** Lo que queda para responder (ms), o null si no se sabe. */
  left: () => number | null;
  /** Si el anfitrión pausó. */
  paused: () => boolean;
};

/** Arranca el tic-tac. Devuelve cómo pararlo (con un final suave). */
export function startTick({ left, paused }: Opts): () => void {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return () => {};
  let ctx: AudioContext;
  try {
    ctx = new AC();
  } catch (e) {
    log("warn", "trivia: la TV no pudo armar el tic-tac", { error: String(e) });
    return () => {};
  }
  const master = ctx.createGain();
  master.gain.value = 0.0001;
  master.gain.exponentialRampToValueAtTime(VOL, ctx.currentTime + 0.4);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 4;
  master.connect(comp);
  comp.connect(ctx.destination);

  // Un eco cortito para que no suene seco.
  const delay = ctx.createDelay();
  delay.delayTime.value = BEAT * 0.75;
  const fb = ctx.createGain();
  fb.gain.value = 0.18;
  const wet = ctx.createGain();
  wet.gain.value = 0.22;
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(wet);
  wet.connect(master);

  const noise = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
  {
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  }

  /** Golpe de madera: un tono corto que baja un pelín, con un clic encima. */
  const wood = (t: number, hz: number, v: number) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(hz * 1.04, t);
    o.frequency.exponentialRampToValueAtTime(hz, t + 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g);
    g.connect(master);
    g.connect(delay);
    o.start(t);
    o.stop(t + 0.1);
    const n = ctx.createBufferSource();
    n.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = hz * 2.5;
    f.Q.value = 3;
    const ng = ctx.createGain();
    ng.gain.value = v * 0.5;
    n.connect(f);
    f.connect(ng);
    ng.connect(master);
    n.start(t);
    n.stop(t + 0.03);
  };

  /** Bajo suave, cada cuatro tiempos. */
  const thump = (t: number, v: number) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + 0.4);
  };

  let next = ctx.currentTime + 0.08;
  let n = 0;
  const schedule = () => {
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    if (paused()) {
      next = ctx.currentTime + 0.08;
      return;
    }
    while (next < ctx.currentTime + 0.2) {
      const ms = left();
      const hurry = ms != null && ms <= HURRY_MS;
      const tick = n % 2 === 0;
      // Tic (Mi) y tac (Si); apurado, una cuarta más arriba.
      const hz = (tick ? 1318.5 : 987.8) * (hurry ? 1.335 : 1);
      if (ms == null || ms > 0) {
        wood(next, hz, hurry ? 0.5 : tick ? 0.38 : 0.3);
        if (!hurry && n % 4 === 0) thump(next, 0.55);
        if (hurry && n % 2 === 0) thump(next, 0.4);
      }
      next += hurry ? BEAT / 2 : BEAT;
      n++;
    }
  };
  schedule();
  const timer = window.setInterval(schedule, 50);

  return () => {
    window.clearInterval(timer);
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
    master.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    window.setTimeout(() => void ctx.close().catch(() => {}), 400);
  };
}
