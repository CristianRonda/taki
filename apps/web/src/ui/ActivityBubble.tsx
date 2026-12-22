// La burbuja de actividad: qué está haciendo Taki en segundo plano (preparar
// canciones, cargar, quitar voces con IA, revisar letras, paquetes) en tiempo
// real. Cerrada es una pastilla con un anillo de avance; al tocarla se abre el
// detalle. Se arrastra a donde estorbe menos, se pega al borde más cercano y
// recuerda dónde quedó (aparte en el admin y en la TV). Sin nada que hacer, no
// aparece.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { countLine, detailLine, elapsed, progressOf, shortLine, titleOf, WAIT, type Task } from "../lib/activity";
import "./activity.css";

type Spot = { side: "left" | "right"; y: number };
const MARGIN = 14;
/** Moverse menos que esto es un toque, no un arrastre. */
const DRAG_PX = 6;

function loadSpot(key: string): Spot {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? "") as Spot;
    if ((s.side === "left" || s.side === "right") && s.y >= 0 && s.y <= 1) return s;
  } catch {
    // Sin lugar guardado: el de siempre.
  }
  return { side: "right", y: 0.9 };
}

export function ActivityBubble({ place }: { place: "admin" | "tv" }) {
  const key = `taki.activity.${place}`;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [open, setOpen] = useState(false);
  const [spot, setSpot] = useState<Spot>(() => loadSpot(key));
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [, setSize] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; dx: number; dy: number; moved: boolean } | null>(null);
  const [off, setOff] = useState(false);
  const dragged = useRef(false);
  const hide = useRef(0);

  // Cada segundo y medio mientras hay algo; si no, cada 4 s.
  useEffect(() => {
    if (off) return;
    let alive = true;
    const load = () =>
      fetch("/api/admin/activity")
        .then((r) => {
          // Desde otro equipo no se puede ver (solo en la compu de Taki).
          if (r.status === 403) setOff(true);
          return r.ok ? (r.json() as Promise<{ tasks: Task[] }>) : null;
        })
        .then((r) => {
          if (!alive || !r) return;
          if (r.tasks.length) {
            clearTimeout(hide.current);
            hide.current = 0;
            setTasks(r.tasks);
          } else if (!hide.current) {
            // Entre una canción y la siguiente puede no haber nada un instante:
            // se esconde solo si sigue sin haber nada.
            hide.current = window.setTimeout(() => {
              hide.current = 0;
              setTasks([]);
            }, 2500);
          }
        })
        .catch(() => {});
    void load();
    const id = setInterval(load, tasks.length ? 1500 : 4000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tasks.length > 0, off]);

  useEffect(() => {
    if (!tasks.length) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [tasks.length > 0]);

  // Se cierra al tocar afuera o con Escape; al cambiar el tamaño vuelve a entrar.
  useEffect(() => {
    const out = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const resize = () => setSize(window.innerHeight * 10_000 + window.innerWidth);
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    if (!tasks.length) setOpen(false);
  }, [tasks.length]);

  if (!tasks.length) return null;
  const main = tasks[0]!;
  const p = progressOf(main);

  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const box = root.current!.getBoundingClientRect();
    press.current = { x: e.clientX, y: e.clientY, dx: e.clientX - box.left, dy: e.clientY - box.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const pr = press.current;
    if (!pr) return;
    if (!pr.moved && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) < DRAG_PX) return;
    pr.moved = true;
    setOpen(false);
    setDrag({ x: e.clientX - pr.dx, y: e.clientY - pr.dy });
  };
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const pr = press.current;
    press.current = null;
    if (!pr?.moved) return;
    dragged.current = true;
    // Si el clic no llega (soltó fuera de la pastilla), el próximo toque igual abre.
    setTimeout(() => (dragged.current = false), 300);
    // Se pega al borde más cercano y recuerda la altura.
    const box = root.current!.getBoundingClientRect();
    const next: Spot = {
      side: e.clientX < window.innerWidth / 2 ? "left" : "right",
      y: Math.min(1, Math.max(0, box.top / Math.max(1, window.innerHeight - box.height))),
    };
    setDrag(null);
    setSpot(next);
    localStorage.setItem(key, JSON.stringify(next));
  };
  const click = () => {
    // Al soltar después de arrastrar el navegador también manda un clic: ese no abre.
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    setOpen((o) => !o);
  };

  // Dónde va: arrastrando, donde esté el dedo; si no, pegada a su borde.
  const pillH = 48;
  const top = Math.round(MARGIN + spot.y * Math.max(0, window.innerHeight - pillH - MARGIN * 2));
  const style = drag
    ? { left: drag.x, top: drag.y }
    : spot.side === "left"
      ? { left: MARGIN, top }
      : { right: `var(--activity-right, ${MARGIN}px)`, top };
  const below = spot.y < 0.5;

  return (
    <div
      ref={root}
      className={`activity ${drag ? "dragging" : ""} ${spot.side} ${below ? "below" : "above"}`}
      style={style}
      data-testid="activity"
    >
      <button
        type="button"
        className="activity-pill"
        aria-expanded={open}
        aria-label={`Actividad: ${shortLine(main)}${tasks.length > 1 ? ` y ${tasks.length - 1} más` : ""}. Arrastra para moverla.`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          press.current = null;
          setDrag(null);
        }}
        onClick={click}
      >
        <Ring value={p} paused={!!main.waiting} />
        <span className="activity-line">{shortLine(main)}</span>
        {tasks.length > 1 && <span className="activity-more">+{tasks.length - 1}</span>}
      </button>
      {open && (
        <section className="activity-panel" aria-label="Lo que Taki está haciendo" data-testid="activity-panel">
          {tasks.map((t, i) => {
            const v = progressOf(t);
            const detail = detailLine(t);
            const count = countLine(t);
            return (
              <article key={`${t.kind}-${t.what ?? ""}-${t.title ?? ""}-${t.sinceMs ?? i}`} className="activity-task">
                <header>
                  <b>{titleOf(t)}</b>
                  {t.sinceMs != null && !t.waiting && <span className="faint">{elapsed(t.sinceMs, now)}</span>}
                </header>
                {detail && <p className="ellipsis">{detail}</p>}
                {v != null && (
                  <div
                    className="activity-bar"
                    role="progressbar"
                    aria-valuenow={Math.round(v * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <span style={{ width: `${Math.round(v * 100)}%` }} />
                  </div>
                )}
                {(count || t.waiting) && (
                  <p className="muted">
                    {t.waiting ? WAIT[t.waiting] : null}
                    {t.waiting && count ? " · " : null}
                    {count}
                  </p>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

/** Anillo de avance; sin avance conocido, gira solo. */
function Ring({ value, paused }: { value: number | null; paused: boolean }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  return (
    <svg
      className={`activity-ring ${value == null && !paused ? "spin" : ""} ${paused ? "paused" : ""}`}
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      <circle className="track" cx="16" cy="16" r={r} />
      <circle className="fill" cx="16" cy="16" r={r} strokeDasharray={c} strokeDashoffset={value == null ? c * 0.7 : c * (1 - value)} />
    </svg>
  );
}
