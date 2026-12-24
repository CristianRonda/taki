// La forma de onda en el editor de letra: arriba un acercamiento que sigue a
// la canción, con una marca por línea (se arrastran para moverlas); abajo la
// canción entera para saltar. Por defecto se dibuja la voz separada: se ve
// clarito dónde arranca a cantar alguien.
import { HelpTip } from "./HelpTip";
import { useEffect, useMemo, useRef, useState } from "react";
import { log } from "../lib/logger";
import { clampStart, computePeaks, followStart, hitMarker, nextStep, peakBetween, zoomAround } from "./wavePeaks";

export type Mark = { key: number; tMs: number; text: string };

type Props = {
  url: string;
  nowMs: number;
  durationMs: number;
  marks: Mark[];
  selected: number | null;
  current: number | null;
  follow: boolean;
  /** Alto de la onda grande (en el celular, con la vista horizontal, es más alta). */
  height?: number;
  onSeek: (ms: number) => void;
  onSelect: (key: number) => void;
  onMove: (key: number, ms: number) => void;
};

const ZOOMS = [5_000, 10_000, 20_000, 40_000];
/** Hasta dónde se puede acercar con el gesto (los botones van por ZOOMS). */
const MIN_WINDOW = 1_500;
const DEFAULT_MAIN_H = 150;
const OVERVIEW_H = 34;

/** Picos ya calculados por archivo (abrir el editor otra vez es instantáneo). */
const cache = new Map<string, Float32Array>();

