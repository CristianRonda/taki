// «Trivia e IA» (canvas «Admin-IA»): la clave de Groq, el modelo de cada tarea,
// dónde se saca la letra, el tope de gasto (se guarda solo), lo de este mes y la
// tabla de todas las consultas a la IA con su costo.
import { useEffect, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { TASK_COLOR, TASK_NAME, TASKS, estimate, thousandsEs, usd, when, type Model, type Task } from "../lib/ai";
import { log } from "../lib/logger";
import { AiRequestDetail, type AiRequest } from "./AiRequestDetail";
import { AiQueue } from "./AiQueue";
import { ModelPicker } from "./ModelPicker";
import { EmptyState, ICON, Pages, send } from "./ui";

type Settings = {
  triviaModel: string;
  factsModel: string;
  lyricsModel: string;
  lyricsAt: "local" | "groq";
  cap: number;
  factsOn: boolean;
  triviaOn: boolean;
  backgroundOn: boolean;
  perHour: number;
};
type Totals = { cost: number; n: number; failed: number; tokensIn: number; tokensOut: number };
type Day = { day: string; trivia: number; facts: number; lyrics: number };
type Status = {
  key: { configured: boolean; tail: string | null; fake: boolean };
  settings: Settings;
  tasks: { task: Task; model: Model | null; ready: string | null }[];
  modelsAt: string | null;
  modelsNote: string | null;
  month: Totals;
  days: Day[];
  spent: number;
  coverage: { songs: number; emojis: number; retold: number; lookedUp: number; withFacts: number };
  running: boolean;
};

const MODEL_KEY: Record<Task, keyof Settings> = { trivia: "triviaModel", facts: "factsModel", lyrics: "lyricsModel" };

export function AiPanel({ onOpenFact }: { onOpenFact: (id: number) => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [models, setModels] = useState<Model[]>([]);
  const [failed, setFailed] = useState(false);
  const [pick, setPick] = useState<Task | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState("");
  const [tick, setTick] = useState(0);
  const reload = () => setTick((x) => x + 1);

  useEffect(() => {
    Promise.all([getJson<Status>("/api/admin/ai"), getJson<{ models: Model[] }>("/api/admin/ai/models")])
      .then(([s, m]) => {
        setSt(s);
        setModels(m.models);
        setFailed(false);
      })
      .catch((e) => {
        setFailed(true);
        log("error", "ia: no se pudo leer la configuración", { error: String(e) });
      });
  }, [tick]);

  const save = async (patch: Partial<Settings>) => {
    const r = await send<{ settings: Settings }>("/api/admin/ai/settings", "PUT", patch);
    setSt((s) => (s ? { ...s, settings: r.settings } : s));
    reload();
  };
  const act = async (name: string, fn: () => Promise<string>) => {
    setBusy(name);
    try {
      setMsg({ text: await fn() });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy("");
      reload();
    }
  };

  if (failed) return <div className="card err-card">No pudimos leer la configuración de la IA. Mira el log para el detalle.</div>;
  if (!st) return null;
  const s = st.settings;
  const taskOf = (t: Task) => st.tasks.find((x) => x.task === t);
  const groqLyrics = s.lyricsAt === "groq";

  return (
    <section className="col" style={{ gap: 18, maxWidth: 1080 }} data-testid="ai-panel">
      <p className="muted" style={{ margin: 0, maxWidth: 760 }}>
        La IA es opcional: sin clave, la trivia sale igual con plantillas de tu biblioteca. Con Groq se suman los datos curiosos y las
        preguntas con emojis y con la letra contada raro.
      </p>
      {msg && (
        <div className={msg.err ? "card err-card" : "card"} role="status" style={{ padding: "10px 14px" }}>
          {msg.text}
        </div>
      )}

      <GroqKey k={st.key} onDone={(t) => (setMsg({ text: t }), reload())} />

      <div className="qb-card">
        <span className="qb-eyebrow" style={{ color: "var(--brand-3)" }}>
          Qué modelo usa cada cosa
        </span>
        {(["trivia", "facts"] as Task[]).map((t) => {
          const m = taskOf(t)?.model;
          return (
            <div key={t} className="genre-row">
              <div className="col grow" style={{ gap: 2 }}>
                <b>{TASKS[t].label}</b>
                <span className="faint" style={{ fontSize: 13 }}>
                  {m ? `${m.name} · ${usd(estimate(m, t))} ${TASKS[t].per} (plan pagado)` : "Sin modelo con precio"}
                </span>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setPick(t)} data-testid={`ai-change-${t}`}>
                Cambiar
              </button>
            </div>
          );
        })}
        <div className="genre-row" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
          <div className="col grow" style={{ gap: 6, minWidth: 260 }}>
            <b>Sacar la letra (cuando no hay sincronizada)</b>
            <span className="faint" style={{ fontSize: 13 }}>
              {groqLyrics
                ? `${taskOf("lyrics")?.model?.name ?? "Whisper"} en Groq · plan gratis: sin costo, con límite de audio por hora y por día · pagado: ${usd(taskOf("lyrics")?.model ? estimate(taskOf("lyrics")!.model!, "lyrics") : null)} por 100 canciones`
                : "whisper.cpp en esta compu · gratis · se cambia en el Doctor"}
            </span>
            <span
              style={{
                fontSize: 12,
                lineHeight: "18px",
                borderRadius: 10,
                padding: "8px 10px",
                color: groqLyrics ? "var(--gold)" : "var(--success)",
                background: `color-mix(in srgb, ${groqLyrics ? "var(--gold)" : "var(--success)"} 10%, transparent)`,
              }}
            >
              {groqLyrics
                ? "Te recomendamos dejarlo en esta compu: es gratis y ya saca bien la letra de tus canciones. Con Groq, si se acaba el límite gratis o falla, Taki sigue en esta compu."
                : "Recomendado. Así lo has usado hasta ahora y funciona bien. Groq sirve solo si quieres que sea más rápido."}
            </span>
          </div>
          <div className="col" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 6 }} role="radiogroup" aria-label="Dónde se saca la letra">
              {(
                [
                  ["local", "En esta compu", "Gratis y sin internet · recomendado"],
                  ["groq", "Groq", "Más rápido · usa tu clave"],
                ] as const
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={s.lyricsAt === id}
                  className={"ai-choice" + (s.lyricsAt === id ? " on" : "")}
                  onClick={() => save({ lyricsAt: id }).catch((e) => setMsg({ text: (e as Error).message, err: true }))}
                  data-testid={`lyrics-at-${id}`}
                >
                  <b>{label}</b>
                  <span>{hint}</span>
                </button>
              ))}
            </div>
            {groqLyrics && (
              <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-end" }} onClick={() => setPick("lyrics")}>
                Cambiar modelo
              </button>
            )}
          </div>
        </div>
        <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className="faint grow" style={{ fontSize: 13 }}>
            {st.modelsNote ?? "Modelos y precios: los que trae Taki (23 dic 2026)."}
            {st.modelsAt ? ` · al día el ${when(st.modelsAt)}` : ""}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!!busy || !st.key.configured}
            onClick={() => act("sync", async () => (await send<{ note: string }>("/api/admin/ai/models/refresh", "POST")).note)}
            data-testid="ai-sync"
          >
            {busy === "sync" ? "Buscando…" : "Actualizar modelos"}
          </button>
        </div>
      </div>

      <div className="ai-grid">
        <CapCard cap={s.cap} spent={st.spent} onSave={(cap) => save({ cap })} />
        <div className="qb-card">
          <span className="qb-eyebrow" style={{ color: "var(--brand)" }}>
            Qué arma la IA
          </span>
          {(
            [
              ["factsOn", "Datos curiosos", "Busca en Wikipedia y la IA resume 1 a 3 datos por canción, con la frase exacta y el link."],
              ["triviaOn", "Emojis y letra contada raro", "La IA transforma algo cuya respuesta ya sabemos: no puede inventarla."],
              ["backgroundOn", "Generar en segundo plano", "Solo con la compu libre: nunca mientras alguien canta."],
            ] as const
          ).map(([key, label, hint]) => (
            <label key={key} className="ai-switch-row">
              <span className="col grow" style={{ gap: 2 }}>
                <b>{label}</b>
                <span className="faint" style={{ fontSize: 13 }}>
                  {hint}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="ai-switch"
                checked={s[key]}
                onChange={(e) => save({ [key]: e.target.checked }).catch((er) => setMsg({ text: (er as Error).message, err: true }))}
              />
            </label>
          ))}
          <PerHour value={s.perHour} onSave={(perHour) => save({ perHour })} />
          <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span className="faint grow" style={{ fontSize: 13 }}>
              {st.coverage.lookedUp} de {st.coverage.songs} canciones buscadas en Wikipedia ({st.coverage.withFacts} con datos) ·{" "}
              {st.coverage.emojis} con emojis · {st.coverage.retold} con letra contada
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!!busy || st.running || !!taskOf("trivia")?.ready}
              title={taskOf("trivia")?.ready ?? undefined}
              onClick={() =>
                act("gen", async () => {
                  const r = await send<{ started: boolean }>("/api/admin/ai/generate", "POST", { n: 10 });
                  return r.started ? "Generando 10 canciones en segundo plano. Las consultas aparecen abajo." : "Ya se está generando.";
                })
              }
              data-testid="ai-generate"
            >
              {st.running ? "Generando…" : "Generar ahora"}
            </button>
          </div>
        </div>
      </div>

      <AiQueue />
      <MonthCard month={st.month} days={st.days} cap={s.cap} />

      <AiRequests onOpenFact={onOpenFact} tick={tick} />

      {pick && (
        <ModelPicker
          task={pick}
          models={models}
          current={(s[MODEL_KEY[pick]] as string) ?? ""}
          onClose={() => setPick(null)}
          onPick={async (id) => {
            await save({ [MODEL_KEY[pick]]: id });
            setMsg({ text: `${TASKS[pick].label}: ahora con ${models.find((m) => m.id === id)?.name ?? id} ✓` });
            setPick(null);
          }}
        />
      )}
    </section>
  );
}

