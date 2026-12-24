// «Datos curiosos» (canvas «Admin-Curiosos»): cada dato con la frase exacta de
// Wikipedia que lo respalda, para compararlo, corregirlo y aprobarlo. Los que no
// se aprueban salen en la trivia con «según Wikipedia»; los descartados no salen.
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { usd, when } from "../lib/ai";
import { log } from "../lib/logger";
import { AiRequestDetail } from "./AiRequestDetail";
import { EmptyState, ICON, Pages, send } from "./ui";

type Status = "pending" | "ok" | "no";
type Fact = {
  id: number;
  songId: string;
  /** Dato del artista (de su página en Wikipedia), no de una canción. */
  artistFact: boolean;
  song: string;
  artist: string;
  year: number | null;
  cover: string | null;
  text: string;
  falso: string;
  pre: string;
  hit: string;
  post: string;
  page: string;
  url: string;
  section: string | null;
  status: Status;
  edited: boolean;
  requestId: number | null;
  model: string | null;
  cost: number | null;
  createdAt: string;
};
type Data = {
  items: Fact[];
  total: number;
  perPage: number;
  counts: Record<Status, number>;
  coverage: { songs: number; lookedUp: number; withFacts: number };
  running: boolean;
};

const TABS: { id: Status; label: string }[] = [
  { id: "pending", label: "Por revisar" },
  { id: "ok", label: "Aprobados" },
  { id: "no", label: "Descartados" },
];

const BADGE: Record<Status, { label: string; color: string }> = {
  pending: { label: "Por revisar", color: "var(--gold)" },
  ok: { label: "Aprobado", color: "var(--success)" },
  no: { label: "Descartado", color: "var(--ink-muted)" },
};

/**
 * `song`: solo los de esa canción o artista («artist:…»), sin la cabecera de la
 * página; `onSearch` cambia «Buscar datos ahora» por buscar solo los de ella.
 */