export async function loadPeaks(url: string): Promise<Float32Array> {
  const hit = cache.get(url);
  if (hit) return hit;
  const t = performance.now();
  const buf = await (await fetch(url)).arrayBuffer();
  const ctx = new AudioContext();
  try {
    const audio = await ctx.decodeAudioData(buf);
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    const peaks = computePeaks(channels, audio.sampleRate);
    cache.set(url, peaks);
    log("info", "Editor de letra: forma de onda lista", { url, ms: Math.round(performance.now() - t) });
    return peaks;
  } finally {
    void ctx.close();
  }
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";

export function Waveform({ url, nowMs, durationMs, marks, selected, current, follow, height, onSeek, onSelect, onMove }: Props) {
  const MAIN_H = height ?? DEFAULT_MAIN_H;
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [err, setErr] = useState(false);
  const [windowMs, setWindowMs] = useState(ZOOMS[1]);
  const [start, setStart] = useState(0);
  const [width, setWidth] = useState(800);
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ key: number | null; moved: boolean; x0: number; start0: number } | null>(null);
  // Dedos sobre la onda (x de cada uno) y el pellizco en curso.
  const fingers = useRef(new Map<number, number>());
  const pinch = useRef<{ d: number; size: number; anchor: number } | null>(null);

  const maxWindow = Math.max(ZOOMS[ZOOMS.length - 1], durationMs || 0);
  const msPerPx = windowMs / width;

  useEffect(() => {
    setPeaks(null);
    setErr(false);
    loadPeaks(url)
      .then(setPeaks)
      .catch((e) => {
        log("warn", "Editor de letra: no se pudo dibujar la onda", { url, error: String(e) });
        setErr(true);
      });
  }, [url]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // La ventana sigue a la canción (salvo mientras se arrastra).
  useEffect(() => {
    if (follow && !drag.current) setStart((s) => followStart(s, nowMs, windowMs, durationMs));
  }, [nowMs, follow, windowMs, durationMs]);

  // La línea elegida, a la vista.
  useEffect(() => {
    const m = marks.find((x) => x.key === selected);
    if (m && (m.tMs < start || m.tMs > start + windowMs)) setStart(clampStart(m.tMs - windowMs * 0.25, windowMs, durationMs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  // Dibujo. Los colores se leen una vez: getComputedStyle en cada cuadro
  // recalculaba los estilos de toda la página (y la hacía parpadear).
  const colors = useMemo(
    () => ({
      wave: css("--brand"),
      waveSoft: css("--ink-faint"),
      line: css("--line"),
      ink: css("--ink"),
      soft: css("--ink-soft"),
      sel: css("--gold"),
      now: css("--lime"),
      bad: css("--danger"),
      // El lienzo no entiende var(): la fuente ya resuelta.
      font: getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim() || "sans-serif",
    }),
    [],
  );
  useEffect(() => {
    const dpr = devicePixelRatio || 1;
    /** Tamaño del lienzo solo si cambió (cambiarlo lo borra y lo vuelve a crear). */
    const fitCanvas = (c: HTMLCanvasElement, h: number) => {
      if (c.width !== width * dpr || c.height !== h * dpr) {
        c.width = width * dpr;
        c.height = h * dpr;
      }
      const g = c.getContext("2d")!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      return g;
    };
    const c = main.current;
    if (c) {
      const g = fitCanvas(c, MAIN_H);
      g.clearRect(0, 0, width, MAIN_H);
      const mid = MAIN_H / 2 + 8;
      const half = MAIN_H / 2 - 14;
      // Segundos.
      g.fillStyle = colors.soft;
      g.font = `11px ${colors.font}`;
      for (let s = Math.ceil(start / 1000); s * 1000 <= start + windowMs; s++) {
        const x = (s * 1000 - start) / msPerPx;
        const big = s % 5 === 0;
        g.fillStyle = colors.line;
        g.fillRect(x, MAIN_H - (big ? 10 : 5), 1, big ? 10 : 5);
        if (big || windowMs <= 10_000) {
          g.fillStyle = colors.soft;
          g.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, x + 3, MAIN_H - 2);
        }
      }
      // Onda (lo ya sonado, más fuerte).
      if (peaks) {
        for (let x = 0; x < width; x++) {
          const t0 = start + x * msPerPx;
          const p = peakBetween(peaks, t0, t0 + msPerPx);
          const h = Math.max(1, p * half);
          g.fillStyle = t0 <= nowMs ? colors.wave : colors.waveSoft;
          g.fillRect(x, mid - h, 1, h * 2);
        }
      }
      // Marcas de las líneas.
      const sorted = [...marks].sort((a, b) => a.tMs - b.tMs);
      for (const m of sorted) {
        const x = (m.tMs - start) / msPerPx;
        if (x < -200 || x > width) continue;
        const i = marks.findIndex((k) => k.key === m.key);
        const bad = i > 0 && m.tMs < marks[i - 1].tMs;
        const isSel = m.key === selected;
        const color = bad ? colors.bad : isSel ? colors.sel : m.key === current ? colors.now : colors.ink;
        g.fillStyle = color;
        g.globalAlpha = isSel ? 1 : 0.75;
        g.fillRect(Math.round(x), 0, isSel ? 2 : 1, MAIN_H - 12);
        g.beginPath();
        g.moveTo(x - 5, 0);
        g.lineTo(x + 5, 0);
        g.lineTo(x, 7);
        g.fill();
        g.globalAlpha = 1;
        g.font = `${isSel ? "700 " : ""}12px ${colors.font}`;
        const label = m.text.trim() || "♪";
        const next = sorted.find((k) => k.tMs > m.tMs);
        const room = next ? (next.tMs - m.tMs) / msPerPx - 8 : width - x;
        g.fillText(fit(g, label, Math.max(18, room)), x + 4, 18);
      }
      // Lo que suena ahora.
      const nx = (nowMs - start) / msPerPx;
      if (nx >= 0 && nx <= width) {
        g.fillStyle = colors.now;
        g.fillRect(Math.round(nx), 0, 2, MAIN_H);
      }
    }
    const o = over.current;
    if (o) {
      const g = fitCanvas(o, OVERVIEW_H);
      g.clearRect(0, 0, width, OVERVIEW_H);
      const per = durationMs / width;
      if (peaks) {
        g.fillStyle = colors.waveSoft;
        for (let x = 0; x < width; x++) {
          const h = Math.max(1, peakBetween(peaks, x * per, (x + 1) * per) * (OVERVIEW_H / 2 - 2));
          g.fillRect(x, OVERVIEW_H / 2 - h, 1, h * 2);
        }
      }
      g.fillStyle = colors.ink;
      for (const m of marks) g.fillRect(Math.round(m.tMs / per), OVERVIEW_H - 4, 1, 4);
      g.strokeStyle = colors.wave;
      g.lineWidth = 1.5;
      g.strokeRect(start / per, 1, windowMs / per, OVERVIEW_H - 2);
      g.fillStyle = colors.now;
      g.fillRect(Math.round(nowMs / per), 0, 2, OVERVIEW_H);
    }
  }, [peaks, nowMs, marks, selected, current, start, windowMs, msPerPx, width, durationMs, colors, MAIN_H]);

  const xOf = (e: React.PointerEvent) => e.clientX - e.currentTarget.getBoundingClientRect().left;
  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    return { d: Math.max(20, Math.abs(a - b)), mid: (a + b) / 2 };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const x = xOf(e);
    if (e.pointerType === "touch") fingers.current.set(e.pointerId, x);
    // Dos dedos: pellizcar para acercar o alejar (el instante entre los dedos se queda ahí).
    if (fingers.current.size === 2) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = null;
      const { d, mid } = spread();
      pinch.current = { d, size: windowMs, anchor: start + mid * msPerPx };
      return;
    }
    const key = hitMarker(marks, x, start, msPerPx);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { key, moved: false, x0: x, start0: start };
    if (key != null) onSelect(key);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    const x = xOf(e);
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, x);
    const p = pinch.current;
    if (p && fingers.current.size === 2) {
      const { d: now, mid } = spread();
      const size = Math.max(MIN_WINDOW, Math.min(maxWindow, (p.size * p.d) / now));
      setWindowMs(size);
      setStart(clampStart(p.anchor - mid * (size / width), size, durationMs));
      return;
    }
    // Cursor: una mano sobre las marcas.
    e.currentTarget.style.cursor = d?.key != null || hitMarker(marks, x, start, msPerPx) != null ? "ew-resize" : "pointer";
    if (!d || Math.abs(x - d.x0) < 3) return;
    d.moved = true;
    if (d.key != null) onMove(d.key, Math.max(0, Math.round(start + x * msPerPx)));
    else setStart(clampStart(d.start0 - (x - d.x0) * msPerPx, windowMs, durationMs));
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    fingers.current.delete(e.pointerId);
    if (pinch.current) {
      // Hasta soltar los dos dedos no se toca ni se arrastra nada.
      if (fingers.current.size === 0) pinch.current = null;
      drag.current = null;
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && d.key == null) onSeek(Math.round(start + xOf(e) * msPerPx));
  };
  const overview = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.buttons === 0 && e.type !== "pointerdown") return;
    const ms = Math.max(0, Math.min(durationMs, xOf(e) * (durationMs / width)));
    setStart(clampStart(ms - windowMs / 2, windowMs, durationMs));
    if (e.type === "pointerdown") onSeek(ms);
  };
  // Deslizar de lado (trackpad) recorre la onda. Se escucha a mano y sin
  // «passive» para poder frenarlo: si no, en la Mac el mismo gesto, al llegar
  // al borde, hace «atrás / adelante» en el navegador.
  const view = useRef({ msPerPx, windowMs, durationMs, start, maxWindow });
  view.current = { msPerPx, windowMs, durationMs, start, maxWindow };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Pellizcar en el trackpad (llega como Ctrl + rueda) o Ctrl/⌘ + rueda: acercar donde está el mouse.
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const v = view.current;
        const x = e.clientX - el.getBoundingClientRect().left;
        const z = zoomAround(v.start, v.windowMs, Math.exp(e.deltaY * 0.01), v.start + x * v.msPerPx, MIN_WINDOW, v.maxWindow);
        setWindowMs(z.size);
        setStart(clampStart(z.start, z.size, v.durationMs));
        return;
      }
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const d = sideways ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!d) return;
      e.preventDefault();
      const v = view.current;
      setStart((s) => clampStart(s + d * v.msPerPx, v.windowMs, v.durationMs));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="waveform" ref={box} data-testid="waveform">
      <canvas
        ref={main}
        style={{ width: "100%", height: MAIN_H }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="img"
        aria-label="Forma de onda: toca para ir a ese momento, arrastra una marca para mover su línea"
      />
      <canvas
        ref={over}
        className="overview"
        style={{ width: "100%", height: OVERVIEW_H }}
        onPointerDown={overview}
        onPointerMove={overview}
        role="img"
        aria-label="La canción entera: toca para saltar"
      />
      <div className="row" style={{ gap: 8 }}>
        {err || !peaks ? (
          <span className="faint" style={{ fontSize: 12 }}>
            {err ? "No se pudo dibujar el sonido" : "Dibujando el sonido…"}
          </span>
        ) : (
          <HelpTip text="Arrastra una marca para mover su línea · arrastra el fondo para recorrer · pellizca con dos dedos (o Ctrl + rueda) para acercar" />
        )}
        <span className="grow" />
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setWindowMs((w) => nextStep(ZOOMS, w, 1))}
          disabled={windowMs >= ZOOMS[ZOOMS.length - 1]}
          aria-label="Alejar"
        >
          −
        </button>
        <span className="muted" style={{ fontSize: 12, minWidth: 44, textAlign: "center" }}>
          {(windowMs / 1000).toLocaleString("es", { maximumFractionDigits: windowMs < 10_000 ? 1 : 0 })} s
        </span>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setWindowMs((w) => nextStep(ZOOMS, w, -1))}
          disabled={windowMs <= ZOOMS[0]}
          aria-label="Acercar"
        >
          +
        </button>
      </div>
    </div>
  );
}

/** Recorta un texto para que quepa en `max` pixeles. */
function fit(g: CanvasRenderingContext2D, text: string, max: number): string {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}
