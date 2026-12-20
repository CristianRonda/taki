import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ReactionEvent } from "../lib/useTaki";
import { REACTIONS, ReactionIcon } from "../ui/reactions";

type Fx = { id: number; kind: ReactionEvent["kind"]; x: number; y: number };

/**
 * Efectos de reacciones en la vista clásica:
 * - Fuego, Aplausos y ¡Dale!: estrellitas, un anillo y una burbuja que sube.
 * - Buh: nube de tormenta con lluvia sobre quien canta, parpadeo y temblor.
 */
export function ReactionFx({ events, onBoo }: { events: ReactionEvent[]; onBoo: () => void }) {
  const [fx, setFx] = useState<Fx[]>([]);
  const seen = useRef(events.at(-1)?.id ?? 0);

  useEffect(() => {
    const fresh = events.filter((e) => e.id > seen.current);
    if (!fresh.length) return;
    seen.current = fresh.at(-1)!.id;
    for (const e of fresh) {
      // Posición de quien canta (o el centro de la pantalla).
      const el = document.querySelector<HTMLElement>(`[data-singer="${e.to[0]}"]`);
      const r = el?.getBoundingClientRect();
      const x = r ? r.left + r.width / 2 : innerWidth / 2;
      const y = r ? r.top + r.height / 2 : innerHeight / 3;
      setFx((f) => [...f.slice(-24), { id: e.id, kind: e.kind, x, y }]);
      setTimeout(() => setFx((f) => f.filter((x) => x.id !== e.id)), 2600);
      if (e.kind === "boo") {
        onBoo();
        for (const id of e.to) {
          const s = document.querySelector(`[data-singer="${id}"]`);
          s?.classList.remove("shiver");
          void (s as HTMLElement | null)?.offsetWidth;
          s?.classList.add("shiver");
        }
      }
    }
  }, [events, onBoo]);

  return (
    <div className="fx" aria-hidden>
      {fx.map((f) => (f.kind === "boo" ? <Cloud key={f.id} x={f.x} y={f.y} /> : <Sparkle key={f.id} f={f} />))}
    </div>
  );
}

function Sparkle({ f }: { f: Fx }) {
  const color = REACTIONS.find((r) => r.kind === f.kind)!.color;
  const stars = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 + f.id;
    const d = 70 + ((f.id * 37 + i * 53) % 60);
    return { dx: Math.cos(a) * d, dy: Math.sin(a) * d };
  });
  return (
    <>
      <i className="fx-ping" style={{ left: f.x, top: f.y, borderColor: color }} />
      {stars.map((s, i) => (
        <i
          key={i}
          className="fx-star"
          style={
            {
              left: f.x - 9,
              top: f.y - 9,
              "--dx": `${s.dx}px`,
              "--dy": `${s.dy}px`,
              background: i % 3 ? "var(--gold)" : color,
            } as CSSProperties
          }
        />
      ))}
      <span className="fx-bubble" style={{ left: `${12 + ((f.id * 29) % 76)}%`, color }} data-testid={`fx-${f.kind}`}>
        <ReactionIcon kind={f.kind} size={30} />
      </span>
    </>
  );
}

function Cloud({ x, y }: { x: number; y: number }) {
  return (
    <div
      className="fx-cloud"
      style={{ left: Math.min(innerWidth - 130, Math.max(130, x)), top: Math.max(48, y - 70) }}
      data-testid="fx-boo"
    >
      <span className="buh">¡Buh!</span>
      <svg viewBox="0 0 220 80" width="220" height="80">
        <path d="M40 75a28 28 0 01-4-56 38 38 0 0172-8 30 30 0 0154 8 26 26 0 0122 56z" fill="currentColor" />
        <path d="M100 40l-10 18h12l-8 16" stroke="var(--gold)" strokeWidth="4" fill="none" strokeLinejoin="round" />
      </svg>
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} className="drop" style={{ left: 30 + i * 20, animationDelay: `${(i * 0.13) % 0.5}s` }} />
      ))}
    </div>
  );
}
