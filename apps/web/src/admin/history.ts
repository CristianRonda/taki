// Deshacer y rehacer para el editor de letra.
//
// - `commit`: un cambio que se puede deshacer. Con `tag`, los cambios seguidos
//   con la misma etiqueta (escribir en una línea, mover una marca en la onda)
//   cuentan como uno solo si llegan con menos de 1,5 s entre sí.
// - `live` + `endLive`: arrastrar. Mientras dura se cambia sin guardar pasos; al
//   soltar queda un solo paso (desde cómo estaba al empezar).
import { useCallback, useRef, useState } from "react";

const MERGE_MS = 1_500;
const MAX_STEPS = 200;

type State<T> = { past: T[]; present: T; future: T[]; tag: string | null; at: number };

export function useHistory<T>(initial: T) {
  const [h, setH] = useState<State<T>>({ past: [], present: initial, future: [], tag: null, at: 0 });
  /** Cómo estaba al empezar a arrastrar. */
  const dragFrom = useRef<T | null>(null);

  const commit = useCallback((next: T, tag: string | null = null) => {
    setH((s) => {
      if (next === s.present) return s;
      const now = Date.now();
      if (tag && tag === s.tag && now - s.at < MERGE_MS) return { ...s, present: next, at: now };
      return { past: [...s.past, s.present].slice(-MAX_STEPS), present: next, future: [], tag, at: now };
    });
  }, []);

  const live = useCallback((next: T) => {
    setH((s) => {
      if (dragFrom.current == null) dragFrom.current = s.present;
      return { ...s, present: next };
    });
  }, []);

  const endLive = useCallback(() => {
    const from = dragFrom.current;
    dragFrom.current = null;
    if (from == null) return;
    setH((s) =>
      from === s.present ? s : { past: [...s.past, from].slice(-MAX_STEPS), present: s.present, future: [], tag: null, at: Date.now() },
    );
  }, []);

  const undo = useCallback(() => {
    setH((s) => {
      if (!s.past.length) return s;
      return { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], tag: null, at: 0 };
    });
  }, []);

  const redo = useCallback(() => {
    setH((s) => {
      if (!s.future.length) return s;
      return { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), tag: null, at: 0 };
    });
  }, []);

  /** Empezar de cero (al cargar). */
  const reset = useCallback((value: T) => setH({ past: [], present: value, future: [], tag: null, at: 0 }), []);

  return { value: h.present, commit, live, endLive, undo, redo, reset, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}
