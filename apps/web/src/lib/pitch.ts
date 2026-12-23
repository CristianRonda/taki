// Detector de tono en el celular (YIN, igual que taki-media/melody.rs) y
// captura del micrófono. Manda al servidor una nota cada 100 ms.
import type { PitchFrame } from "@taki/protocol";
import { useEffect, useRef, useState } from "react";
import { gate, tooFar, toDb, type Calib } from "./calib";
import { log } from "./logger";

const MIN_HZ = 90;
const MAX_HZ = 900;
const THRESHOLD = 0.15;
const FALLBACK = 0.4;

export function yin(w: Float32Array, rate: number): number | null {
  const minLag = Math.floor(rate / MAX_HZ);
  const maxLag = Math.min(Math.floor(rate / MIN_HZ), Math.floor(w.length / 2));
  const n = w.length - maxLag;
  const d = new Float32Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      const x = w[j] - w[j + lag];
      sum += x * x;
    }
    d[lag] = sum;
  }
  const cmnd = new Float32Array(maxLag + 1).fill(1);
  let acc = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    acc += d[lag];
    cmnd[lag] = acc > 0 ? (d[lag] * lag) / acc : 1;
  }
  const refine = (lag: number) => {
    const [a, b, c] = [cmnd[lag - 1], cmnd[lag], cmnd[lag + 1]];
    const den = a + c - 2 * b;
    const shift = Math.abs(den) > 1e-9 ? (0.5 * (a - c)) / den : 0;
    return rate / (lag + shift);
  };
  // Primer valle bajo el umbral; si no hay, el mínimo global si es bastante claro
  // (el micrófono también oye la música de la TV, así que la voz nunca sale limpia).
  let best = -1;
  for (let lag = Math.max(minLag, 2); lag < maxLag; lag++) {
    if (cmnd[lag] < THRESHOLD) {
      while (lag + 1 < maxLag && cmnd[lag + 1] < cmnd[lag]) lag++;
      return refine(lag);
    }
    if (best < 0 || cmnd[lag] < cmnd[best]) best = lag;
  }
  return best > 0 && cmnd[best] < FALLBACK ? refine(best) : null;
}

export const hzToCents = (hz: number) => Math.round(6900 + 1200 * Math.log2(hz / 440));

export function rms(w: Float32Array) {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += w[i] * w[i];
  return Math.sqrt(s / w.length);
}

/**
 * En Android, la cancelación de eco pone a Chrome en «modo llamada»: baja la voz y
 * entrega ceros puros en los silencios (en los logs: silencio a −120 dB y la voz
 * 8 dB más baja que en un iPad). El celular no suena mientras cantas, así que ahí
 * no hace falta. En iPhone sí ayuda y se queda como estaba.
 */
export const isAndroid = () => /Android/i.test(navigator.userAgent);
export const micConstraints = (): MediaTrackConstraints => ({
  echoCancellation: !isAndroid(),
  noiseSuppression: false,
  autoGainControl: false,
});
/** Desde qué volumen se busca la nota (sin calibración). Android llega más bajito. */
const voiceGate = () => (isAndroid() ? 0.004 : 0.01);

export type MicState = "off" | "asking" | "on" | "denied" | "insecure";

/**
 * Escucha el micrófono mientras `active` y llama a `onFrames` cada ~200 ms con
 * las notas oídas. `songMs()` dice en qué momento de la canción estamos.
 */
export function useMic(active: boolean, songMs: () => number | null, onFrames: (f: PitchFrame[]) => void, calib: Calib | null = null) {
  const [state, setState] = useState<MicState>("off");
  const [level, setLevel] = useState(0);
  // Con calibración (Modo Equipos): ¿llega bajito porque el celular está lejos de la boca?
  const [far, setFar] = useState(false);
  const cb = useRef({ songMs, onFrames, calib });
  cb.current = { songMs, onFrames, calib };

  useEffect(() => {
    if (!active) return setState("off");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setState("insecure");
    let stop = false;
    let ctx: AudioContext | null = null;
    let stream: MediaStream | null = null;
    let timer = 0;
    setState("asking");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: micConstraints(),
        });
        if (stop) return;
        ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        // Paso alto: saca el bajo y el bombo de la TV que también oye el celular.
        // La voz se sigue detectando por sus armónicos aunque pierda la fundamental.
        const hp1 = new BiquadFilterNode(ctx, { type: "highpass", frequency: 150 });
        const hp2 = new BiquadFilterNode(ctx, { type: "highpass", frequency: 150 });
        const an = ctx.createAnalyser();
        an.fftSize = 2048;
        src.connect(hp1).connect(hp2).connect(an);
        const buf = new Float32Array(an.fftSize);
        let pending: PitchFrame[] = [];
        let lastSend = performance.now();
        const farHist: boolean[] = [];
        setState("on");
        const settings = stream.getAudioTracks()[0]?.getSettings();
        log("info", "Micrófono encendido", { rate: ctx.sampleRate, android: isAndroid(), echoCancellation: settings?.echoCancellation });
        const gateRms = voiceGate();
        timer = window.setInterval(() => {
          an.getFloatTimeDomainData(buf);
          const r = rms(buf);
          setLevel(Math.min(1, r * 8));
          const t = cb.current.songMs();
          if (t == null) return;
          const c = cb.current.calib;
          if (c) {
            // Solo cuenta lo que suena como tu voz; lo de al lado o la TV queda en silencio.
            const db = toDb(r);
            const g = gate(db, c);
            const hz = g.mine ? yin(buf, ctx!.sampleRate) : null;
            pending.push({ tMs: Math.round(t), cents: hz ? hzToCents(hz) : null, level: g.level });
            farHist.push(tooFar(db, c));
            if (farHist.length > 30) farHist.shift();
            setFar(farHist.length >= 20 && farHist.filter(Boolean).length > farHist.length * 0.6);
          } else {
            const hz = r > gateRms ? yin(buf, ctx!.sampleRate) : null;
            pending.push({ tMs: Math.round(t), cents: hz ? hzToCents(hz) : null });
          }
          if (performance.now() - lastSend > 200) {
            cb.current.onFrames(pending);
            pending = [];
            lastSend = performance.now();
          }
        }, 100);
      } catch (e) {
        log("warn", "No se pudo abrir el micrófono", { error: String(e) });
        setState("denied");
      }
    })();
    return () => {
      stop = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
    };
  }, [active]);

  return { state, level, far };
}