export function FactsReview({
  focus,
  onFocusDone,
  onCount,
  song,
  onSearch,
  onChanged,
}: {
  focus?: number | null;
  onFocusDone?: () => void;
  onCount?: (n: number) => void;
  song?: string;
  onSearch?: () => void;
  /** Se aprobó, descartó o corrigió uno (para que el resumen de afuera se actualice). */
  onChanged?: () => void;
}) {
  const [tab, setTab] = useState<Status>("pending");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState<{ id: number; text: string; falso: string } | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [req, setReq] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((x) => x + 1);

  useEffect(() => {
    const ctl = new AbortController();
    const p = new URLSearchParams({ status: tab, q, page: String(page) });
    if (focus != null) p.set("id", String(focus));
    if (song) p.set("song", song);
    getJson<Data>(`/api/admin/trivia/facts?${p}`, { signal: ctl.signal })
      .then((d) => {
        setData(d);
        setFailed(false);
        onCount?.(d.counts.pending);
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setFailed(true);
        log("error", "datos curiosos: no se pudieron leer", { error: String(e) });
      });
    return () => ctl.abort();
  }, [tab, q, page, tick, focus, song]);

  const go = (fn: () => void) => {
    fn();
    setPage(0);
    setEdit(null);
    onFocusDone?.();
  };
  /** Las que se van de esta pestaña (aprobadas, descartadas o devueltas): salen con una animación. */
  const [leaving, setLeaving] = useState<Set<number>>(new Set());
  const patch = async (id: number, body: { status?: Status; text?: string; falso?: string }, done: string) => {
    const moves = body.status != null && body.status !== tab && focus == null;
    if (moves) {
      // Al toque, sin esperar al servidor: sale de aquí y los números cambian.
      setLeaving((l) => new Set(l).add(id));
      setData(
        (d) => d && { ...d, counts: { ...d.counts, [tab]: Math.max(0, d.counts[tab] - 1), [body.status!]: d.counts[body.status!] + 1 } },
      );
    }
    const out = new Promise((r) => setTimeout(r, moves ? 420 : 0));
    try {
      await send(`/api/admin/trivia/facts/${id}`, "PATCH", body);
      setMsg({ text: done });
      setEdit(null);
      onChanged?.();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
    await out;
    reload();
  };
  // Con la lista nueva, ya no hace falta recordar las que salieron.
  useEffect(() => setLeaving(new Set()), [data?.items]);
  const search = async () => {
    if (onSearch) return onSearch();
    try {
      const r = await send<{ started: boolean }>("/api/admin/ai/generate", "POST", { n: 10 });
      setMsg({ text: r.started ? "Buscando datos de 10 canciones en Wikipedia. Aparecen aquí en un rato." : "Ya se está buscando." });
      setTimeout(reload, 4000);
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };

  const counts = data?.counts ?? { pending: 0, ok: 0, no: 0 };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  const none = data && counts.pending + counts.ok + counts.no === 0;

  return (
    <section className="col" style={{ gap: song ? 14 : 18, maxWidth: 1080 }} data-testid="facts-review">
      {!song && (
        <div className="row" style={{ gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
          <p className="muted" style={{ margin: 0, flex: "1 1 420px", maxWidth: 720 }}>
            Cada dato trae la frase exacta de la fuente que lo respalda. Compáralos, corrige si hace falta y apruébalo. Los que no apruebes
            salen en la trivia con «según Wikipedia».
          </p>
          <button type="button" className="btn btn-sm" onClick={search} disabled={data?.running} data-testid="facts-search">
            {data?.running ? "Buscando…" : "Buscar datos ahora"}
          </button>
        </div>
      )}
      {msg && (
        <div className={msg.err ? "card err-card" : "card"} role="status" style={{ padding: "10px 14px" }}>
          {msg.text}
        </div>
      )}
      {focus != null ? (
        <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => go(() => {})}>
          ← Ver todos los datos
        </button>
      ) : (
        <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <div className="tv-preview-tabs" role="group" aria-label="Estado">
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => go(() => setTab(t.id))}>
                {t.label} <span style={{ opacity: 0.7 }}>{counts[t.id]}</span>
              </button>
            ))}
          </div>
          {!song && (
            <input
              className="field"
              placeholder="Buscar canción o artista"
              value={q}
              onChange={(e) => go(() => setQ(e.target.value))}
              aria-label="Buscar canción o artista"
              style={{ marginLeft: "auto", width: 260, minHeight: 40 }}
            />
          )}
        </div>
      )}
      {failed && <div className="card err-card">No pudimos leer los datos curiosos. Mira el log para el detalle.</div>}

      {data && data.items.length === 0 && (
        <EmptyState
          testId="facts-empty"
          {...(q.trim()
            ? {
                color: "var(--gold)",
                icon: ICON.search,
                title: `Nada con «${q.trim()}»`,
                text: "No hay datos curiosos de esa canción o artista en esta pestaña.",
                btn: "Quitar la búsqueda",
                onBtn: () => go(() => setQ("")),
              }
            : none
              ? {
                  color: "var(--brand)",
                  icon: ICON.spark,
                  title: song ? "Todavía no tiene datos curiosos" : "Todavía no hay datos curiosos",
                  text: song
                    ? "Taki los busca en Wikipedia y la IA los resume, cada uno con la frase que lo respalda. Llegan aquí para que los revises."
                    : "Taki los busca en Wikipedia para las canciones de tu biblioteca. Cada uno llega aquí para que lo revises antes de que salga en la trivia.",
                  btn: "Buscar datos ahora",
                  onBtn: search,
                }
              : tab === "pending"
                ? {
                    color: "var(--success)",
                    icon: ICON.check,
                    title: "¡Ya revisaste todo!",
                    text: "Cuando la compu encuentre datos nuevos (al agregar canciones o generar más), aparecen aquí.",
                    btn: "Ver los aprobados",
                    onBtn: () => go(() => setTab("ok")),
                  }
                : tab === "ok"
                  ? {
                      color: "var(--brand)",
                      icon: ICON.spark,
                      title: "Todavía no apruebas ninguno",
                      text: "Revisa los pendientes: compara el dato con la frase de la fuente y apruébalo.",
                      btn: "Ir a revisar",
                      onBtn: () => go(() => setTab("pending")),
                    }
                  : {
                      color: "var(--success)",
                      icon: ICON.check,
                      title: "No has descartado ninguno",
                      text: "Los datos que descartes quedan aquí por si cambias de opinión.",
                    })}
        />
      )}

      {data?.items.map((f) => {
        const editing = edit?.id === f.id;
        const b = BADGE[f.status];
        return (
          <article key={f.id} className={`qb-card${leaving.has(f.id) ? " fact-out" : ""}`} data-testid="fact-card">
            <div className="row" style={{ gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              {f.artistFact ? (
                <span className="fc-avatar" aria-hidden="true">
                  {f.artist.slice(0, 1).toUpperCase()}
                </span>
              ) : f.cover ? (
                <img src={f.cover} alt="" style={{ width: 52, height: 52, borderRadius: 12, objectFit: "cover" }} />
              ) : (
                <span className="swatch" style={{ width: 52, height: 52, borderRadius: 12 }} />
              )}
              <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
                <b className="ellipsis" style={{ fontSize: 16 }}>
                  {f.artistFact ? `Dato de ${f.artist}` : f.song}
                </b>
                <span className="muted ellipsis" style={{ fontSize: 13 }}>
                  {f.artistFact ? "Sale con cualquier canción suya que no tenga dato propio" : f.artist}
                  {!f.artistFact && f.year ? ` · ${f.year}` : ""}
                </span>
              </div>
              <span className="qb-pill" style={{ color: b.color, background: `color-mix(in srgb, ${b.color} 14%, transparent)` }}>
                {b.label}
                {f.edited ? " · corregido" : ""}
              </span>
            </div>
            <div className="qb-grid">
              <div className="qb-box">
                <span className="qb-eyebrow" style={{ color: "var(--brand-3)" }}>
                  {editing ? "Editar el dato" : "El dato (sale en la trivia)"}
                </span>
                {editing ? (
                  <>
                    <textarea
                      className="field"
                      rows={3}
                      value={edit.text}
                      onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                      aria-label="El dato"
                      data-testid="fact-text"
                    />
                    <span className="faint" style={{ fontSize: 12 }}>
                      La versión falsa (para «¿verdadero o falso?»): la misma frase con un detalle cambiado
                    </span>
                    <textarea
                      className="field"
                      rows={2}
                      value={edit.falso}
                      onChange={(e) => setEdit({ ...edit, falso: e.target.value })}
                      aria-label="La versión falsa"
                    />
                  </>
                ) : (
                  <>
                    <span style={{ fontSize: 17, lineHeight: "25px", fontWeight: 600 }}>{f.text}</span>
                    {f.falso && (
                      <span className="faint" style={{ fontSize: 13, lineHeight: "19px" }}>
                        Versión falsa: {f.falso}
                      </span>
                    )}
                  </>
                )}
                <span className="faint" style={{ fontSize: 12 }}>
                  {f.status === "ok"
                    ? "Aprobado: sale tal cual."
                    : f.status === "no"
                      ? "Descartado: no sale."
                      : "Sin revisar: sale con «según Wikipedia»."}
                </span>
              </div>
              <div className="qb-box origin">
                <span className="qb-eyebrow" style={{ color: "var(--gold)" }}>
                  Lo que dice la fuente
                </span>
                <blockquote className="fc-quote">
                  {(f.pre || f.hit).startsWith("«") ? "" : "«"}
                  {f.pre}
                  <mark>{f.hit}</mark>
                  {f.post}
                  {(f.post || f.hit).endsWith("»") ? "" : "»"}
                </blockquote>
                <a href={f.url} target="_blank" rel="noreferrer" className="faint" style={{ fontSize: 12 }}>
                  es.wikipedia.org › {f.page}
                  {f.section ? ` › ${f.section}` : ""} ↗
                </a>
                <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="faint" style={{ fontSize: 12 }}>
                    Cómo se sacó:
                  </span>
                  <span className="qb-step">Wikipedia en español</span>
                  <span className="qb-step">{f.section ? `sección «${f.section}»` : "introducción"}</span>
                  {f.model && <span className="qb-step">resumido por {f.model.split("/").pop()}</span>}
                  <span className="qb-step">{when(f.createdAt)}</span>
                </div>
              </div>
            </div>
            <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {f.requestId != null && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReq(f.requestId)}>
                  Ver la consulta ({usd(f.cost)})
                </button>
              )}
              <span className="row" style={{ marginLeft: "auto", gap: 8, flexWrap: "wrap" }}>
                {editing ? (
                  <>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(null)}>
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!edit.text.trim()}
                      onClick={() => patch(f.id, { text: edit.text, falso: edit.falso, status: "ok" }, "Corregido y aprobado ✓")}
                      data-testid="fact-save"
                    >
                      Guardar y aprobar
                    </button>
                  </>
                ) : f.status === "pending" ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm danger"
                      onClick={() => patch(f.id, { status: "no" }, "Descartado: no sale en la trivia")}
                      data-testid="fact-drop"
                    >
                      Descartar
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEdit({ id: f.id, text: f.text, falso: f.falso })}
                      data-testid="fact-edit"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => patch(f.id, { status: "ok" }, "Aprobado ✓")}
                      data-testid="fact-ok"
                    >
                      Está bien: aprobar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEdit({ id: f.id, text: f.text, falso: f.falso })}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => patch(f.id, { status: "pending" }, "Volvió a «Por revisar»")}
                      data-testid="fact-undo"
                    >
                      Deshacer
                    </button>
                  </>
                )}
              </span>
            </div>
          </article>
        );
      })}

      {data && data.total > 0 && focus == null && (
        <Pages
          page={page}
          pages={pages}
          onPage={(p) => (setPage(p), setEdit(null))}
          label={`${page * data.perPage + 1}–${Math.min(data.total, (page + 1) * data.perPage)} de ${data.total}`}
        />
      )}
      {req != null && <AiRequestDetail id={req} onClose={() => setReq(null)} />}
    </section>
  );
}