function GroqKey({ k, onDone }: { k: Status["key"]; onDone: (msg: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setErr("");
    try {
      onDone(await fn());
      setEdit(false);
      setVal("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="qb-card" data-testid="groq-card">
      <div className="row" style={{ gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 18 }}>Groq</b>
        <span
          className="qb-pill"
          style={{
            color: k.configured ? "var(--success)" : "var(--ink-muted)",
            background: `color-mix(in srgb, ${k.configured ? "var(--success)" : "var(--ink)"} 12%, transparent)`,
          }}
        >
          {k.fake ? "De prueba" : k.configured ? "Conectado" : "Sin clave"}
        </span>
        <span className="muted grow" style={{ fontSize: 14 }}>
          {k.fake
            ? "Modo demo: una IA de mentira responde como Groq, sin internet y sin costo real."
            : k.configured
              ? `Clave guardada en el llavero de esta compu (gsk_••••••••${k.tail ?? ""}). La misma clave sirve para la letra y la trivia.`
              : "Pega tu clave de console.groq.com (gratis para empezar). Se guarda en el llavero de esta compu y no viaja a los celulares."}
        </span>
      </div>
      {!k.fake && (
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {edit || !k.configured ? (
            <>
              <input
                className="field"
                type="password"
                placeholder="gsk_…"
                value={val}
                onChange={(e) => setVal(e.target.value)}
                aria-label="Clave de Groq"
                style={{ flex: "1 1 280px", maxWidth: 420 }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy || !val.trim()}
                onClick={() =>
                  run(async () => {
                    await send("/api/settings/groq", "POST", { key: val.trim() });
                    return "Clave guardada ✓";
                  })
                }
              >
                Guardar clave
              </button>
              {k.configured && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(false)}>
                  Cancelar
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sm" onClick={() => setEdit(true)}>
                Cambiar clave
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await send("/api/admin/ai/key/test", "POST");
                    return "La clave funciona ✓";
                  })
                }
              >
                Probar
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm danger"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await send("/api/settings/groq", "POST", { key: "" });
                    return "Clave quitada. La trivia sigue con plantillas.";
                  })
                }
              >
                Quitar
              </button>
            </>
          )}
          {err && (
            <span className="err-text" style={{ fontSize: 13 }}>
              {err}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** «Tope de gasto al mes»: se guarda solo, sin botón. */
function CapCard({ cap, spent, onSave }: { cap: number; spent: number; onSave: (cap: number) => Promise<void> }) {
  const [val, setVal] = useState(String(cap).replace(".", ","));
  const [state, setState] = useState<"" | "typing" | "saving" | "saved" | "bad">("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const parse = (v: string) => {
    const n = Number(v.trim().replace(",", "."));
    return v.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 1000 ? n : null;
  };
  const change = (v: string) => {
    setVal(v);
    clearTimeout(timer.current);
    const n = parse(v);
    if (n == null) return setState("bad");
    setState("typing");
    timer.current = setTimeout(async () => {
      setState("saving");
      try {
        await onSave(n);
        setState("saved");
      } catch {
        setState("bad");
      }
    }, 600);
  };
  const shown = parse(val) ?? cap;
  const pct = shown > 0 ? Math.min(1, spent / shown) : 1;
  return (
    <div className="qb-card" data-testid="cap-card">
      <span className="qb-eyebrow" style={{ color: "var(--gold)" }}>
        Tope de gasto al mes
      </span>
      <span className="faint" style={{ fontSize: 13 }}>
        Al llegar, Taki deja de usar la IA hasta el otro mes y sigue con plantillas. En 0, la IA queda apagada.
      </span>
      <div className="row" style={{ gap: 10, alignItems: "center" }}>
        <span className="muted">US$</span>
        <input
          className="field"
          inputMode="decimal"
          value={val}
          onChange={(e) => change(e.target.value)}
          aria-label="Tope de gasto al mes en dólares"
          style={{ width: 110, fontSize: 18, fontWeight: 700 }}
          data-testid="cap-input"
        />
        <span className={state === "bad" ? "err-text" : "ok-text"} style={{ fontSize: 13 }} role="status">
          {state === "bad" ? "Pon un número de 0 a 1000" : state === "saving" ? "Guardando…" : state === "saved" ? "Guardado ✓" : ""}
        </span>
      </div>
      <span className="ai-bar" style={{ height: 8 }}>
        <span
          style={{
            width: `${Math.round(pct * 100)}%`,
            background: pct >= 0.9 ? "var(--coral)" : pct >= 0.6 ? "var(--gold)" : "var(--success)",
          }}
        />
      </span>
      <span className="faint" style={{ fontSize: 13 }}>
        {shown > 0 ? `Llevas ${usd(spent)} de ${usd(shown)} este mes` : "La IA está apagada"}
      </span>
    </div>
  );
}

function MonthCard({ month, days, cap }: { month: Totals; days: Day[]; cap: number }) {
  const max = Math.max(...days.map((d) => d.trivia + d.facts + d.lyrics), 1e-9);
  const name = new Date().toLocaleDateString("es-EC", { month: "long" });
  return (
    <div className="qb-card" data-testid="month-card">
      <span className="qb-eyebrow" style={{ color: "var(--brand-2)" }}>
        Este mes
      </span>
      <div className="ai-stats">
        <div className="ai-stat">
          <span className="faint">Costo</span>
          <b>{usd(month.cost)}</b>
          <span className="faint">de {usd(cap)}</span>
        </div>
        <div className="ai-stat">
          <span className="faint">Consultas</span>
          <b>{thousandsEs(month.n)}</b>
          <span className={month.failed ? "err-text" : "faint"}>{month.failed} fallaron</span>
        </div>
        <div className="ai-stat">
          <span className="faint">Tokens</span>
          <b>{thousandsEs(month.tokensIn + month.tokensOut)}</b>
          <span className="faint">entrada + salida</span>
        </div>
      </div>
      <div className="col" style={{ gap: 8 }}>
        <span className="faint" style={{ fontSize: 13 }}>
          Costo por día · {name}
        </span>
        {days.length === 0 ? (
          <span className="muted" style={{ fontSize: 14 }}>
            Todavía no se ha gastado nada este mes.
          </span>
        ) : (
          <div className="ai-chart" role="img" aria-label={`Costo por día en ${name}`}>
            {days.map((d) => {
              const total = d.trivia + d.facts + d.lyrics;
              return (
                <div key={d.day} className="ai-col" title={`${d.day.slice(8)}: ${usd(total)}`}>
                  <div className="ai-stack" style={{ height: `${Math.max(3, (total / max) * 100)}%` }}>
                    {(["lyrics", "facts", "trivia"] as Task[]).map((t) =>
                      d[t] > 0 ? <span key={t} style={{ flex: d[t] / total, background: TASK_COLOR[t] }} /> : null,
                    )}
                  </div>
                  <span className="faint">{Number(d.day.slice(8))}</span>
                </div>
              );
            })}
          </div>
        )}
        <span className="row" style={{ gap: 14, fontSize: 12 }}>
          {(["trivia", "facts", "lyrics"] as Task[]).map((t) => (
            <span key={t} className="row" style={{ gap: 6, alignItems: "center" }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: TASK_COLOR[t] }} />
              {TASK_NAME[t]}
            </span>
          ))}
        </span>
      </div>
      <span className="faint" style={{ fontSize: 12, lineHeight: "18px" }}>
        El costo se calcula con los tokens que devuelve Groq en cada respuesta y la tabla de precios por modelo. Al llegar al tope, Taki
        deja de llamar a la IA y sigue con plantillas.
      </span>
    </div>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function AiRequests({ onOpenFact, tick }: { onOpenFact: (id: number) => void; tick: number }) {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const [task, setTask] = useState<"" | Task>("");
  const [status, setStatus] = useState<"" | "ok" | "failed">("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ items: AiRequest[]; total: number; totals: Totals; perPage: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [own, setOwn] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    const p = new URLSearchParams({ from, to, task, status, page: String(page) });
    getJson<typeof data & object>(`/api/admin/ai/requests?${p}`, { signal: ctl.signal })
      .then((d) => {
        setData(d);
        setFailed(false);
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setFailed(true);
        log("error", "ia: no se pudieron leer las consultas", { error: String(e) });
      });
    return () => ctl.abort();
  }, [from, to, task, status, page, tick, own]);
  const go = (fn: () => void) => {
    fn();
    setPage(0);
  };
  const filtered = task !== "" || status !== "";
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  const t = data?.totals;
  return (
    <div className="col" style={{ gap: 12 }} data-testid="ai-requests">
      <div className="col" style={{ gap: 2 }}>
        <b style={{ fontSize: 20 }}>Consultas a la IA</b>
        <span className="muted" style={{ fontSize: 14 }}>
          Todo lo que Taki le pidió a Groq. Toca una fila: se abre el detalle con tokens, costo y, si falló, por qué.
        </span>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <label className="row" style={{ gap: 6, alignItems: "center" }}>
          <span className="faint" style={{ fontSize: 13 }}>
            Desde
          </span>
          <input
            className="field"
            type="date"
            value={from}
            max={to}
            onChange={(e) => go(() => setFrom(e.target.value))}
            style={{ width: 160 }}
          />
        </label>
        <label className="row" style={{ gap: 6, alignItems: "center" }}>
          <span className="faint" style={{ fontSize: 13 }}>
            Hasta
          </span>
          <input
            className="field"
            type="date"
            value={to}
            min={from}
            onChange={(e) => go(() => setTo(e.target.value))}
            style={{ width: 160 }}
          />
        </label>
        <div className="tv-preview-tabs" role="group" aria-label="Para qué">
          {(
            [
              ["", "Todo"],
              ["trivia", "Preguntas"],
              ["facts", "Datos curiosos"],
              ["lyrics", "Letra"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={task === id} onClick={() => go(() => setTask(id))}>
              {label}
            </button>
          ))}
        </div>
        <div className="tv-preview-tabs" role="group" aria-label="Estado">
          {(
            [
              ["", "Todas"],
              ["ok", "Bien"],
              ["failed", "Fallaron"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={status === id} onClick={() => go(() => setStatus(id))}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {t && (
        <div className="ai-stats">
          <div className="ai-stat">
            <span className="faint">Costo del periodo</span>
            <b>{usd(t.cost)}</b>
          </div>
          <div className="ai-stat">
            <span className="faint">Consultas</span>
            <b>{thousandsEs(t.n)}</b>
          </div>
          <div className="ai-stat">
            <span className="faint">Tokens entrada / salida</span>
            <b>
              {thousandsEs(t.tokensIn)} / {thousandsEs(t.tokensOut)}
            </b>
          </div>
          <div className="ai-stat">
            <span className="faint">Fallaron</span>
            <b style={{ color: t.failed ? "var(--coral)" : undefined }}>{t.failed}</b>
          </div>
        </div>
      )}
      {failed && <div className="card err-card">No pudimos leer las consultas. Mira el log para el detalle.</div>}
      {data && data.items.length === 0 && (
        <EmptyState
          testId="ai-requests-empty"
          {...(filtered || data.totals.n === 0
            ? filtered
              ? {
                  color: "var(--gold)",
                  icon: ICON.search,
                  title: "Nada con esos filtros",
                  text: "No hay consultas de ese tipo o con ese estado en estas fechas.",
                  btn: "Quitar filtros",
                  onBtn: () => go(() => (setTask(""), setStatus(""))),
                }
              : {
                  color: "var(--brand-2)",
                  icon: ICON.chat,
                  title: "Todavía no le has preguntado nada a la IA",
                  text: "Cuando Taki use Groq (datos curiosos, preguntas con emojis o letras), cada consulta aparece aquí con su costo.",
                }
            : { color: "var(--gold)", icon: ICON.search, title: "Nada en esas fechas", text: "Cambia el rango para ver más." })}
        />
      )}
      {data && data.items.length > 0 && (
        <div className="ai-table-wrap">
          <table className="ai-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Para qué</th>
                <th>Canción</th>
                <th>Modelo</th>
                <th className="num">Tokens</th>
                <th className="num">Costo</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr
                  key={r.id}
                  tabIndex={0}
                  onClick={() => setSel(r.id)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSel(r.id))}
                  data-testid="ai-request-row"
                >
                  <td className="nowrap">{when(r.at)}</td>
                  <td>
                    <span className="row" style={{ gap: 6, alignItems: "center" }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: TASK_COLOR[r.task] }} />
                      {TASK_NAME[r.task]}
                    </span>
                  </td>
                  <td className="ellipsis" style={{ maxWidth: 220 }}>
                    {r.song ?? "—"}
                  </td>
                  <td className="faint nowrap">{r.model.split("/").pop()}</td>
                  <td className="num">{r.task === "lyrics" ? `${Math.round(r.audioS)} s` : thousandsEs(r.tokensIn + r.tokensOut)}</td>
                  <td className="num">{usd(r.cost)}</td>
                  <td>
                    <span
                      className="qb-pill"
                      style={{
                        color: r.ok ? "var(--success)" : "var(--coral)",
                        background: `color-mix(in srgb, ${r.ok ? "var(--success)" : "var(--coral)"} 12%, transparent)`,
                      }}
                    >
                      {r.ok ? "Bien" : "Falló"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && (
        <Pages
          page={page}
          pages={pages}
          onPage={setPage}
          label={`${page * data.perPage + 1}–${Math.min(data.total, (page + 1) * data.perPage)} de ${thousandsEs(data.total)}`}
        />
      )}
      {sel != null && (
        <AiRequestDetail
          id={sel}
          onClose={() => setSel(null)}
          onFact={(id) => {
            setSel(null);
            onOpenFact(id);
          }}
          onChanged={() => setOwn((x) => x + 1)}
        />
      )}
    </div>
  );
}

/** Cuántas consultas por hora hace lo de segundo plano (parejo, sin ráfagas). */
function PerHour({ value, onSave }: { value: number; onSave: (v: number) => Promise<unknown> }) {
  const [v, setV] = useState(String(value));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setV(String(value)), [value]);
  const n = Number(v);
  const ok = Number.isInteger(n) && n >= 1 && n <= 600;
  const commit = () => {
    if (!ok || n === value) return;
    setErr(null);
    onSave(n).catch((e) => setErr((e as Error).message));
  };
  return (
    <label className="ai-switch-row">
      <span className="col grow" style={{ gap: 2 }}>
        <b>Consultas por hora en segundo plano</b>
        <span className="faint" style={{ fontSize: 13 }}>
          {ok ? `Una cada ${Math.round(3600 / n)} s, unas ${(n * 24).toLocaleString("es-EC")} al día.` : "Entre 1 y 600."}{" "}
          {err ?? "Lo que pides tú no espera."}
        </span>
      </span>
      <input
        type="number"
        min={1}
        max={600}
        step={1}
        inputMode="numeric"
        className="field"
        style={{ width: 90, textAlign: "right" }}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        aria-invalid={!ok}
        data-testid="ai-per-hour"
      />
    </label>
  );
}
