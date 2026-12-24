// Pantallas de espera de la TV, una por modo (canvas «Taki · Pantallas de espera»).
// Todo se mueve con transform y opacidad para que una TV vieja aguante; con
// «reducir movimiento» quedan quietas y la información sigue igual de clara.
import type { PlayedSong, QueueItem, RoomView } from "@taki/protocol";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useNow, type Taki } from "../../lib/useTaki";
import { Avatar } from "../../ui/bits";
import { Board } from "../teams/Board";
import { useWaitMusic, type WaitTrack } from "./useWaitMusic";
import "./waits.css";
import { inRoom } from "../../lib/night";

const qrSrc = (data: string) => `/api/qr?data=${encodeURIComponent(data)}`;
const PALETTE = ["var(--brand)", "var(--brand-2)", "var(--lime)", "var(--gold)", "var(--brand-3)", "var(--coral)"];

function MusicChip({ track, chorus = false }: { track: WaitTrack | null; chorus?: boolean }) {
  if (!track) return null;
  return (
    <div className="g wt-music" data-testid="wait-music">
      <span className="wt-eq" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>
        Suena bajito: {chorus ? "el coro de " : ""}
        <b>{track.title}</b> · sin voz
      </span>
    </div>
  );
}

function JoinQr({ t, title, sub, size = 96, style }: { t: Taki; title: string; sub?: string; size?: number; style?: CSSProperties }) {
  const url = t.info?.joinUrl ?? "";
  if (!url) return null;
  return (
    <div className="g wt-qr" style={style}>
      <img src={qrSrc(url)} alt="Código QR para entrar" width={size} height={size} />
      <div className="wt-qr-text">
        <b>{title}</b>
        <span>{sub ?? url.replace(/^https?:\/\//, "")}</span>
      </div>
    </div>
  );
}

function stageText(it: QueueItem | undefined): { label: string; pct: number | null; step: number } {
  const s = it?.status;
  if (!s || s.state !== "preparing") return { label: s?.state === "ready" ? "Lista para cantar" : "En la fila", pct: null, step: 3 };
  const map = {
    metadata: ["Buscando la canción", 1],
    download: ["Bajando la canción", 1],
    lyrics: ["Buscando la letra", 2],
    instrumental: ["Separando la voz", 2],
    melody: ["Sacando la melodía", 3],
  } as const;
  const [label, step] = map[s.stage];
  return { label, pct: s.stage === "download" ? s.pct : null, step };
}

const nameOf = (room: RoomView, id: string) => room.players.find((p) => p.id === id);

function Singers({ room, ids, sep = " y " }: { room: RoomView; ids: string[]; sep?: string }) {
  return (
    <>
      {ids.map((id, i) => {
        const p = nameOf(room, id);
        return (
          <span key={id}>
            {i > 0 && <span className="wt-muted">{sep}</span>}
            <span style={{ color: p?.color }}>{p?.name ?? "Alguien"}</span>
          </span>
        );
      })}
    </>
  );
}

/* ───────────── Modo libre: vinilo o ecualizador, al azar en cada espera ───────────── */
// También antes de empezar la noche (en libre y en batalla): con el código, quién
// está, la cola y el botón para empezar, lo que antes daba el lobby.

export function FreeWait({ t, room }: { t: Taki; room: RoomView }) {
  const [style] = useState(() => (Math.random() < 0.5 ? "vinyl" : "eq"));
  const prep = room.started ? (room.queue.find((q) => q.status.state === "preparing") ?? room.queue[0]) : room.queue[0];
  const others = room.queue.filter((q) => q.id !== prep?.id).map((q) => q.song.id);
  // Antes de empezar suena la primera de la fila; ya empezada, otra (no la que se prepara).
  const track = useWaitMusic(
    room.started ? { prefer: others, not: prep ? [prep.song.id] : [] } : { prefer: room.queue.map((q) => q.song.id) },
  );
  const P = { t, room, prep, track };
  return style === "vinyl" ? <Vinyl {...P} /> : <Equalizer {...P} />;
}

type FreeProps = { t: Taki; room: RoomView; prep?: QueueItem; track: WaitTrack | null };

function ModePill({ room }: { room: RoomView }) {
  const battle = room.settings.mode === "battle";
  return <span className={`g wt-pill ${battle ? "gold" : ""}`}>{battle ? "Batalla a dúo" : "Modo libre"}</span>;
}

function RoomCode({ room }: { room: RoomView }) {
  return (
    <span className="wt-muted">
      Código de la sala{" "}
      <b className="disp wt-code" data-testid="room-code">
        {room.code}
      </b>
    </span>
  );
}

function Players({ room }: { room: RoomView }) {
  return (
    <div className="wt-players" data-testid="players">
      {inRoom(room).length === 0 && <span className="wt-muted">Todavía no hay nadie. ¡Escanea el código!</span>}
      {inRoom(room).map((p) => (
        <span key={p.id} className={`g wt-player ${p.connected ? "" : "off"}`}>
          <i style={{ background: p.color }} />
          {p.name}
        </span>
      ))}
    </div>
  );
}

function queueStatus(it: QueueItem) {
  const s = it.status;
  if (s.state === "ready") return "Lista";
  if (s.state === "failed") return "No se pudo";
  return stageText(it).label + (s.stage === "download" ? ` ${s.pct} %` : "…");
}

function QueueBox({ room, items, title, compact = false }: { room: RoomView; items: QueueItem[]; title: string; compact?: boolean }) {
  return (
    <div className={`g wt-queue ${compact ? "compact" : ""}`} data-testid="queue">
      <span className="wt-queue-title">{title}</span>
      {items.length === 0 && <span className="wt-muted">Pega un link de YouTube desde tu celular para agregar canciones.</span>}
      {items.slice(0, compact ? 3 : 4).map((q) => {
        const p = nameOf(room, q.singers[0]);
        return (
          <div key={q.id} className="wt-queue-row">
            <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={30} />
            <b className="ellipsis">{q.song.title}</b>
            <span className="wt-muted">{room.started ? p?.name : queueStatus(q)}</span>
          </div>
        );
      })}
      {items.length > (compact ? 3 : 4) && <span className="wt-muted">y {items.length - (compact ? 3 : 4)} más</span>}
    </div>
  );
}

/** Antes de empezar: quién empieza la noche (o el botón para empezar desde la TV). */
function StartBar({ t, room }: { t: Taki; room: RoomView }) {
  if (room.started) return null;
  return (
    <div className="wt-start">
      <span className="wt-muted">El anfitrión empieza la noche desde su celular.</span>
      <button className="btn" onClick={() => t.client.send({ type: "startNight" })} disabled={room.queue.length === 0}>
        Empezar desde la TV
      </button>
    </div>
  );
}

/** Si nadie manda la noche: el QR para ser anfitrión. */
function HostQr({ t, room, style }: { t: Taki; room: RoomView; style?: CSSProperties }) {
  const joinUrl = t.info?.joinUrl ?? "";
  const hostUrl = t.hostToken ? `${joinUrl}&host=${t.hostToken}` : "";
  if (!hostUrl || room.hostId) return null;
  return (
    <div className="g wt-qr" style={style}>
      <img src={qrSrc(hostUrl)} alt="Código QR de anfitrión" width={76} height={76} data-testid="host-qr" data-url={hostUrl} />
      <div className="wt-qr-text">
        <b>¿Quién es el anfitrión?</b>
        <span>Escanea para manejar la noche desde tu celular</span>
      </div>
    </div>
  );
}

function Vinyl({ t, room, prep, track }: FreeProps) {
  const st = stageText(prep);
  const pre = !room.started;
  const preparing = prep?.status.state === "preparing";
  const after = pre ? room.queue : room.queue.filter((q) => q.id !== prep?.id);
  return (
    <Board testId="wait-vinyl" orbs={false}>
      <div className="wt-bg wt-bg-vinyl" aria-hidden="true" />
      <div className="wt-vinyl" aria-hidden="true">
        <div className="wt-disc">
          <div className="wt-label">
            <span className="disp">taki</span>
          </div>
        </div>
        <div className="wt-sheen" />
        <div className="wt-pivot" />
        <div className="wt-arm">
          <div className="wt-head" />
        </div>
        {[0, 1, 2, 3].map((i) => (
          <svg
            key={i}
            className="wt-note"
            viewBox="0 0 24 24"
            width={26 + (i % 2) * 10}
            style={{ left: 300 + i * 22, top: 120 + (i % 2) * 40, animationDelay: `${i}s`, color: PALETTE[i] }}
          >
            <path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" strokeWidth="2" />
            <circle cx="6" cy="18" r="3" fill="currentColor" />
            <circle cx="17" cy="16" r="3" fill="currentColor" />
          </svg>
        ))}
      </div>
      <div className="wt-top">
        <ModePill room={room} />
        <RoomCode room={room} />
      </div>
      <div className={`wt-vinyl-info ${pre ? "pre" : ""}`}>
        <span className="wt-kicker">{pre ? "Todavía no empieza la noche" : prep ? "Se está preparando" : "La cola está vacía"}</span>
        <h1 className="disp wt-h1">
          {pre ? (prep ? "¡Ya casi!" : "Agrega la primera canción") : (prep?.song.title ?? "Agrega la próxima canción")}
        </h1>
        {!pre && prep && (
          <span className="wt-sub">
            {prep.song.artist} · la canta <Singers room={room} ids={prep.singers} />
          </span>
        )}
        {!prep && <span className="wt-sub">Pega un link de YouTube o búscala desde tu celular.</span>}
        {!pre && preparing && (
          <div className="wt-progress">
            <div className="wt-progress-head">
              <span>{st.label}</span>
              {st.pct != null && <b>{st.pct} %</b>}
            </div>
            <div className="wt-track">
              <div className="wt-fill shimmer" style={{ width: `${st.pct ?? 33 * st.step}%` }} />
            </div>
          </div>
        )}
        {pre && <Players room={room} />}
        {(pre || after.length > 0) && (
          <QueueBox
            room={room}
            items={after}
            title={pre ? `En la fila (${after.length})` : `Después, en la fila (${after.length})`}
            compact={pre}
          />
        )}
        <StartBar t={t} room={room} />
      </div>
      <HostQr t={t} room={room} style={{ right: 40, bottom: 256 }} />
      <JoinQr t={t} title="Escanea para unirte" style={{ right: 40, bottom: 136 }} />
      <MusicChip track={track} />
    </Board>
  );
}

function Equalizer({ t, room, prep, track }: FreeProps) {
  const st = stageText(prep);
  const pre = !room.started;
  const bars = useMemo(
    () =>
      Array.from({ length: 48 }, (_, i) => {
        const p = i / 47;
        const h = 120 + Math.round(200 * Math.sin(Math.PI * p) * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7))));
        const tone = Math.abs(p - 0.5) < 0.12 ? "mid" : p < 0.5 ? "a" : "b";
        return { h, tone, dur: 1.1 + (i % 5) * 0.17, delay: -(i * 0.09) };
      }),
    [],
  );
  const left = room.queue.length;
  return (
    <Board testId="wait-eq" orbs={false}>
      <div className="wt-bg wt-bg-eq" aria-hidden="true" />
      <div className="wt-bars" aria-hidden="true">
        {bars.map((b, i) => (
          <span
            key={i}
            className={`wt-bar ${b.tone}`}
            style={{ height: b.h, animationDuration: `${b.dur}s`, animationDelay: `${b.delay}s` }}
          />
        ))}
      </div>
      <div className="wt-bars-fade" aria-hidden="true" />
      <div className="wt-top">
        <ModePill room={room} />
        {pre ? (
          <RoomCode room={room} />
        ) : (
          <span className="wt-muted">
            {left === 0 ? (
              "La cola está vacía"
            ) : left === 1 ? (
              <>
                Queda <b className="wt-ink">1</b> canción en la fila
              </>
            ) : (
              <>
                Faltan <b className="wt-ink">{left}</b> canciones en la fila
              </>
            )}
          </span>
        )}
      </div>
      <div className={`wt-eq-info ${pre ? "pre" : ""}`}>
        <span className="wt-kicker">
          {pre ? "Todavía no empieza la noche" : !prep ? "La pista está libre" : prep.singers.length > 1 ? "Siguen" : "Sigue"}
        </span>
        <h1 className={`disp wt-h1 ${pre ? "" : "big"}`}>
          {prep ? <Singers room={room} ids={prep.singers} /> : pre ? "¿Quién empieza?" : "¿Quién sigue?"}
        </h1>
        {prep && (
          <span className="wt-sub">
            {prep.battle ? "Batalla" : prep.singers.length > 1 ? "Dúo" : "Solo"} · <b className="wt-ink">{prep.song.title}</b> ·{" "}
            {prep.song.artist}
          </span>
        )}
        {pre ? (
          <>
            <Players room={room} />
            <QueueBox room={room} items={room.queue} title={`En la fila (${room.queue.length})`} compact />
            <StartBar t={t} room={room} />
          </>
        ) : (
          <div className="g wt-stage">
            <span className="wt-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {prep ? (
              <>
                {st.label}
                <span className="wt-muted">· paso {st.step} de 3</span>
                <span className="wt-mini">
                  <span style={{ width: `${st.pct ?? 33 * st.step}%` }} />
                </span>
              </>
            ) : (
              "Agrega una canción desde tu celular"
            )}
          </div>
        )}
      </div>
      <HostQr t={t} room={room} style={{ left: 40, top: 100 }} />
      <JoinQr t={t} title="Escanea para unirte" size={72} style={{ right: 40, top: 28 }} />
      <MusicChip track={track} />
    </Board>
  );
}

