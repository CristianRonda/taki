// Ordenar la cola con el dedo: mantener apretada una canción (~0,35 s) y
// arrastrarla. Si el dedo se mueve antes, es un scroll normal.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

const HOLD_MS = 350;
const GAP = 8;

type Hold = {
  id: string;
  from: number;
  y: number;
  step: number;
  active: boolean;
  timer: number;
  el: HTMLElement;
  pointer: number;
};

/** A qué puesto cae lo arrastrado (`dy` px desde donde estaba). */
export function dropIndex(from: number, dy: number, step: number, min: number, max: number) {
  return Math.min(max, Math.max(min, from + Math.round(dy / Math.max(1, step))));
}

export function useHoldToDrag(onMove: (id: string, to: number) => void, min: number, max: number) {
  const [drag, setDrag] = useState<{ id: string; from: number; dy: number; step: number } | null>(null);
  const hold = useRef<Hold | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Mientras se arrastra, el dedo no hace scroll (iPhone necesita esto: touch-action no alcanza).
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => {
      if (hold.current?.active) e.preventDefault();
    };
    el.addEventListener("touchmove", block, { passive: false });
    return () => el.removeEventListener("touchmove", block);
  }, []);

  const end = (drop: boolean) => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    clearTimeout(h.timer);
    if (h.active && drop && drag) {
      const to = dropIndex(h.from, drag.dy, h.step, min, max);
      if (to !== h.from) onMove(h.id, to);
    }
    setDrag(null);
  };

  const handlers = (id: string, index: number, enabled: boolean) =>
    enabled
      ? {
          onPointerDown: (e: PointerEvent<HTMLElement>) => {
            const el = e.currentTarget;
            const h: Hold = {
              id,
              from: index,
              y: e.clientY,
              step: el.offsetHeight + GAP,
              active: false,
              timer: 0,
              el,
              pointer: e.pointerId,
            };
            h.timer = window.setTimeout(() => {
              if (hold.current !== h) return;
              h.active = true;
              navigator.vibrate?.(15);
              try {
                h.el.setPointerCapture(h.pointer);
              } catch {
                // Algunos navegadores no dejan capturar después; igual funciona.
              }
              setDrag({ id, from: index, dy: 0, step: h.step });
            }, HOLD_MS);
            hold.current = h;
          },
          onPointerMove: (e: PointerEvent<HTMLElement>) => {
            const h = hold.current;
            if (!h || h.id !== id) return;
            const dy = e.clientY - h.y;
            if (!h.active) {
              if (Math.abs(dy) > 8) end(false);
              return;
            }
            setDrag({ id, from: h.from, dy, step: h.step });
          },
          onPointerUp: () => end(true),
          onPointerCancel: () => end(false),
          onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
        }
      : {};

  /** Cómo se ve cada fila: la arrastrada sigue al dedo; las demás le hacen espacio. */
  const styleOf = (id: string, index: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (drag.id === id) return { transform: `translateY(${drag.dy}px) scale(1.02)`, zIndex: 2, transition: "none" };
    const to = dropIndex(drag.from, drag.dy, drag.step, min, max);
    if (drag.from < index && index <= to) return { transform: `translateY(${-drag.step}px)` };
    if (to <= index && index < drag.from) return { transform: `translateY(${drag.step}px)` };
    return undefined;
  };

  return { listRef, drag, handlers, styleOf };
}
