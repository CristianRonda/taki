// Piezas que comparten las páginas de la trivia y la IA en el admin: pedidos al
// servidor, el estado vacío (ícono, título, texto y botón) y la ventana modal.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Manda algo al servidor y devuelve el JSON (o el error en español que dio el servidor). */
export async function send<T = Record<string, unknown>>(url: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
  return data as T;
}

export const ICON = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  spark: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
  music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  chat: "M4 5h16v11H8l-4 4z",
};

export function EmptyState(p: {
  color: string;
  icon: string;
  title: string;
  text: string;
  btn?: string;
  onBtn?: () => void;
  testId?: string;
}) {
  return (
    <div
      className="col"
      style={{
        padding: "40px 24px",
        borderRadius: 20,
        border: "1.5px dashed var(--line)",
        alignItems: "center",
        gap: 12,
        textAlign: "center",
      }}
      data-testid={p.testId}
    >
      <span
        style={{
          width: 72,
          height: 72,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: `color-mix(in srgb, ${p.color} 13%, transparent)`,
        }}
      >
        <svg
          width="32"
          height="32"
          viewBox="0 0 24 24"
          fill="none"
          stroke={p.color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={p.icon} />
        </svg>
      </span>
      <b style={{ fontSize: 18 }}>{p.title}</b>
      <span className="muted" style={{ maxWidth: 440, fontSize: 14, lineHeight: "21px" }}>
        {p.text}
      </span>
      {p.btn && p.onBtn && (
        <button type="button" className="btn btn-primary btn-sm" onClick={p.onBtn}>
          {p.btn}
        </button>
      )}
    </div>
  );
}

/** Ventana encima de la página. Escape o tocar afuera la cierra. */
export function Modal(p: {
  title: ReactNode;
  onClose: () => void;
  width?: number;
  children: ReactNode;
  testId?: string;
  actions?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Escape cierra solo la de más arriba (p. ej. la vista previa dentro del editor).
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll('[role="dialog"]');
      if (all[all.length - 1] === ref.current) p.onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [p.onClose]);
  // Al <body> con un portal: dentro de un panel de vidrio (backdrop-filter) el
  // `position: fixed` se mediría contra el panel y no contra la pantalla.
  return createPortal(
    <div className="tv-preview-back" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
      <div
        ref={ref}
        className="tv-preview ai-modal"
        role="dialog"
        aria-modal="true"
        style={{ width: p.width ?? 820 }}
        data-testid={p.testId}
      >
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
          <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
            {p.title}
          </div>
          {p.actions}
          <button type="button" className="btn btn-sm" onClick={p.onClose}>
            Cerrar
          </button>
        </div>
        <div className="ai-modal-body">{p.children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Páginas «‹ 1 2 … 9 ›». */
export function Pages({ page, pages, onPage, label }: { page: number; pages: number; onPage: (p: number) => void; label: string }) {
  if (pages <= 1)
    return (
      <span className="muted" style={{ fontSize: 13 }}>
        {label}
      </span>
    );
  const list: number[] = [];
  for (let i = 0; i < pages; i++) if (pages <= 7 || i < 1 || i === pages - 1 || Math.abs(i - page) <= 1) list.push(i);
  return (
    <nav className="pager" aria-label="Páginas" style={{ justifyContent: "space-between", width: "100%" }}>
      <span className="muted" style={{ fontSize: 13 }}>
        {label}
      </span>
      <span className="row" style={{ gap: 6 }}>
        <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Página anterior">
          ‹
        </button>
        {list.map((i, k) => (
          <span key={i} className="row" style={{ gap: 6 }}>
            {k > 0 && list[k - 1] !== i - 1 && <span className="faint">…</span>}
            <button
              type="button"
              className={i === page ? "btn btn-primary btn-sm" : "btn btn-sm"}
              aria-current={i === page ? "page" : undefined}
              onClick={() => onPage(i)}
            >
              {i + 1}
            </button>
          </span>
        ))}
        <button
          type="button"
          className="btn btn-sm"
          disabled={page >= pages - 1}
          onClick={() => onPage(page + 1)}
          aria-label="Página siguiente"
        >
          ›
        </button>
      </span>
    </nav>
  );
}

/** Su alto sigue al del contenido con una transición (sin saltos al cambiar de pestaña o al cargar). */
export function AutoHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setH((old) => {
        const next = el.offsetHeight;
        if (old != null && Math.abs(old - next) > 1) setMoving(true);
        return next;
      }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      className={`auto-h${moving ? " moving" : ""}`}
      style={{ height: h ?? "auto" }}
      onTransitionEnd={(e) => e.target === e.currentTarget && setMoving(false)}
    >
      <div ref={inner}>{children}</div>
    </div>
  );
}

/** Pestañas que no se recargan: la que ya se abrió queda viva (escondida) y la elegida entra con un fundido. */
export function TabPanels<K extends string>({ tab, panels }: { tab: K; panels: Record<K, () => ReactNode> }) {
  const [seen, setSeen] = useState<K[]>([tab]);
  if (!seen.includes(tab)) setSeen([...seen, tab]);
  return (
    <AutoHeight>
      {seen.map((k) => (
        <div key={k} role="tabpanel" hidden={k !== tab} className="tab-in">
          {panels[k]()}
        </div>
      ))}
    </AutoHeight>
  );
}
