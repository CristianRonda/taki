// «Banco de preguntas» de la trivia (canvas «Admin-Banco»): las que no han salido,
// las que ya salieron y las descartadas. Cada una en su tarjeta con la pregunta,
// de dónde salió y cómo le fue; se corrige ahí mismo, se descarta o se recupera,
// y «Ver en la TV» la muestra tal cual sale en la partida.
// Arriba, el tiempo para responder (se guarda solo).
import type { Question, QuestionKind } from "@taki/protocol";
import { useEffect, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { KIND, isTF } from "../lib/trivia";
import { AiRequestDetail } from "./AiRequestDetail";
import { TriviaPreview } from "./TriviaPreview";

type Status = "fresh" | "used" | "dropped";
type Row = {
  id: string;
  kind: QuestionKind;
  source: string;
  question: Question;
  edited: boolean;
  disabled: boolean;
  asked: number;
  teamsTotal: number;
  teamsRight: number;
  yearOffSum: number;
  createdAt: string;
  lastAsked: string | null;
};
type Item = { row: Row; origin: string; steps: string[]; requestId: number | null; factId: number | null };
type Health = { decade: number; label: string; songs: number; fresh: number };
type Bank = {
  items: Item[];
  total: number;
  perPage: number;
  counts: { fresh: number; used: number; dropped: number };
  songs: number;
  minFresh: number;
  health: Health[];
};
type Draft = { id: string; prompt: string; line: string; options: string[]; answer: number };

async function send(url: string, method: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
  return data as Record<string, number>;
}

const KINDS = Object.keys(KIND) as QuestionKind[];

const TABS: { id: Status; label: string }[] = [
  { id: "fresh", label: "Sin salir" },
  { id: "used", label: "Ya salieron" },
  { id: "dropped", label: "Descartadas" },
];

const day = (s: string | null) => {
  if (!s) return "";
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z");
  return isNaN(d.getTime()) ? s : d.toLocaleDateString("es-EC", { day: "numeric", month: "short" });
};

const decadeOf = (y: number | null | undefined) =>
  y ? `años ${y >= 2000 ? Math.floor(y / 10) * 10 : (Math.floor(y / 10) * 10) % 100}` : "sin año";

function stats(row: Row) {
  if (!row.asked) return "Todavía no sale en ninguna partida";
  const times = `Salió ${row.asked} ${row.asked === 1 ? "vez" : "veces"}`;
  if (!row.teamsTotal) return times;
  if (row.kind === "year") return `${times} · error promedio: ${Math.round(row.yearOffSum / row.teamsTotal)} años`;
  return `${times} · ${row.teamsRight} de ${row.teamsTotal} ${row.teamsTotal === 1 ? "equipo acertó" : "equipos acertaron"}`;
}

/** `song`: solo las de esa canción, sin la cabecera del banco (dentro de «Trivia de esta canción»). */
export function TriviaBank({ onOpenFact, song }: { onOpenFact?: (id: number) => void; song?: string } = {}) {
  const [status, setStatus] = useState<Status>("fresh");
  const [kind, setKind] = useState("");
  const [decade, setDecade] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [bank, setBank] = useState<Bank | null>(null);
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<Question | null>(null);
  const [req, setReq] = useState<number | null>(null);
  const [secs, setSecs] = useState<number | undefined>(undefined);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    const p = new URLSearchParams({ status, kind, decade, q, page: String(page), song: song ?? "" });
    getJson<Bank>(`/api/admin/trivia/questions?${p}`, { signal: ctl.signal })
      .then((b) => {
        setBank(b);
        setFailed(false);
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setFailed(true);
        log("error", "trivia: no se pudo leer el banco", { error: String(e) });
      });
    return () => ctl.abort();
  }, [status, kind, decade, q, page, tick, song]);
  // Sin «Tiempo para responder» a la vista, igual hace falta para la vista previa.
  useEffect(() => {
    if (song)
      getJson<{ secs: number }>("/api/admin/trivia/settings").then(
        (r) => setSecs(r.secs),
        () => {},
      );
  }, [song]);

  const reload = () => setTick((x) => x + 1);
  const setDisabled = async (id: string, disabled: boolean) => {
    try {
      await send(`/api/admin/trivia/questions/${id}`, "PATCH", { disabled });
      setMsg({ text: disabled ? "Descartada: ya no sale en las partidas" : "Volvió al banco ✓" });
      setEdit(null);
      reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      await send(`/api/admin/trivia/questions/${edit.id}`, "PATCH", {
        prompt: edit.prompt,
        line: edit.line,
        options: edit.options,
        answer: edit.answer,
      });
      setMsg({ text: "Guardada ✓ · las correcciones a mano no se vuelven a armar solas" });
      setEdit(null);
      reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };
  const generate = async () => {
    setBusy(true);
    try {
      const r = await send("/api/admin/trivia/generate", "POST");
      const n = (r.added ?? 0) + (r.renewed ?? 0);
      setMsg({ text: n ? `${n} preguntas nuevas ✓` : "Ya estaban todas armadas" });
      reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };
  const go = (fn: () => void) => {
    fn();
    setPage(0);
    setEdit(null);
  };

  const counts = bank?.counts ?? { fresh: 0, used: 0, dropped: 0 };
  const pages = bank ? Math.max(1, Math.ceil(bank.total / bank.perPage)) : 1;
  const filtered = !!(kind || decade || q);
  /** Cómo se vería con lo que se está corrigiendo. */
  const withDraft = (qq: Question, d: Draft | null): Question =>
    d ? { ...qq, prompt: d.prompt, line: d.line || null, options: d.options, answer: d.answer } : qq;

  return (
    <section className="col trivia-bank" style={{ gap: song ? 14 : 18, maxWidth: 1080 }} data-testid="trivia-bank">
      {!song && (
        <>
          <div className="row" style={{ gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
            <p className="muted" style={{ margin: 0, flex: "1 1 420px", maxWidth: 720 }}>
              Todas las preguntas que la trivia puede usar, con de dónde salió cada una. Edita la que esté rara o descártala para que no
              vuelva a salir. Primero salen las que nadie ha visto; cuando quedan menos de {bank?.minFresh ?? 30} en un filtro, Taki arma
              más.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={generate} disabled={busy} data-testid="trivia-generate">
              {busy ? "Armando…" : "Generar más ahora"}
            </button>
          </div>

          <TimeSetting onSecs={setSecs} />
        </>
      )}

      {!song && bank && bank.health.length > 0 && (
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }} aria-label="Preguntas sin salir por década">
          <button type="button" className="qb-health" aria-pressed={decade === ""} onClick={() => go(() => setDecade(""))}>
            <span style={{ fontSize: 14, fontWeight: 700 }}>Todo</span>
            <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.75 }}>{bank.songs} canciones</span>
          </button>
          {bank.health.map((h) => {
            const low = h.fresh < bank.minFresh;
            const on = decade === String(h.decade);
            return (
              <button
                key={h.decade}
                type="button"
                className={`qb-health ${low ? "low" : ""}`}
                aria-pressed={on}
                onClick={() => go(() => setDecade(on ? "" : String(h.decade)))}
                title={low ? "Quedan pocas: en la próxima partida se arman más" : undefined}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>{h.label}</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: on ? undefined : low ? "var(--gold)" : "var(--ink-muted)" }}>
                  {h.fresh} sin salir{low ? " · pocas" : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div className="tv-preview-tabs" role="group" aria-label="Estado">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={status === t.id}
              onClick={() => go(() => setStatus(t.id))}
              style={{ height: 36 }}
            >
              {t.label}{" "}
              <span style={{ fontSize: 12, fontWeight: 800, opacity: 0.7 }}>
                {counts[t.id === "dropped" ? "dropped" : t.id].toLocaleString("es-EC")}
              </span>
            </button>
          ))}
        </div>
        <select
          className="field"
          value={kind}
          onChange={(e) => go(() => setKind(e.target.value))}
          aria-label="Tipo de pregunta"
          style={{ minHeight: 40, width: "auto" }}
        >
          <option value="">Todos los tipos</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND[k].label}
            </option>
          ))}
        </select>
        {!song && (
          <input
            className="field"
            type="search"
            placeholder="Buscar canción o artista"
            value={q}
            onChange={(e) => go(() => setQ(e.target.value))}
            aria-label="Buscar canción o artista"
            style={{ marginLeft: "auto", width: 240, minHeight: 40 }}
          />
        )}
      </div>
      {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}

      {failed && <div className="card err-card">No pudimos leer el banco de preguntas. Mira el log para el detalle.</div>}

      {bank && bank.items.length === 0 && (
        <Empty
          bank={bank}
          status={status}
          filtered={filtered}
          onClear={() => go(() => (setKind(""), setDecade(""), setQ("")))}
          onGenerate={generate}
          song={!!song}
        />
      )}

      {bank?.items.map((item) => {
        const { row, origin, steps } = item;
        const qq = row.question;
        const k = KIND[row.kind];
        const draft = edit?.id === row.id ? edit : null;
        const shown = withDraft(qq, draft);
        const year = qq.kind === "year";
        const tf = isTF(qq);
        const st: Status = row.disabled ? "dropped" : row.asked > 0 ? "used" : "fresh";
        return (
          <article key={row.id} className="qb-card" data-testid="bank-row">
            <div className="row" style={{ gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              {qq.song?.cover ? (
                <img
                  alt={`Portada de ${qq.song.title}`}
                  src={qq.song.cover}
                  style={{ width: 52, height: 52, borderRadius: 12, objectFit: "cover", flex: "none" }}
                />
              ) : (
                <span
                  className="swatch"
                  style={{ width: 52, height: 52, borderRadius: 12, background: k.color, boxShadow: "none" }}
                  aria-hidden="true"
                />
              )}
              <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
                <b className="ellipsis" style={{ fontSize: 16 }}>
                  {qq.song?.title ?? "—"}
                </b>
                <span className="muted ellipsis" style={{ fontSize: 13 }}>
                  {qq.song?.artist} · {decadeOf(qq.song?.year)}
                </span>
              </div>
              <span className="qb-pill" style={{ color: "var(--on-brand)", background: k.color }}>
                {k.label}
              </span>
              <span
                className="qb-pill"
                style={
                  st === "dropped"
                    ? { color: "var(--ink-muted)", background: "color-mix(in srgb, var(--ink) 7%, transparent)" }
                    : st === "used"
                      ? { color: "var(--brand-2)", background: "color-mix(in srgb, var(--brand-2) 12%, transparent)" }
                      : { color: "var(--success)", background: "color-mix(in srgb, var(--success) 12%, transparent)" }
                }
              >
                {st === "dropped" ? "Descartada" : st === "used" ? "Ya salió" : "Sin salir"}
                {row.edited ? " · editada" : ""}
              </span>
            </div>

            <div className="qb-grid">
              <div className="qb-box">
                <span className="qb-eyebrow" style={{ color: "var(--brand-3)" }}>
                  La pregunta
                </span>
                {draft ? (
                  <>
                    <input
                      className="field"
                      aria-label="Editar la pregunta"
                      value={draft.prompt}
                      onChange={(e) => setEdit({ ...draft, prompt: e.target.value })}
                      style={{ fontWeight: 600, borderColor: "var(--brand-2)" }}
                      autoFocus
                    />
                    {(qq.kind === "lyric" || tf) && (
                      <input
                        className="field"
                        aria-label={tf ? "La frase" : "La línea de la letra"}
                        value={draft.line}
                        onChange={(e) => setEdit({ ...draft, line: e.target.value })}
                        placeholder={tf ? "La frase" : "La línea de la letra"}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 16, lineHeight: "23px", fontWeight: 600 }}>{qq.prompt}</div>
                    {qq.line && (
                      <div className="muted" style={{ fontSize: 14, lineHeight: "20px" }}>
                        {qq.kind === "lyric" ? `«${qq.line} …»` : qq.line}
                      </div>
                    )}
                  </>
                )}
                {year ? (
                  draft ? (
                    <label className="qb-edit-opt">
                      <span className="faint" style={{ fontSize: 13 }}>
                        Año
                      </span>
                      <input
                        className="field"
                        inputMode="numeric"
                        value={draft.answer || ""}
                        onChange={(e) => setEdit({ ...draft, answer: Number(e.target.value.replace(/\D/g, "").slice(0, 4)) || 0 })}
                        style={{ maxWidth: 120 }}
                      />
                    </label>
                  ) : (
                    <div className="qb-opts">
                      <span className="qb-opt ok">{qq.answer}</span>
                    </div>
                  )
                ) : (
                  <div className="qb-opts">
                    {(draft?.options ?? qq.options).map((o, i) =>
                      draft ? (
                        <span key={i} className="qb-edit-opt">
                          <button
                            type="button"
                            className="qb-radio"
                            aria-label="Marcar como correcta"
                            aria-pressed={draft.answer === i}
                            onClick={() => setEdit({ ...draft, answer: i })}
                          />
                          {tf ? (
                            <span style={{ fontSize: 13, fontWeight: 700 }}>{o}</span>
                          ) : (
                            <input
                              className="field"
                              aria-label={`Opción ${i + 1}`}
                              value={o}
                              onChange={(e) => setEdit({ ...draft, options: draft.options.map((x, j) => (j === i ? e.target.value : x)) })}
                            />
                          )}
                        </span>
                      ) : (
                        <span key={i} className={`qb-opt ${i === qq.answer ? "ok" : ""}`}>
                          {o}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>
              <div className="qb-box origin">
                <span className="qb-eyebrow" style={{ color: "var(--gold)" }}>
                  De dónde salió
                </span>
                <span className="muted" style={{ fontSize: 14, lineHeight: "21px" }}>
                  {origin}
                </span>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {steps.map((s) => (
                    <span key={s} className="qb-step">
                      {s}
                    </span>
                  ))}
                  <span className="qb-step">armada el {day(row.createdAt)}</span>
                </div>
                {(item.requestId != null || item.factId != null) && (
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    {item.requestId != null && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReq(item.requestId)}>
                        Ver la consulta a la IA
                      </button>
                    )}
                    {item.factId != null && onOpenFact && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenFact(item.factId!)}>
                        Ver el dato y su fuente
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="row" style={{ gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              <span className="muted" style={{ fontSize: 13 }}>
                {stats(row)}
                {row.lastAsked ? ` · la última el ${day(row.lastAsked)}` : ""}
              </span>
              <span className="row" style={{ marginLeft: "auto", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-sm" onClick={() => setPreview(shown)} data-testid="bank-preview">
                  Ver en la TV
                </button>
                {draft ? (
                  <>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(null)}>
                      Cancelar
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={busy} data-testid="bank-save">
                      Guardar
                    </button>
                  </>
                ) : row.disabled ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDisabled(row.id, false)}>
                    Volver a usarla
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm danger"
                      onClick={() => setDisabled(row.id, true)}
                      data-testid="bank-drop"
                    >
                      Descartar
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        setEdit({ id: row.id, prompt: qq.prompt, line: qq.line ?? "", options: [...qq.options], answer: qq.answer ?? 0 })
                      }
                      data-testid="bank-edit"
                    >
                      Editar
                    </button>
                  </>
                )}
              </span>
            </div>
          </article>
        );
      })}

      {bank && bank.total > 0 && (
        <nav className="pager" aria-label="Páginas" style={{ justifyContent: "space-between" }}>
          <span className="muted" style={{ fontSize: 13 }}>
            {page * bank.perPage + 1}–{Math.min(bank.total, (page + 1) * bank.perPage)} de {bank.total.toLocaleString("es-EC")}
          </span>
          {pages > 1 && (
            <span className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page <= 0}
                onClick={() => {
                  setPage(page - 1);
                  setEdit(null);
                }}
                aria-label="Página anterior"
              >
                ‹ Anterior
              </button>
              <span className="muted" style={{ alignSelf: "center", fontSize: 13 }}>
                página {page + 1} de {pages}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page + 1 >= pages}
                onClick={() => {
                  setPage(page + 1);
                  setEdit(null);
                }}
                aria-label="Página siguiente"
              >
                Siguiente ›
              </button>
            </span>
          )}
        </nav>
      )}

      {preview && <TriviaPreview q={preview} secs={secs} onClose={() => setPreview(null)} />}
      {req != null && <AiRequestDetail id={req} onClose={() => setReq(null)} onFact={onOpenFact} />}
    </section>
  );
}

/** Lo que se ve cuando no hay nada (distinto si es por los filtros o si nunca hubo). */
function Empty({
  bank,
  status,
  filtered,
  onClear,
  onGenerate,
  song,
}: {
  bank: Bank;
  status: Status;
  filtered: boolean;
  onClear: () => void;
  onGenerate: () => void;
  song?: boolean;
}) {
  const e =
    song && status === "fresh" && !filtered
      ? {
          color: "var(--brand)",
          icon: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
          title: "Esta canción no tiene preguntas sin salir",
          text: "Arma las de plantilla (salen al toque y sin IA) o pide a la IA datos curiosos, emojis o la letra contada en «Generar con IA».",
          btn: "Armar de plantilla",
          go: onGenerate,
        }
      : filtered
        ? {
            color: "var(--gold)",
            icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
            title: "No hay preguntas así",
            text: `Con esta década, tipo o búsqueda no queda ninguna ${status === "dropped" ? "descartada" : status === "used" ? "que ya haya salido" : "sin salir"}. Quita los filtros o genera más.`,
            btn: "Quitar filtros",
            go: onClear,
          }
        : status === "dropped"
          ? {
              color: "var(--success)",
              icon: "M5 12.5l4.5 4.5L19 7.5",
              title: "No has descartado ninguna",
              text: "Si una pregunta está mal o es muy fácil, descártala y aparece aquí por si quieres volver a usarla.",
            }
          : status === "used"
            ? {
                color: "var(--brand-2)",
                icon: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
                title: "Todavía no se ha jugado ninguna trivia",
                text: "Las preguntas que salgan en una partida se mueven aquí, con cuántos equipos acertaron.",
              }
            : bank.songs
              ? {
                  color: "var(--brand)",
                  icon: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
                  title: "El banco está vacío",
                  text: "Taki arma las preguntas con tu biblioteca. Las de plantilla salen al toque y sin IA.",
                  btn: "Armar las primeras",
                  go: onGenerate,
                }
              : {
                  color: "var(--brand)",
                  icon: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
                  title: "Primero agrega canciones",
                  text: "Las preguntas salen de tu biblioteca.",
                };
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
      data-testid="trivia-bank-empty"
    >
      <span
        style={{
          width: 72,
          height: 72,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: `color-mix(in srgb, ${e.color} 13%, transparent)`,
        }}
      >
        <svg
          width="32"
          height="32"
          viewBox="0 0 24 24"
          fill="none"
          stroke={e.color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={e.icon} />
        </svg>
      </span>
      <b style={{ fontSize: 18 }}>{e.title}</b>
      <span className="muted" style={{ maxWidth: 420, fontSize: 14, lineHeight: "21px" }}>
        {e.text}
      </span>
      {"btn" in e && e.btn && (
        <button type="button" className="btn btn-primary btn-sm" onClick={e.go}>
          {e.btn}
        </button>
      )}
    </div>
  );
}

/** «Tiempo para responder»: se guarda solo al cambiarlo. */
function TimeSetting({ onSecs }: { onSecs: (s: number) => void }) {
  const [secs, setSecs] = useState<number | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    getJson<{ secs: number }>("/api/admin/trivia/settings")
      .then((r) => {
        setSecs(r.secs);
        onSecs(r.secs);
      })
      .catch((e) => log("error", "trivia: no se pudo leer el tiempo", { error: String(e) }));
  }, []);
  const change = (v: number) => {
    setSecs(v);
    onSecs(v);
    setSaved(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await send("/api/admin/trivia/settings", "PUT", { secs: v });
        setSaved("Guardado ✓");
      } catch (e) {
        setSaved((e as Error).message);
      }
    }, 400);
  };
  if (secs == null) return null;
  return (
    <div className="genre-row" style={{ maxWidth: 760 }}>
      <div className="col grow" style={{ gap: 2 }}>
        <b>Tiempo para responder</b>
        <span className="faint" style={{ fontSize: 13 }}>
          Lo normal de cada pregunta (la del año tiene 5 s más). El anfitrión puede elegir 5 s menos o 5 s más al armar la trivia.
        </span>
      </div>
      <select
        className="field"
        value={secs}
        onChange={(e) => change(Number(e.target.value))}
        aria-label="Segundos por pregunta"
        style={{ width: 110 }}
      >
        {[10, 15, 20, 25, 30].map((v) => (
          <option key={v} value={v}>
            {v} s
          </option>
        ))}
      </select>
      {saved && (
        <span className="ok-text" style={{ fontSize: 13 }}>
          {saved}
        </span>
      )}
    </div>
  );
}
