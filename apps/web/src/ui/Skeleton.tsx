// Esqueletos de carga: la forma de lo que viene, con un brillo que pasa.
// Solo aparecen si la respuesta tarda (las vistas que llegan rápido entran con
// un fundido, sin esqueleto).
import "./skeleton.css";

export function ListSkeleton({ kind, n }: { kind: "cards" | "tiles" | "rows"; n?: number }) {
  const count = n ?? (kind === "rows" ? 5 : 8);
  return (
    <div className={`skeleton-list ${kind}`} aria-busy="true" aria-label="Cargando…" data-testid="skeleton">
      {Array.from({ length: count }, (_, i) =>
        kind === "rows" ? (
          <div key={i} className="sk-row">
            <i className="sk sk-cover" />
            <div className="sk-lines">
              <i className="sk sk-line" style={{ width: "42%" }} />
              <i className="sk sk-line" style={{ width: "26%" }} />
              <i className="sk sk-line" style={{ width: "64%" }} />
            </div>
          </div>
        ) : (
          <div key={i} className="sk-card">
            <i className={`sk sk-art${kind === "tiles" ? " tile" : ""}`} />
            <i className="sk sk-line" style={{ width: "70%" }} />
            <i className="sk sk-line" style={{ width: "45%" }} />
          </div>
        ),
      )}
    </div>
  );
}

/** Filas de una lista (`<li>`), para listas que ya tienen su marco. */
export function SkeletonItems({ n = 6 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="sk-li" aria-hidden="true" data-testid="skeleton">
          <i className="sk sk-cover" />
          <div className="sk-lines">
            <i className="sk sk-line" style={{ width: `${55 + ((i * 17) % 30)}%` }} />
            <i className="sk sk-line" style={{ width: `${30 + ((i * 11) % 20)}%` }} />
          </div>
        </li>
      ))}
    </>
  );
}
