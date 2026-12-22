// Control segmentado al estilo iOS: un riel de vidrio y una pieza clara que se
// desliza hasta la opción elegida. Son pestañas (role="tablist"): flechas para
// moverse entre ellas.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./segmented.css";

export type Segment<T extends string> = { id: T; label: ReactNode; badge?: number | null };

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className = "",
}: {
  className?: string;
  value: T;
  options: readonly Segment<T>[];
  onChange: (id: T) => void;
  label: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const el = track.current?.querySelector<HTMLElement>(`[data-seg="${value}"]`);
      if (el) setThumb({ x: el.offsetLeft, w: el.offsetWidth });
    };
    place();
    const ro = new ResizeObserver(place);
    if (track.current) ro.observe(track.current);
    return () => ro.disconnect();
  }, [value, options]);

  const onKey = (e: KeyboardEvent) => {
    const i = options.findIndex((o) => o.id === value);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
    if (next == null) return;
    e.preventDefault();
    const o = options[(next + options.length) % options.length]!;
    onChange(o.id);
    track.current?.querySelector<HTMLElement>(`[data-seg="${o.id}"]`)?.focus();
  };

  return (
    <div className={`segmented ${className}`} role="tablist" aria-label={label} ref={track} onKeyDown={onKey}>
      {thumb && <span className="segmented-thumb" style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} aria-hidden="true" />}
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          data-seg={o.id}
          aria-selected={o.id === value}
          tabIndex={o.id === value ? 0 : -1}
          className={o.id === value ? "on" : ""}
          onClick={() => onChange(o.id)}
        >
          {o.label}
          {o.badge != null && <span className={`segmented-badge${o.badge ? "" : " zero"}`}>{o.badge}</span>}
        </button>
      ))}
    </div>
  );
}
