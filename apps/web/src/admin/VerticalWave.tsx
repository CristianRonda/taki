// La onda de la canción en vertical, a la izquierda de la letra: a la misma
// escala que las líneas, así se ve dónde empieza a cantar alguien justo al
// lado de la línea. Solo se dibuja lo que está a la vista (un lienzo `sticky`
// dentro del scroll), para no tener un lienzo de miles de pixeles de alto.
import { useEffect, useMemo, useRef, useState } from "react";
import { log } from "../lib/logger";
import { loadPeaks } from "./Waveform";
import { peakBetween } from "./wavePeaks";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";

export function VerticalWave({
  url,
  scroller,
  pxPerMs,
  pad,
  left,
  width,
  nowMs,
}: {
  url: string;
  scroller: React.RefObject<HTMLDivElement | null>;
  pxPerMs: number;
  /** Margen de arriba de la línea de tiempo (el 0:00 está ahí). */
  pad: number;
  left: number;
  width: number;
  nowMs: number;
}) {
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [view, setView] = useState({ top: 0, height: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useMemo(() => ({ played: css("--brand"), wave: css("--ink-faint") }), []);

  useEffect(() => {
    setPeaks(null);
    loadPeaks(url)
      .then(setPeaks)
      .catch((e) => log("warn", "Editor de letra: no se pudo dibujar la onda vertical", { url, error: String(e) }));
  }, [url]);

  // Qué parte se ve: al desplazar y al cambiar el tamaño.
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    let raf = 0;
    const read = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setView({ top: s.scrollTop, height: s.clientHeight }));
    };
    read();
    s.addEventListener("scroll", read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(s);
    return () => {
      cancelAnimationFrame(raf);
      s.removeEventListener("scroll", read);
      ro.disconnect();
    };
  }, [scroller]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !view.height) return;
    const dpr = devicePixelRatio || 1;
    const w = Math.round(width * dpr);
    const h = Math.round(view.height * dpr);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, view.height);
    if (!peaks) return;
    const msPerPx = 1 / pxPerMs;
    const mid = width / 2;
    for (let y = 0; y < view.height; y++) {
      const t0 = (view.top + y - pad) * msPerPx;
      if (t0 < 0) continue;
      const p = peakBetween(peaks, t0, t0 + msPerPx);
      const half = Math.max(0.5, p * (mid - 2));
      g.fillStyle = t0 <= nowMs ? colors.played : colors.wave;
      g.fillRect(mid - half, y, half * 2, 1);
    }
  }, [peaks, view, pxPerMs, pad, width, nowMs, colors]);

  return <canvas ref={canvas} className="tl-wave" style={{ marginLeft: left, width, height: view.height }} aria-hidden="true" />;
}
