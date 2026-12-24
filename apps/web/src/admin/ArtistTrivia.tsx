// «Trivia de un artista» (canvas «Admin-Artista»): cuánto de lo suyo tiene
// trivia, los datos curiosos de su página en Wikipedia y sus canciones, para
// completar con la IA las que les falta algo.
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { usd } from "../lib/ai";
import { NO_TRIVIA, sumCost, triviaChips, useJobCost, type SongTrivia } from "../lib/aiQueue";
import { log } from "../lib/logger";
import { Icon } from "../ui/bits";
import { FactsReview } from "./FactsReview";
import { QueueBox } from "./SongTrivia";
import { Modal, send } from "./ui";

type ArtistSong = { id: string; title: string; album: string | null; year: number | null; hasLyrics: boolean; trivia: SongTrivia };
type Data = {
  name: string;
  key: string;
  songs: ArtistSong[];
  lookedUp: boolean;
  facts: { pending: number; ok: number; no: number };
};

const QUESTION = "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V15M12 19h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z";

/** Lo que le falta a una canción (para «Elegir las que les falta algo» y el costo). */
function missing(s: ArtistSong) {
  const t = s.trivia ?? NO_TRIVIA;
  return { facts: t.facts === 0, emoji: !t.emoji, retold: !t.retold && s.hasLyrics };
}

