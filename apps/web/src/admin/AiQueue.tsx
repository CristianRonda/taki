// «La cola de la IA» (canvas «Admin-Cola»), dentro de «Trivia e IA»: qué está
// haciendo, qué espera (lo tuyo primero, lo de segundo plano después), cuánto
// queda en Groq y cómo se cuidan los límites. Se refresca sola.
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { clock, JOB, type QueueItem, type QueueStatus, type Rate } from "../lib/aiQueue";
import { thousandsEs } from "../lib/ai";
import { log } from "../lib/logger";
import { send } from "./ui";

/** El estado de la cola, pedido cada `ms` (0: no se pide). */
export function useQueue(ms: number, tick = 0): QueueStatus | null {
  const [q, setQ] = useState<QueueStatus | null>(null);
  useEffect(() => {
    if (!ms) return;
    let alive = true;
    const load = () =>
      getJson<QueueStatus>("/api/admin/ai/queue")
        .then((r) => alive && setQ(r))
        .catch((e) => log("warn", "IA: no se pudo leer la cola", { error: String(e) }));
    load();
    const t = setInterval(load, ms);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [ms, tick]);
  return q;
}

const BANNER: Record<QueueStatus["state"], { color: string; title: string; note: string }> = {
  run: { color: "var(--brand-2)", title: "Trabajando", note: "" },
  wait: {
    color: "var(--gold)",
    title: "Groq pidió esperar",
    note: "Se llegó al límite de tokens por minuto. La cola entera espera y sigue sola; nada se perdió.",
  },
  day: {
    color: "var(--coral)",
    title: "Se acabó lo del día en Groq",
    note: "Groq pone un límite de consultas por día a cada modelo y lo renueva de a poco; el tope de gasto no lo cambia. Si eliges otro modelo, sigue al momento.",
  },
  sing: {
    color: "var(--ink-muted)",
    title: "En espera: alguien está cantando",
    note: "La compu se dedica al karaoke. La cola sigue cuando termine la canción.",
  },
  paused: { color: "var(--ink-muted)", title: "Pausada por ti", note: "No se manda nada a Groq hasta que la sigas." },
  off: { color: "var(--ink-muted)", title: "La IA no está lista", note: "" },
  empty: { color: "var(--success)", title: "Al día", note: "No falta nada por armar. Cuando agregues canciones, entran solas a la cola." },
};

export function AiQueue() {
  const [tick, setTick] = useState(0);
  const q = useQueue(3000, tick);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setMsg(null);
      setTick((x) => x + 1);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!q) return null;
  const b = BANNER[q.state];
  const left = q.mine + q.background;
  const wiki = q.state === "wait" && q.rate.wiki;
  const batchSongs = new Set(q.batch.map((b) => b.key)).size;
  const batchWhat = [...new Set(q.batch.map((b) => b.job))].map((j) => JOB[j].label.toLowerCase()).join(" y ");
  const note =
    q.state === "run"
      ? q.current
        ? (batchSongs > 1
            ? `Va por una tanda de ${batchSongs} canciones en una sola consulta: ${batchWhat}.`
            : `Va por «${q.current.title}»: ${q.current.what.charAt(0).toLowerCase() + q.current.what.slice(1)}.`) +
          (left > q.batch.length ? ` Siguen ${thousandsEs(left - Math.max(1, q.batch.length))}.` : "")
        : q.pace
          ? q.pace.reserve
            ? `Guardo ${q.pace.keep ? thousandsEs(q.pace.keep) + " consultas" : "una parte"} del día para lo que pidas tú. Lo automático sigue ${clock(q.pace.until)}.`
            : `Queda menos de la mitad del día en Groq: lo automático va al ritmo en que se renueva. La próxima ${clock(q.pace.until)}.`
          : "Empieza en un momento."
      : q.state === "off"
        ? (q.blocked ?? "Revisa la clave y el tope de gasto.")
        : wiki
          ? "Wikipedia no respondió o pidió ir más despacio. La cola entera espera y sigue sola; nada se perdió."
          : b.note;
  const base = wiki ? "Wikipedia pidió esperar" : b.title;
  const title = (q.state === "wait" || q.state === "day") && q.rate.waitUntil ? `${base} · sigue ${clock(q.rate.waitUntil)}` : base;
  const drop = (i: QueueItem) => act(() => send("/api/admin/ai/queue/drop", "POST", i.mine ? { id: i.id } : { key: i.key, job: i.job }));
  return (
    <section className="card col" style={{ gap: 16 }} aria-labelledby="ai-queue-title" data-testid="ai-queue">
      <div className="row" style={{ gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
        <b id="ai-queue-title" style={{ fontSize: 18 }}>
          La cola de la IA
        </b>
        <span className="muted" style={{ fontSize: 13, flex: "1 1 320px" }}>
          Todo lo que se le va a pedir a Groq espera aquí y sale de una en una. Lo que tú pides va primero; lo que arma la compu sola,
          después.
        </span>
      </div>
      <div className="queue-banner" style={{ "--qc": b.color } as React.CSSProperties} role="status" data-testid="ai-queue-state">
        <span className={`queue-dot${q.state === "run" ? " on" : ""}`} aria-hidden="true" />
        <span className="col grow" style={{ gap: 2, minWidth: 0 }}>
          <b style={{ fontSize: 17 }}>{title}</b>
          <span className="muted" style={{ fontSize: 14 }}>
            {note}
          </span>
        </span>
        {(q.state === "wait" || q.state === "day") && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => act(() => send("/api/admin/ai/queue/resume", "POST"))}
            title="Vuelve a preguntar ya. Si Groq sigue sin dejar, la cola espera de nuevo sola."
            data-testid="ai-queue-resume"
          >
            Intentar ahora
          </button>
        )}
        {q.state === "paused" ? (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => act(() => send("/api/admin/ai/queue/pause", "POST", { paused: false }))}
          >
            Seguir
          </button>
        ) : (
          q.state !== "empty" &&
          q.state !== "off" && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => act(() => send("/api/admin/ai/queue/pause", "POST", { paused: true }))}
            >
              Pausar
            </button>
          )
        )}
      </div>
      {msg && <span className="err-text">{msg}</span>}
      <div className="queue-grid">
        <div className="col" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 10, alignItems: "center" }}>
            <b className="grow" style={{ fontSize: 15 }}>
              En la cola · {thousandsEs(left)}
            </b>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => act(() => send("/api/admin/ai/settings", "PUT", { backgroundOn: !q.backgroundOn }))}
            >
              {q.backgroundOn ? "Apagar lo de segundo plano" : "Prender lo de segundo plano"}
            </button>
          </div>
          {q.items.length === 0 ? (
            <div className="muted queue-empty">La cola está vacía. Todo lo que se podía armar ya está hecho.</div>
          ) : (
            <ol className="queue-list">
              {q.items.map((i, n) => {
                const now =
                  (q.current?.key === i.key && q.current.job === i.job) || q.batch.some((b) => b.key === i.key && b.job === i.job);
                return (
                  <li key={`${i.key}-${i.job}-${i.id}`} className={now ? "now" : undefined}>
                    <span className="queue-n">{n + 1}</span>
                    <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
                      <b className="ellipsis" style={{ fontSize: 14 }}>
                        {i.title}
                        {i.artist && <span className="faint"> · {i.artist}</span>}
                      </b>
                      <span className="faint ellipsis" style={{ fontSize: 12 }}>
                        {i.what}
                        {i.redo ? " · rehacer" : ""}
                      </span>
                    </span>
                    <span
                      className="ai-tag"
                      style={
                        i.mine
                          ? { color: "var(--brand)", background: "color-mix(in srgb, var(--brand) 13%, transparent)" }
                          : { color: "var(--ink-muted)", background: "color-mix(in srgb, var(--ink) 7%, transparent)" }
                      }
                    >
                      {i.mine ? "La pediste tú" : "Segundo plano"}
                    </span>
                    <span className="faint nowrap" style={{ fontSize: 12, width: 64, textAlign: "right" }}>
                      {now ? "Ahora" : "Espera"}
                    </span>
                    <button
                      type="button"
                      className="st-btn"
                      disabled={busy || now}
                      onClick={() => drop(i)}
                      aria-label={`Quitar ${i.title} de la cola`}
                      data-tip={i.mine ? "Quitar de la cola" : "No armar esto"}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M6 6l12 12M18 6 6 18" />
                      </svg>
                    </button>
                  </li>
                );
              })}
              {q.background > q.items.filter((i) => !i.mine).length && (
                <li className="faint" style={{ fontSize: 13, justifyContent: "center" }}>
                  y {thousandsEs(q.background - q.items.filter((i) => !i.mine).length)} más de segundo plano
                </li>
              )}
            </ol>
          )}
        </div>
        <div className="col" style={{ gap: 18 }}>
          <Limits rate={q.rate} />
          <div className="col" style={{ gap: 8 }}>
            <b style={{ fontSize: 15 }}>Cómo cuida los límites</b>
            <ol className="queue-how">
              <li>Una consulta a la vez, nunca varias juntas.</li>
              <li>
                Emojis y letra contada van juntos, hasta 20 canciones por consulta; los datos curiosos de a 3. De Wikipedia solo se manda lo
                curioso (años, récords, premios…), elegido sin IA.
              </li>
              <li>
                Con menos de la mitad del día, lo automático gotea al ritmo en que Groq renueva, y el último 20 % queda para lo que pidas
                tú.
              </li>
              <li>Antes de cada una mira cuánto queda; si no alcanza, espera a que se renueve en vez de chocar.</li>
              <li>
                Si Groq igual pide esperar, <b>toda la cola espera</b> lo que diga: no salta a la siguiente canción ni gasta consultas en
                fallar.
              </li>
              <li>Si se acaba lo del día, sigue mañana sola. Nunca mientras alguien canta, y nunca pasa del tope de gasto.</li>
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

