// «Datos curiosos» (canvas «Admin-Curiosos»): cada dato con la frase exacta de
// Wikipedia que lo respalda y la pregunta corta que sale en la trivia, para
// compararlo, corregirlo y aprobarlo. Los que no se aprueban salen con «según
// Wikipedia»; los descartados no salen. Se pueden elegir varios y aprobarlos o
// descartarlos de una vez.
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
  /** Vacía en los datos de antes, que salen como «¿verdadero o falso?». */
  question: string;
  answer: string;
  wrong: string[];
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

/** Qué se puede hacer con los elegidos en cada pestaña. */
const BULK: Record<Status, { to: Status; label: string; done: [string, string]; primary?: boolean; danger?: boolean }[]> = {
  pending: [
    { to: "no", label: "Descartar", done: ["descartado", "descartados"], danger: true },
    { to: "ok", label: "Aprobar", done: ["aprobado", "aprobados"], primary: true },
  ],
  ok: [
    { to: "no", label: "Descartar", done: ["descartado", "descartados"], danger: true },
    { to: "pending", label: "Volver a revisar", done: ["de vuelta en «Por revisar»", "de vuelta en «Por revisar»"] },
  ],
  no: [
    { to: "pending", label: "Volver a revisar", done: ["de vuelta en «Por revisar»", "de vuelta en «Por revisar»"] },
    { to: "ok", label: "Aprobar", done: ["aprobado", "aprobados"], primary: true },
  ],
};