/* ───────────── Batalla: reflectores mientras se vota ───────────── */

export function BattleVoteWait({ room, h, votesClose, offset }: { room: RoomView; h: PlayedSong; votesClose: number; offset: number }) {
  const now = useNow(250) + offset;
  const track = useWaitMusic({ prefer: [h.song.id], chorus: true, volume: 0.2 });
  const voters = room.players.filter((p) => p.connected && !h.singers.includes(p.id));
  const voted = voters.filter((p) => room.voted.includes(p.id)).length;
  const left = Math.max(0, Math.ceil((votesClose - now) / 1000));
  // El anillo se vacía desde lo que faltaba al entrar a esta pantalla.
  const [total] = useState(() => Math.max(1, left));
  const frac = Math.min(1, left / total);
  const next = room.queue.find((q) => q.battle);
  const [a, b] = h.singers.map((id) => nameOf(room, id));
  const battles = room.history.filter((x) => x.battle).length;
  return (
    <Board testId="wait-spotlights" orbs={false}>
      <div className="wt-bg wt-bg-battle" aria-hidden="true" />
      <div className="wt-beam left" aria-hidden="true">
        <div />
      </div>
      <div className="wt-beam right" aria-hidden="true">
        <div />
      </div>
      <div className="wt-floor" aria-hidden="true" />
      <div className="wt-top">
        <span className="g wt-pill gold">La Noche · batalla {battles}</span>
      </div>
      <div className="g wt-timer">
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <circle cx="11" cy="11" r="9" fill="none" stroke="var(--line)" strokeWidth="3" />
          <circle
            cx="11"
            cy="11"
            r="9"
            fill="none"
            stroke="var(--gold)"
            strokeWidth="3"
            strokeDasharray="56.5"
            strokeDashoffset={56.5 * (1 - frac)}
            transform="rotate(-90 11 11)"
          />
        </svg>
        La votación cierra en <b className="disp">{left} s</b>
      </div>
      <div className="wt-versus">
        {[a, b].map((p, i) => (
          <div key={i} className="wt-fighter" style={{ order: i * 2 }}>
            <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={150} />
            <b className="disp" style={{ color: p?.color }}>
              {p?.name ?? "Alguien"}
            </b>
          </div>
        ))}
        <span className="disp wt-vs">VS</span>
      </div>
      <div className="wt-votes">
        <h1 className="disp">Esperando los votos</h1>
        <div className="wt-vote-row">
          {voters.map((p, i) => (
            <span key={p.id} className={`wt-vote ${room.voted.includes(p.id) ? "on" : ""}`} style={{ animationDelay: `${i * 0.3}s` }} />
          ))}
          <span className="wt-sub">
            <b className="wt-ink">
              {voted} de {voters.length}
            </b>{" "}
            votaron
          </span>
        </div>
        <span className="wt-muted">
          Vota en tu celular
          {next && (
            <>
              {" "}
              · después: <Singers room={room} ids={next.singers} sep=" vs " />
            </>
          )}
        </span>
      </div>
      <MusicChip track={track} chorus />
    </Board>
  );
}

