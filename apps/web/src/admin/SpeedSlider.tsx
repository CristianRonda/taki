// La velocidad de la canción en el editor: un riel de vidrio con una bolita que
// se arrastra (o se toca una parada). Paradas: 0,5× · 1× (normal) · 1,5× · 2×.
import { useRef } from "react";

export const SPEEDS = [0.5, 1, 1.5, 2] as const;

const label = (v: number) => `${v.toLocaleString("es")}×`;
const spoken = (v: number) => (v === 1 ? "Normal" : v < 1 ? `${label(v)}, más lenta` : `${label(v)}, más rápida`);

export function SpeedSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const rail = useRef<HTMLDivElement>(null);
  const idx = Math.max(
    0,
    SPEEDS.findIndex((s) => s === value),
  );
  const last = SPEEDS.length - 1;

  /** La parada más cercana a donde está el puntero. */
  const at = (clientX: number) => {
    const r = rail.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return SPEEDS[Math.round(f * last)];
  };
  const pick = (v: number) => v !== value && onChange(v);

  return (
    <div className="speed" data-tip="Velocidad de la canción" aria-label="Velocidad">
      <div
        ref={rail}
        className="speed-rail"
        role="slider"
        tabIndex={0}
        aria-label="Velocidad de la canción"
        aria-valuemin={SPEEDS[0]}
        aria-valuemax={SPEEDS[last]}
        aria-valuenow={value}
        aria-valuetext={spoken(value)}
        data-testid="editor-speed"
        style={{ "--f": idx / last } as React.CSSProperties}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(at(e.clientX));
        }}
        onPointerMove={(e) => e.buttons === 1 && pick(at(e.clientX))}
        onKeyDown={(e) => {
          const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
          if (e.key === "Home") pick(SPEEDS[0]);
          else if (e.key === "End") pick(SPEEDS[last]);
          else if (d) pick(SPEEDS[Math.min(last, Math.max(0, idx + d))]);
          else return;
          // Que las flechas no muevan la canción (el editor las usa para recorrer).
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <span className="speed-fill" aria-hidden="true" />
        {SPEEDS.map((s, i) => (
          <span
            key={s}
            className={`speed-stop ${i <= idx ? "on" : ""}`}
            style={{ "--i": i / last } as React.CSSProperties}
            aria-hidden="true"
          />
        ))}
        <span className="speed-knob" aria-hidden="true" />
      </div>
      <div className="speed-labels" aria-hidden="true">
        {SPEEDS.map((s) => (
          <button key={s} type="button" tabIndex={-1} className={s === value ? "on" : ""} onClick={() => pick(s)}>
            {label(s)}
          </button>
        ))}
      </div>
    </div>
  );
}