type Draft = { id: number; text: string; falso: string; question: string; answer: string; wrong: string[] };
const draftOf = (f: Fact): Draft => ({
  id: f.id,
  text: f.text,
  falso: f.falso,
  question: f.question,
  answer: f.answer,
  wrong: [0, 1, 2].map((i) => f.wrong[i] ?? ""),
});
/** Lo que se guarda al editar: la pregunta solo si está completa (si no, se queda la de antes). */
function editBody(d: Draft) {
  const wrong = d.wrong.map((w) => w.trim()).filter(Boolean);
  const quiz = d.question.trim() && d.answer.trim() && wrong.length === 3;
  return { text: d.text, falso: d.falso, ...(quiz ? { question: d.question, answer: d.answer, wrong } : {}), status: "ok" as const };
}
const draftReady = (d: Draft) => !!d.text.trim() && (d.question.trim() ? !!d.answer.trim() && d.wrong.every((w) => w.trim()) : true);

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
  const [edit, setEdit] = useState<Draft | null>(null);
  /** Los elegidos para aprobar o descartar de una vez (solo de esta pestaña). */
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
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
    setPicked(new Set());
    onFocusDone?.();
  };
  /** Las que se van de esta pestaña (aprobadas, descartadas o devueltas): salen con una animación. */
  const [leaving, setLeaving] = useState<Set<number>>(new Set());
  const patch = async (id: number, body: { status?: Status } & Partial<Omit<Draft, "id">>, done: string) => {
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
  const toggle = (ids: number[], on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });
  /** Aprueba, descarta o devuelve los elegidos: salen todos a la vez, como uno solo. */
  const bulk = async (to: Status, done: [string, string]) => {
    const ids = [...picked];
    if (!ids.length || busy) return;
    setBusy(true);
    setLeaving(new Set(ids));
    const out = new Promise((r) => setTimeout(r, 420));
    try {
      const r = await send<{ changed: number }>("/api/admin/trivia/facts/bulk", "POST", { ids, status: to });
      const one = r.changed === 1;
      setMsg({ text: `${r.changed} ${one ? "dato" : "datos"} ${one ? done[0] : done[1]} ✓` });
      setPicked(new Set());
      onChanged?.();
    } catch (e) {
      setLeaving(new Set());
      setMsg({ text: (e as Error).message, err: true });
    }
    await out;
    setBusy(false);
    reload();
  };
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

  // Los que se quedan en esta pestaña: los que van saliendo (recién aprobados o
  // descartados) no entran en «Elegir todos», o se cambiarían otra vez.
  const here = (data?.items ?? []).filter((f) => !leaving.has(f.id));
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
      {focus == null && here.length > 0 && (
        <div className="row" style={{ gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <label className="row" style={{ gap: 8, alignItems: "center", fontSize: 14, cursor: "pointer" }}>
            <input
              type="checkbox"
              className="st-sel"
              checked={here.every((f) => picked.has(f.id))}
              onChange={(e) =>
                toggle(
                  here.map((f) => f.id),
                  e.target.checked,
                )
              }
              data-testid="facts-select-all"
            />
            {here.length === 1 ? "Elegir el de esta página" : `Elegir los ${here.length} de esta página`}
          </label>
        </div>
      )}
      {focus == null && picked.size > 0 && (
        <div className="bulk-bar" role="region" aria-label="Datos elegidos" data-testid="facts-bulk-bar">
          <b style={{ fontSize: 15 }}>
            {picked.size} {picked.size === 1 ? "elegido" : "elegidos"}
          </b>
          <span className="note">Se puede deshacer: los descartados quedan en «Descartados».</span>
          <button type="button" className="btn btn-sm" onClick={() => setPicked(new Set())}>
            Quitar selección
          </button>
          {BULK[tab].map((a) => (
            <button
              key={a.to}
              type="button"
              className={`btn btn-sm${a.primary ? " btn-primary" : ""}${a.danger ? " btn-ghost danger" : ""}`}
              disabled={busy}
              onClick={() => bulk(a.to, a.done)}
              data-testid={`facts-bulk-${a.to}`}
            >
              {a.label} ({picked.size})
            </button>
          ))}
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
              {focus == null && (
                <input
                  type="checkbox"
                  className="st-sel"
                  checked={picked.has(f.id)}
                  onChange={(e) => toggle([f.id], e.target.checked)}
                  aria-label={`Elegir el dato de ${f.artistFact ? f.artist : f.song}`}
                  data-testid="fact-pick"
                />
              )}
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
                  {editing
                    ? "Editar la pregunta y el dato"
                    : f.question
                      ? "La pregunta (sale en la trivia)"
                      : "El dato (sale en la trivia)"}
                </span>
                {editing ? (
                  <>
                    <input
                      className="field"
                      value={edit.question}
                      onChange={(e) => setEdit({ ...edit, question: e.target.value })}
                      placeholder="¿En qué año salió?"
                      aria-label="La pregunta"
                      data-testid="fact-question"
                    />
                    <div className="fc-options">
                      <input
                        className="field ok"
                        value={edit.answer}
                        onChange={(e) => setEdit({ ...edit, answer: e.target.value })}
                        placeholder="La respuesta correcta"
                        aria-label="La respuesta correcta"
                        data-testid="fact-answer"
                      />
                      {edit.wrong.map((w, i) => (
                        <input
                          key={i}
                          className="field"
                          value={w}
                          onChange={(e) => setEdit({ ...edit, wrong: edit.wrong.map((x, j) => (j === i ? e.target.value : x)) })}
                          placeholder={`Opción falsa ${i + 1}`}
                          aria-label={`Opción falsa ${i + 1}`}
                        />
                      ))}
                    </div>
                    <span className="faint" style={{ fontSize: 12 }}>
                      El dato, para contarlo después de responder
                    </span>
                    <textarea
                      className="field"
                      rows={2}
                      value={edit.text}
                      onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                      aria-label="El dato"
                      data-testid="fact-text"
                    />
                    {!edit.question.trim() && (
                      <>
                        <span className="faint" style={{ fontSize: 12 }}>
                          Sin pregunta sale como «¿verdadero o falso?»: la misma frase con un detalle cambiado
                        </span>
                        <textarea
                          className="field"
                          rows={2}
                          value={edit.falso}
                          onChange={(e) => setEdit({ ...edit, falso: e.target.value })}
                          aria-label="La versión falsa"
                        />
                      </>
                    )}
                  </>
                ) : f.question ? (
                  <>
                    <span style={{ fontSize: 18, lineHeight: "25px", fontWeight: 700 }} data-testid="fact-quiz">
                      {f.question}
                    </span>
                    <div className="fc-options" aria-label="Opciones">
                      <span className="fc-option ok" title="La correcta">
                        ✓ {f.answer}
                      </span>
                      {f.wrong.map((w, i) => (
                        <span key={i} className="fc-option">
                          {w}
                        </span>
                      ))}
                    </div>
                    <span className="faint" style={{ fontSize: 13, lineHeight: "19px" }}>
                      Al revelar: {f.text}
                    </span>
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
                      disabled={!draftReady(edit)}
                      onClick={() => patch(f.id, editBody(edit), "Corregido y aprobado ✓")}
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
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(draftOf(f))} data-testid="fact-edit">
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
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(draftOf(f))}>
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
          onPage={(p) => (setPage(p), setEdit(null), setPicked(new Set()))}
          label={`${page * data.perPage + 1}–${Math.min(data.total, (page + 1) * data.perPage)} de ${data.total}`}
        />
      )}
      {req != null && <AiRequestDetail id={req} onClose={() => setReq(null)} />}
    </section>
  );
}