/* ───────────── Batalla: marquesina entre batallas ───────────── */

export function BattleNextWait({
  t,
  room,
  it,
  deadline,
  offset,
}: {
  t: Taki;
  room: RoomView;
  it: QueueItem;
  deadline: number;
  offset: number;
}) {
  const now = useNow(200) + offset;
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  const track = useWaitMusic({ prefer: [it.song.id], chorus: true });
  const bulbs = useMemo(() => {
    const W = 840,
      H = 400,
      m = 18,
      pts: [number, number][] = [];
    const nx = 18,
      ny = 8;
    for (let i = 0; i < nx; i++) pts.push([m + ((W - 2 * m) * i) / (nx - 1), m]);
    for (let j = 1; j < ny; j++) pts.push([W - m, m + ((H - 2 * m) * j) / (ny - 1)]);
    for (let i = nx - 2; i >= 0; i--) pts.push([m + ((W - 2 * m) * i) / (nx - 1), H - m]);
    for (let j = ny - 2; j >= 1; j--) pts.push([m, m + ((H - 2 * m) * j) / (ny - 1)]);
    return pts;
  }, []);
  // Así va la noche: batallas ganadas por cada uno.
  const wins = useMemo(() => {
    const w = new Map<string, number>();
    for (const h of room.history) {
      if (!h.battle || h.scores.length !== 2) continue;
      const [x, y] = h.scores;
      const k = (s: typeof x) => (s.voice?.points ?? 0) + (s.public ?? 0) * 1000;
      const win = k(x) >= k(y) ? x : y;
      w.set(win.player, (w.get(win.player) ?? 0) + 1);
    }
    return [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [room.history]);
  const n = room.history.filter((h) => h.battle).length + 1;
  const [a, b] = it.singers.map((id) => nameOf(room, id));
  return (
    <Board testId="wait-marquee" orbs={false}>
      <div className="wt-bg wt-bg-marquee" aria-hidden="true" />
      <div className="wt-top">
        <span className="g wt-pill gold">La Noche · sigue la batalla {n}</span>
      </div>
      {wins.length > 0 && (
        <div className="g wt-tally">
          <span>Así va la noche</span>
          {wins.map(([id, w]) => {
            const p = nameOf(room, id);
            return (
              <span key={id}>
                <b style={{ color: p?.color }}>{p?.name}</b> {w}
              </span>
            );
          })}
        </div>
      )}
      <div className="wt-marquee">
        {bulbs.map(([x, y], k) => (
          <span key={k} className="wt-bulb" aria-hidden="true" style={{ left: x - 6, top: y - 6, animationDelay: `${-(k % 3) * 0.3}s` }} />
        ))}
        <div className="wt-marquee-body">
          <div className="wt-marquee-text">
            <span className="wt-kicker gold">Próxima batalla</span>
            <h1 className="disp">
              <span style={{ color: a?.color }}>{a?.name ?? "Alguien"}</span>
              <br />
              <span className="wt-vs-word">vs </span>
              <span style={{ color: b?.color }}>{b?.name ?? "Alguien"}</span>
            </h1>
            <span className="wt-sub">
              «{it.song.title}» · {it.song.artist}
            </span>
          </div>
          <div className="wt-count">
            <div className="wt-count-box">
              <span key={left} className="disp">
                {left}
              </span>
            </div>
            <span className="wt-muted">{left === 1 ? "segundo para empezar" : "segundos para empezar"}</span>
          </div>
        </div>
      </div>
      <JoinQr t={t} title="¿Quieres retar a alguien?" sub="Escanea y pide tu batalla" size={76} style={{ right: 40, bottom: 32 }} />
      <MusicChip track={track} chorus />
    </Board>
  );
}

/* ───────────── Trivia: signos flotando o ruleta con datos, al azar ───────────── */

export function TriviaWaitArt({ t, children, chips }: { t: Taki; children: ReactNode; chips?: ReactNode }) {
  const [style] = useState(() => (Math.random() < 0.5 ? "signs" : "wheel"));
  const track = useWaitMusic({});
  return style === "signs" ? (
    <Signs t={t} track={track} chips={chips}>
      {children}
    </Signs>
  ) : (
    <Wheel t={t} track={track} chips={chips}>
      {children}
    </Wheel>
  );
}

const XS = [40, 1180, 150, 1060, 230, 960, 80, 1120, 190, 1010, 120, 1200, 260, 930, 60, 1100];

function Signs({ t, track, children, chips }: { t: Taki; track: WaitTrack | null; children: ReactNode; chips?: ReactNode }) {
  return (
    <Board testId="wait-signs" orbs={false}>
      <div className="wt-bg wt-bg-signs" aria-hidden="true" />
      <div aria-hidden="true">
        {XS.map((x, i) => {
          const cover = i % 3 === 2;
          const sz = cover ? 70 + (i % 4) * 12 : 50 + (i % 5) * 16;
          const dur = 13 + (i % 5) * 2.5;
          const st: CSSProperties = {
            left: x,
            top: 180 + ((i * 53) % 360),
            animationDuration: `${dur}s`,
            animationDelay: `${(-(i * 2.3) % dur).toFixed(1)}s`,
            ["--c" as string]: PALETTE[i % 6],
          };
          return cover ? (
            <span key={i} className="wt-float cover" style={{ ...st, width: sz, height: sz }} />
          ) : (
            <span key={i} className="wt-float disp" style={{ ...st, fontSize: sz }}>
              ?
            </span>
          );
        })}
      </div>
      <div className="g wt-card" data-testid="tv-trivia-setup">
        {children}
        {chips && <div className="wt-chips">{chips}</div>}
      </div>
      <JoinQr t={t} title="Escanea para jugar" size={76} style={{ right: 40, bottom: 100 }} />
      <MusicChip track={track} />
    </Board>
  );
}

const KINDS = ["Intro", "Letra", "Año", "Voz", "Portada", "V o F"];

function Wheel({ t, track, children, chips }: { t: Taki; track: WaitTrack | null; children: ReactNode; chips?: ReactNode }) {
  const [facts, setFacts] = useState<string[]>([]);
  const [i, setI] = useState(0);
  useEffect(() => {
    fetch("/api/wait-facts")
      .then((r) => r.json())
      .then((d: { facts: string[] }) => setFacts(d.facts ?? []))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (facts.length < 2) return;
    const id = setInterval(() => setI((x) => (x + 1) % facts.length), 4000);
    return () => clearInterval(id);
  }, [facts.length]);
  return (
    <Board testId="wait-wheel" orbs={false}>
      <div className="wt-bg wt-bg-wheel" aria-hidden="true" />
      <div className="wt-wheel" aria-hidden="true">
        <div className="wt-wheel-disc">
          {KINDS.map((k, n) => (
            <div key={k} className="wt-wheel-slice" style={{ transform: `rotate(${30 + n * 60}deg)` }}>
              <span className="disp">{k}</span>
            </div>
          ))}
        </div>
        <div className="wt-wheel-hub">
          <span className="disp">?</span>
        </div>
        <div className="wt-wheel-tick" />
      </div>
      <div className="wt-wheel-info" data-testid="tv-trivia-setup">
        {children}
        {chips && <div className="wt-chips">{chips}</div>}
        {facts.length > 0 && (
          <div className="g wt-facts">
            <span className="wt-queue-title">Mientras esperas, de tu biblioteca</span>
            <p key={i} className="wt-fact">
              {facts[i]}
            </p>
          </div>
        )}
      </div>
      <JoinQr t={t} title="Escanea para jugar" size={76} style={{ right: 40, bottom: 32 }} />
      <MusicChip track={track} />
    </Board>
  );
}

/** Música de la espera de Equipos al armar (las tarjetas respiran en TvForming). */
export function TeamsWaitMusic() {
  useWaitMusic({});
  return null;
}