function Limits({ rate }: { rate: Rate }) {
  const rows = [
    { label: "Tokens este minuto", limit: rate.tokLimit, left: rate.tokLeft, reset: rate.tokResetS, day: false },
    { label: "Consultas hoy", limit: rate.reqLimit, left: rate.reqLeft, reset: rate.reqResetS, day: true },
  ].filter((r) => r.limit != null);
  const known = rows.some((r) => r.limit != null);
  return (
    <div className="col" style={{ gap: 12 }}>
      <b style={{ fontSize: 15 }}>Lo que queda en Groq</b>
      {!known && (
        <span className="muted" style={{ fontSize: 13 }}>
          Todavía no sabemos: Groq lo dice en la primera respuesta.
        </span>
      )}
      {known &&
        rows.map((r) => {
          const pct = r.limit && r.left != null ? Math.round((r.left / r.limit) * 100) : 0;
          const color = pct < 15 ? "var(--coral)" : pct < 40 ? "var(--gold)" : "var(--success)";
          return (
            <div key={r.label} className="col" style={{ gap: 5 }}>
              <div className="row" style={{ justifyContent: "space-between", fontSize: 13 }}>
                <span className="muted">{r.label}</span>
                <b>{r.limit != null && r.left != null ? `quedan ${thousandsEs(r.left)} de ${thousandsEs(r.limit)}` : "—"}</b>
              </div>
              <span className="ai-bar" style={{ background: "color-mix(in srgb, var(--ink) 8%, transparent)" }}>
                <span style={{ display: "block", height: "100%", width: `${pct}%`, borderRadius: 999, background: color }} />
              </span>
              <span className="faint" style={{ fontSize: 12 }}>
                {r.reset == null ? "" : resetText(r.reset, r.day)}
              </span>
            </div>
          );
        })}
      {known && (
        <span className="faint" style={{ fontSize: 12, lineHeight: "18px" }}>
          Groq lo dice en cada respuesta. Dependen de tu plan y del modelo.
        </span>
      )}
    </div>
  );
}

function resetText(s: number, day: boolean): string {
  if (s <= 0) return "libre";
  if (s < 90) return `se renueva en ${Math.ceil(s)} s`;
  const at = new Date(Date.now() + s * 1000);
  const hm = at.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  return day && s > 3600 ? `se renueva poco a poco (todo a las ${hm})` : `se renueva a las ${hm}`;
}