export function ArtistTriviaModal({
  name,
  onClose,
  onSong,
  onChanged,
}: {
  name: string;
  onClose: () => void;
  /** «Preguntas» de una de sus canciones. */
  onSong: (id: string) => void;
  onChanged?: () => void;
}) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const cost = useJobCost();
  const reload = () => {
    setTick((x) => x + 1);
    onChanged?.();
  };
  useEffect(() => {
    getJson<Data>(`/api/admin/trivia/artist?${new URLSearchParams({ name })}`)
      .then((r) => {
        setD(r);
        setFailed(false);
      })
      .catch((e) => {
        setFailed(true);
        log("error", "trivia: no se pudo leer la trivia del artista", { name, error: String(e) });
      });
  }, [name, tick]);

  const songs = d?.songs ?? [];
  const n = songs.length;
  const withQ = songs.filter((s) => s.trivia.questions > 0).length;
  const withF = songs.filter((s) => s.trivia.facts > 0).length;
  const withAi = songs.filter((s) => s.trivia.emoji && (s.trivia.retold || !s.hasLyrics)).length;
  const artistFacts = d ? d.facts.pending + d.facts.ok : 0;
  const picked = songs.filter((s) => sel.has(s.id));
  const need = { facts: 0, emoji: 0, retold: 0 };
  for (const s of picked) {
    const m = missing(s);
    need.facts += +m.facts;
    need.emoji += +m.emoji;
    need.retold += +m.retold;
  }
  const asks = need.facts + need.emoji + need.retold;
  const total = sumCost(cost, need);

  const queue = async (body: object, done: string) => {
    try {
      const r = await send<{ added: number }>("/api/admin/ai/queue", "POST", body);
      setSent(true);
      setMsg({ text: r.added ? done : "Eso ya estaba en la cola." });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const years = songs.map((s) => s.year).filter((y): y is number => !!y);
  const albums = new Set(songs.map((s) => s.album).filter(Boolean)).size;

  return (
    <Modal
      width={1000}
      onClose={onClose}
      testId="artist-trivia"
      title={
        <div className="row" style={{ gap: 14, alignItems: "center", minWidth: 0 }}>
          <span className="fc-avatar" style={{ width: 56, height: 56 }} aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <div className="col" style={{ gap: 0, minWidth: 0 }}>
            <span className="eyebrow">Trivia del artista</span>
            <b className="ellipsis" style={{ fontSize: 22, fontFamily: "var(--font-display)" }}>
              {name}
            </b>
            <span className="muted ellipsis" style={{ fontSize: 13 }}>
              {[
                `${n} ${n === 1 ? "canción" : "canciones"}`,
                albums ? `${albums} ${albums === 1 ? "disco" : "discos"}` : null,
                years.length
                  ? Math.min(...years) === Math.max(...years)
                    ? Math.min(...years)
                    : `${Math.min(...years)}–${Math.max(...years)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>
      }
    >
      <div className="col" style={{ gap: 18 }}>
        {failed && <div className="card err-card">No pudimos leer la trivia de este artista. Mira el log para el detalle.</div>}
        <div className="ai-stats">
          <Progress label="Con preguntas" have={withQ} of={n} color="var(--brand)" />
          <Progress label="Con datos curiosos" have={withF} of={n} color="var(--brand-3)" />
          <Progress label="Con emojis y letra contada" have={withAi} of={n} color="var(--success)" />
          <div className="ai-stat" style={{ gap: 6 }}>
            <span className="faint">Datos del artista</span>
            <b>{d && !d.lookedUp ? "Sin buscar" : String(artistFacts)}</b>
            <span className="muted" style={{ fontSize: 12 }}>
              {d?.facts.pending
                ? `${d.facts.pending} por revisar`
                : d?.lookedUp
                  ? artistFacts
                    ? "todos revisados"
                    : "Wikipedia no tenía"
                  : "en Wikipedia"}
            </span>
          </div>
        </div>

        <section className="col" style={{ gap: 10 }} aria-labelledby="artist-facts">
          <div className="row" style={{ gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div className="col grow" style={{ gap: 2, minWidth: 260 }}>
              <b id="artist-facts" style={{ fontSize: 16 }}>
                Datos curiosos de {name}
              </b>
              <span className="muted" style={{ fontSize: 13 }}>
                De su página en Wikipedia. Salen en la respuesta de cualquier canción suya que no tenga dato propio, y como «¿Verdadero o
                falso?».
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                queue(
                  { artists: [name], redo: d?.lookedUp ? ["artist"] : [] },
                  d?.lookedUp ? `Se buscan de nuevo los datos de ${name}.` : `Se buscan los datos de ${name}.`,
                )
              }
              data-testid="artist-refetch"
            >
              {d?.lookedUp ? "Buscar de nuevo" : "Buscar en Wikipedia"}
            </button>
          </div>
          {d && (
            <FactsReview
              key={tick}
              song={d.key}
              onSearch={() => queue({ artists: [name], redo: d.lookedUp ? ["artist"] : [] }, `Se buscan los datos de ${name}.`)}
              onChanged={reload}
            />
          )}
        </section>

        <section className="col" style={{ gap: 10 }} aria-labelledby="artist-songs">
          <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <b id="artist-songs" className="grow" style={{ fontSize: 16 }}>
              Sus canciones
            </b>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSel(new Set(songs.filter((s) => Object.values(missing(s)).some(Boolean)).map((s) => s.id)))}
            >
              Elegir las que les falta algo
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!asks}
              onClick={() =>
                queue(
                  { songs: picked.map((s) => s.id) },
                  `${picked.length} ${picked.length === 1 ? "canción va" : "canciones van"} primero en la cola de la IA.`,
                )
              }
              data-testid="artist-complete"
            >
              Completar con IA ({picked.length}){asks ? ` · ~${usd(total)}` : ""}
            </button>
          </div>
          <ul className="artist-songs">
            {songs.map((s) => (
              <li key={s.id} className={sel.has(s.id) ? "selected" : undefined}>
                <input
                  type="checkbox"
                  className="st-sel"
                  checked={sel.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(sel);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    setSel(next);
                  }}
                  aria-label={`Elegir ${s.title}`}
                />
                <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
                  <b className="ellipsis" style={{ fontSize: 14 }}>
                    {s.title}
                  </b>
                  <span className="faint ellipsis" style={{ fontSize: 12 }}>
                    {[s.album, s.year].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
                <span className="st-trivia" style={{ justifyContent: "flex-end" }}>
                  {triviaChips(s.trivia).map((c) => (
                    <span
                      key={c.label}
                      className="st-chip"
                      title={c.tip}
                      style={{ color: c.color, background: `color-mix(in srgb, ${c.color} 13%, transparent)` }}
                    >
                      <Icon d={c.icon} size={13} />
                      {c.label}
                    </span>
                  ))}
                </span>
                <button type="button" className="st-pill" onClick={() => onSong(s.id)} aria-label={`Preguntas de ${s.title}`}>
                  <Icon d={QUESTION} size={14} />
                  Preguntas
                </button>
              </li>
            ))}
          </ul>
          {sent && <QueueBox keys={[...songs.map((s) => s.id), d?.key ?? ""]} sent={sent} idle="" action={null} onDone={reload} />}
          {msg && <span className={msg.err ? "err-text" : "muted"}>{msg.text}</span>}
        </section>
      </div>
    </Modal>
  );
}

function Progress({ label, have, of, color }: { label: string; have: number; of: number; color: string }) {
  const pct = of ? Math.round((have / of) * 100) : 0;
  return (
    <div className="ai-stat" style={{ gap: 6 }}>
      <span className="faint">{label}</span>
      <b>
        {have} de {of}
      </b>
      <span className="ai-bar">
        <span style={{ width: `${pct}%`, background: color }} />
      </span>
    </div>
  );
}
