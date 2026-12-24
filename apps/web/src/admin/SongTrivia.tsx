// «Trivia de esta canción» (canvas «Admin-EditorCancion»): se abre con
// «Preguntas» en la lista de canciones. Lo que tiene (preguntas, datos curiosos,
// emojis, letra contada), sus preguntas y datos para revisar aquí mismo, y qué
// pedirle a la IA (va primero en la cola).
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { usd } from "../lib/ai";
import { JOB, NO_TRIVIA, resumes, sumCost, useJobCost, type Job, type QueueStatus, type SongTrivia } from "../lib/aiQueue";
import { log } from "../lib/logger";
import { useQueue } from "./AiQueue";
import { FactsReview } from "./FactsReview";
import { TriviaBank } from "./TriviaBank";
import { Modal, send, TabPanels } from "./ui";

type Data = {
  song: { id: string; title: string; artist: string; album: string | null; year: number | null; cover: string | null };
  trivia: SongTrivia;
  emojis: string | null;
  retold: string | null;
  wikiTried: boolean;
  hasLyrics: boolean;
  artistKey: string;
};

type Tab = "q" | "f" | "ai";

export function SongTriviaModal({
  id,
  onClose,
  onArtist,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  /** «ver todo de …»: abre al artista. */
  onArtist?: (artist: string) => void;
  /** Algo cambió (para refrescar los chips de la lista). */
  onChanged?: () => void;
}) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("q");
  const [tick, setTick] = useState(0);
  const reload = () => {
    setTick((x) => x + 1);
    onChanged?.();
  };
  useEffect(() => {
    getJson<Data>(`/api/admin/trivia/song/${encodeURIComponent(id)}`)
      .then((r) => {
        setD(r);
        setFailed(false);
      })
      .catch((e) => {
        setFailed(true);
        log("error", "trivia: no se pudo leer la trivia de la canción", { id, error: String(e) });
      });
  }, [id, tick]);

  const t = d?.trivia ?? NO_TRIVIA;
  const s = d?.song;
  return (
    <Modal
      width={980}
      onClose={onClose}
      testId="song-trivia"
      title={
        <div className="row" style={{ gap: 14, alignItems: "center", minWidth: 0 }}>
          {s?.cover ? (
            <img src={s.cover} alt="" style={{ width: 56, height: 56, borderRadius: 14, objectFit: "cover", flex: "none" }} />
          ) : (
            <span className="fc-avatar" style={{ borderRadius: 14, width: 56, height: 56 }} aria-hidden="true">
              {(s?.title ?? "·").slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="col" style={{ gap: 0, minWidth: 0 }}>
            <span className="eyebrow">Trivia de esta canción</span>
            <b className="ellipsis" style={{ fontSize: 22, fontFamily: "var(--font-display)" }}>
              {s?.title ?? "…"}
            </b>
            {s && (
              <span className="muted ellipsis" style={{ fontSize: 13 }}>
                {[s.artist, s.album, s.year].filter(Boolean).join(" · ")}
                {onArtist && (
                  <>
                    {" · "}
                    <button type="button" className="link-btn" onClick={() => onArtist(s.artist)}>
                      ver todo de {s.artist}
                    </button>
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      }
    >
      <div className="col" style={{ gap: 16 }}>
        {failed && <div className="card err-card">No pudimos leer la trivia de esta canción. Mira el log para el detalle.</div>}
        <div className="ai-stats">
          <Stat label="Preguntas" value={String(t.questions)} note="en el banco" color="var(--brand)" />
          <Stat
            label="Datos curiosos"
            value={String(t.facts)}
            note={t.pending ? `${t.pending} por revisar` : t.facts ? "todos revisados" : d?.wikiTried ? "Wikipedia no tenía" : "sin buscar"}
            color={t.pending ? "var(--gold)" : "var(--brand-3)"}
          />
          <Stat
            label="Emojis"
            value={t.emoji ? d?.emojis || "Sí" : "No"}
            note={t.emoji ? "hechos con IA" : "falta"}
            color={t.emoji ? "var(--success)" : "var(--ink-muted)"}
          />
          <Stat
            label="Letra contada"
            value={t.retold ? "Sí" : "No"}
            note={t.retold ? "hecha con IA" : d?.hasLyrics ? "falta: tiene letra" : "necesita la letra"}
            color={t.retold ? "var(--success)" : "var(--ink-muted)"}
          />
        </div>
        <div className="tv-preview-tabs" role="tablist" aria-label="Partes" style={{ alignSelf: "flex-start" }}>
          {(
            [
              ["q", `Preguntas (${t.questions})`],
              ["f", `Datos curiosos (${t.facts})`],
              ["ai", "Generar con IA"],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <TabPanels
          tab={tab}
          panels={{
            q: () => <TriviaBank key={tick} song={id} />,
            f: () => <FactsReview song={id} onSearch={() => setTab("ai")} onChanged={reload} />,
            ai: () =>
              d && (
                <GenerateJobs
                  songId={id}
                  has={{ facts: d.wikiTried || t.facts > 0, emoji: t.emoji, retold: t.retold, artist: true }}
                  hasLyrics={d.hasLyrics}
                  onDone={reload}
                />
              ),
          }}
        />
      </div>
    </Modal>
  );
}

function Stat({ label, value, note, color }: { label: string; value: string; note: string; color: string }) {
  return (
    <div className="ai-stat" style={{ boxShadow: `inset 3px 0 0 ${color}` }}>
      <span className="faint">{label}</span>
      <b className="ellipsis" style={{ color }}>
        {value}
      </b>
      <span className="muted" style={{ fontSize: 12 }}>
        {note}
      </span>
    </div>
  );
}

const HINT: Record<Exclude<Job, "artist">, string> = {
  facts: "Busca en Wikipedia y la IA resume hasta 3, con la frase exacta que lo respalda.",
  emoji: "La IA cuenta el título con emojis (la respuesta ya la sabemos).",
  retold: "La IA cuenta una línea de la letra con otras palabras.",
};

/** «Generar con IA» de una canción: qué pedir, cuánto cuesta y cómo va en la cola. */
function GenerateJobs({
  songId,
  has,
  hasLyrics,
  onDone,
}: {
  songId: string;
  has: Record<Job, boolean>;
  hasLyrics: boolean;
  onDone: () => void;
}) {
  const cost = useJobCost();
  const [on, setOn] = useState<Record<string, boolean>>(() => ({ facts: !has.facts, emoji: !has.emoji, retold: !has.retold && hasLyrics }));
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const jobs = (["facts", "emoji", "retold"] as const).filter((j) => on[j] && (j !== "retold" || hasLyrics));
  const total = sumCost(cost, Object.fromEntries(jobs.map((j) => [j, 1])));
  const go = async () => {
    try {
      const r = await send<{ added: number }>("/api/admin/ai/queue", "POST", {
        songs: [songId],
        jobs,
        redo: jobs.filter((j) => has[j]),
      });
      setSent(true);
      setMsg(r.added ? null : { text: "Eso ya estaba en la cola." });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <span className="muted" style={{ fontSize: 14 }}>
        Elige qué armar con la IA para esta canción. Lo que ya tiene se puede rehacer.
      </span>
      {(["facts", "emoji", "retold"] as const).map((j) => {
        const off = j === "retold" && !hasLyrics;
        return (
          <label key={j} className={`job-row${off ? " off" : ""}`}>
            <input
              type="checkbox"
              checked={!!on[j] && !off}
              disabled={off}
              onChange={(e) => setOn({ ...on, [j]: e.target.checked })}
              data-testid={`job-${j}`}
            />
            <span className="col grow" style={{ gap: 2 }}>
              <b style={{ fontSize: 15 }}>{JOB[j].label}</b>
              <span className="faint" style={{ fontSize: 13 }}>
                {off ? "Necesita la letra de la canción." : HINT[j]}
              </span>
            </span>
            <span
              className="ai-tag"
              style={
                has[j]
                  ? { color: "var(--ink-muted)", background: "color-mix(in srgb, var(--ink) 7%, transparent)" }
                  : { color: "var(--gold)", background: "color-mix(in srgb, var(--gold) 14%, transparent)" }
              }
            >
              {has[j] ? "Ya tiene · rehacer" : "Falta"}
            </span>
            <span className="muted nowrap" style={{ width: 110, textAlign: "right", fontSize: 13 }}>
              ~{usd(cost?.[j] ?? null)}
            </span>
          </label>
        );
      })}
      <QueueBox
        keys={[songId]}
        sent={sent}
        idle={`${jobs.length} ${jobs.length === 1 ? "cosa" : "cosas"} · ~${usd(total)} · ${jobs.length} ${jobs.length === 1 ? "consulta" : "consultas"}`}
        onDone={onDone}
        action={
          <button type="button" className="btn btn-primary btn-sm" disabled={!jobs.length} onClick={go} data-testid="song-generate">
            Generar ahora
          </button>
        }
      />
      {msg && <span className={msg.err ? "err-text" : "muted"}>{msg.text}</span>}
    </div>
  );
}

/**
 * Cómo van en la cola las cosas de estas claves (canciones o «artist:…»):
 * antes de pedir, el resumen; después, «En la cola», «Trabajando…» y «Listo».
 */
export function QueueBox({
  keys,
  sent,
  idle,
  action,
  onDone,
}: {
  keys: string[];
  sent: boolean;
  idle: string;
  action: React.ReactNode;
  onDone: () => void;
}) {
  const q = useQueue(sent ? 2000 : 0);
  const mine = q?.items.filter((i) => i.mine && keys.includes(i.key)) ?? [];
  const inBatch = q?.batch.find((b) => keys.includes(b.key));
  const working =
    q?.current && keys.includes(q.current.key)
      ? q.current
      : inBatch && q
        ? (q.items.find((i) => i.key === inBatch.key && i.job === inBatch.job) ?? q.current)
        : null;
  const waiting = mine.filter((i) => i.id !== working?.id && !q?.batch.some((b) => b.key === i.key && b.job === i.job));
  const done = sent && q != null && !working && waiting.length === 0;
  const [notified, setNotified] = useState(false);
  useEffect(() => {
    if (done && !notified) {
      setNotified(true);
      onDone();
    }
    if (!done && notified) setNotified(false);
  }, [done]);
  const first = q?.items.findIndex((i) => keys.includes(i.key)) ?? -1;
  const title = !sent
    ? idle
    : working
      ? `Trabajando: ${working.what.charAt(0).toLowerCase() + working.what.slice(1)}${waiting.length ? ` (quedan ${waiting.length})` : ""}`
      : done
        ? "Listo"
        : first === 0
          ? "En la cola: va primera"
          : `En la cola: ${waiting.length} ${waiting.length === 1 ? "cosa" : "cosas"}`;
  const note = !sent
    ? "Va primero en la cola, antes de lo que arma la compu sola. Si Groq pide esperar, la cola se pausa y sigue sola."
    : done
      ? "Revisa lo nuevo en las pestañas de arriba. Los datos curiosos llegan «por revisar»."
      : queueNote(q);
  return (
    <div className={`queue-box${done ? " done" : ""}`} role="status" data-testid="queue-box">
      <span className="col grow" style={{ gap: 2, minWidth: 220 }}>
        <b style={{ fontSize: 15 }}>{title}</b>
        <span className="muted" style={{ fontSize: 13 }}>
          {note}
        </span>
        {working && <span className="queue-run" aria-hidden="true" />}
      </span>
      {!sent && action}
    </div>
  );
}

/** Por qué la cola no avanza (o que sí avanza). */
export function queueNote(q: QueueStatus | null): string {
  switch (q?.state) {
    case "paused":
      return "La cola está en pausa. Síguela en «Trivia e IA».";
    case "sing":
      return "Alguien está cantando: sigue cuando termine.";
    case "wait":
      return `${q.rate.wiki ? "Wikipedia" : "Groq"} pidió esperar un poco. ${resumes(q.rate)}`;
    case "day":
      return `Se acabó lo del día en Groq. ${resumes(q.rate)}`;
    case "off":
      return q.blocked ?? "La IA no está lista. Revisa «Trivia e IA».";
    default:
      return "Empieza en un momento. Se pausa sola si alguien empieza a cantar.";
  }
}
