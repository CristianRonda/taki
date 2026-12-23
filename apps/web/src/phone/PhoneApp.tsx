import type { QueueItem, ReactionKind, RoomView, Song } from "@taki/protocol";
import { Segmented } from "../ui/Segmented";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useKeepAwake } from "../lib/awake";
import { useFreshBuild } from "../lib/fresh";
import { themeOf, themeVars } from "../lib/genre";
import { log } from "../lib/logger";
import { modeOf, namesOf, turnsUntilMine } from "../lib/night";
import { useNow, useTaki, type Taki } from "../lib/useTaki";
import { Avatar, CROWN, Icon } from "../ui/bits";
import { ConnBadge, Toast, fmtTime } from "../ui/common";
import { REACTIONS, ReactionIcon } from "../ui/reactions";
import { AddSong, DuplicateSheet, GenrePicker } from "./Add";
import { freeVoices, maxSingers, roleName } from "../lib/parts";
import { useHoldToDrag } from "./drag";
import { HostMenu, HostSetup } from "./Host";
import { Join } from "./Join";
import { AwardsScreen, MicScreen, MyResults, SkipBreak, VoteCard } from "./Night";
import { CharacterArt } from "../ui/characters";
import { PhonePropose, PhoneTeamPick, PhoneVote, PhoneWatch } from "./teams/PhoneTeams";
import { Calibrate, useCalib } from "./teams/Calibrate";
import { PhoneTrivia } from "./trivia/PhoneTrivia";
import "./phone.css";

export type Send = Taki["client"]["send"];

export function PhoneApp() {
  const t = useTaki("phone");
  const claimed = useRef(false);
  useFreshBuild(t.room?.phase.phase === "playing");
  useKeepAwake(!!t.me);
  const me = t.me && t.room?.players.find((p) => p.id === t.me!.playerId);

  // Llegó escaneando el QR de anfitrión: lo reclama apenas entra.
  useEffect(() => {
    const host = new URLSearchParams(location.search).get("host");
    if (host && t.me && !claimed.current) {
      claimed.current = true;
      t.client.send({ type: "claimHost", hostToken: host });
      log("info", "Reclamando anfitrión con el QR");
      history.replaceState(null, "", "/phone");
    } else if (t.me && location.pathname.startsWith("/join")) history.replaceState(null, "", "/phone");
  }, [t.me]);

  const joinError =
    t.lastError && ["bad_name", "name_taken", "color_taken", "bad_color", "room_full"].includes(t.lastError.code)
      ? t.lastError.message
      : null;

  return (
    <>
      <ConnBadge state={t.state} />
      {!me || !t.room ? (
        <Join
          room={t.room}
          error={joinError}
          onJoin={(name, color, character) => t.client.send({ type: "join", name, color, character })}
        />
      ) : (
        <Main t={t} room={t.room} meId={me.id} />
      )}
    </>
  );
}

type Tab = "add" | "queue" | "host";

function Main({ t, room, meId }: { t: Taki; room: RoomView; meId: string }) {
  const [tab, setTab] = useState<Tab>("add");
  const me = room.players.find((p) => p.id === meId)!;
  const isHost = room.hostId === meId;
  const p = room.phase;
  const itemId = p.phase === "upNext" || p.phase === "playing" ? p.itemId : null;
  const current = itemId ? room.queue.find((q) => q.id === itemId) : null;
  const singing = !!current?.singers.includes(meId);
  const send = t.client.send.bind(t.client);
  const [toast, setToast] = useState<{ message: string; at: number } | null>(null);
  const [setup, setSetup] = useState(false);

  useEffect(() => {
    if (t.lastAdded) {
      setToast({ message: `Agregada: ${t.lastAdded.title}`, at: t.lastAdded.at });
      setTab("queue");
    }
  }, [t.lastAdded]);

  const host = room.hostId ? room.players.find((x) => x.id === room.hostId) : null;
  // Nadie manda: no hay anfitrión o se desconectó. Cualquiera puede tomar el control.
  const leaderless = !host || !host.connected;

  // El anfitrión no quiso pasar el control.
  useEffect(() => {
    if (t.hostDeclined?.to === meId)
      setToast({ message: `${t.hostDeclined.hostName} prefiere seguir mandando por ahora`, at: t.hostDeclined.at });
  }, [t.hostDeclined?.at]);
  const [asked, setAsked] = useState(0);
  const turns = turnsUntilMine(room, meId);
  const genre = current?.song.genre ?? room.queue[0]?.song.genre;

  // Pantallas que ocupan todo según la fase de la noche.
  let focus: React.ReactNode = null;
  // Modo Equipos: cada etapa tiene su pantalla entera (sin pestañas ni cola).
  const game = room.open ? room.teams : null;
  const cal = useCalib();
  const [calibOpen, setCalibOpen] = useState(false);
  const [calibSkipped, setCalibSkipped] = useState(false);
  let bare = false;
  if (isHost && (!room.open || setup)) focus = <HostSetup room={room} send={send} onDone={() => setSetup(false)} />;
  else if (room.open && room.trivia) {
    bare = true;
    focus = <PhoneTrivia t={t} room={room} game={room.trivia} meId={meId} isHost={isHost} onSettings={() => setSetup(true)} />;
  } else if (game) {
    const tp = {
      t,
      room,
      game,
      meId,
      isHost,
      onSettings: () => setSetup(true),
      calibrated: !!cal.calib,
      onCalibrate: () => setCalibOpen(true),
    };
    bare = true;
    const mustCalib = game.stage === "singing" && p.phase === "upNext" && singing && !cal.calib && !calibSkipped;
    if (calibOpen || mustCalib)
      focus = (
        <Calibrate
          onDone={(c) => {
            cal.set(c);
            setTimeout(() => setCalibOpen(false), 900);
          }}
          onSkip={() => {
            setCalibOpen(false);
            setCalibSkipped(true);
          }}
        />
      );
    else if (game.stage === "forming") focus = <PhoneTeamPick {...tp} />;
    else if (game.stage === "proposing") focus = <PhonePropose {...tp} />;
    else if (game.stage === "singing" && p.phase === "upNext" && singing) {
      bare = false;
      focus = <YourTurn room={room} item={current!} deadline={p.deadline} offset={t.clockOffset} send={send} teams />;
    } else if (game.stage === "singing" && p.phase === "playing" && singing)
      focus = <MicScreen t={t} room={room} item={current!} meId={meId} paused={p.paused} />;
    else if (game.stage === "singing" && p.phase === "playing" && current) {
      bare = false;
      focus = <ReactScreen room={room} item={current} t={t} meId={meId} isHost={isHost} />;
    } else if (game.stage === "singing" && p.phase === "results") focus = <PhoneVote {...tp} />;
    else focus = <PhoneWatch {...tp} />;
  } else if (p.phase === "upNext" && singing)
    focus = <YourTurn room={room} item={current!} deadline={p.deadline} offset={t.clockOffset} send={send} />;
  else if (p.phase === "playing" && singing) focus = <MicScreen t={t} room={room} item={current!} meId={meId} paused={p.paused} />;
  else if (p.phase === "results") focus = <MyResults t={t} room={room} meId={meId} playedId={p.playedId} votesClose={p.votesClose} />;
  else if (p.phase === "awards") focus = <AwardsScreen room={room} phase={p} meId={meId} send={send} isHost={isHost} />;

  // Cantando, la pantalla es toda del micrófono (sin la cabecera de la sala).
  const onMic = p.phase === "playing" && singing && !(isHost && (!room.open || setup));
  if (bare && !onMic)
    return (
      <>
        {focus}
        <Toast msg={toast} />
        <Toast msg={t.lastError && t.lastError.code !== "too_fast" ? t.lastError : null} kind="err" />
      </>
    );
  return (
    <div className={`ph ${onMic ? "ph-mic" : ""}`} style={{ "--me": me.color, ...themeVars(genre) } as CSSProperties}>
      {!onMic && (
        <header className="ph-head">
          <Avatar name={me.name} color={me.color} character={me.character} size={38} />
          <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
            <b className="ellipsis" data-testid="me">
              {me.name}
              {isHost && (
                <span className="host-tag">
                  <Icon d={CROWN} size={13} color="var(--gold)" width={2.4} /> Anfitrión
                </span>
              )}
            </b>
            <span className="muted" style={{ fontSize: 13 }}>
              Sala {room.code} · {room.players.length} {room.players.length === 1 ? "persona" : "personas"}
            </span>
          </div>
          {turns != null && !singing && (
            <span className="chip turn-chip" data-testid="turn-chip">
              {turns === 0 ? "¡Sigues tú!" : `Te toca en ${turns}`}
            </span>
          )}
        </header>
      )}

      {focus ?? (
        <>
          {!room.open && (
            <div className="card col">
              <b>{host ? `${host.name} está armando la noche` : "Estamos armando la noche"}</b>
              <span className="soft">Mientras tanto ya puedes agregar canciones.</span>
            </div>
          )}
          {room.open && room.settings.mode !== "free" && (
            <span className="muted" style={{ fontSize: 13 }}>
              Modo: {modeOf(room.settings.mode).name}
            </span>
          )}
          {current && p.phase === "playing" && !singing && <ReactScreen room={room} item={current} t={t} meId={meId} isHost={isHost} />}
          {current && p.phase === "upNext" && !singing && <div className="card muted">Esperando a {namesOf(room, current.singers)}…</div>}
          {(p.phase === "reveal" || p.phase === "tribune") && (
            <div className="card col" style={{ textAlign: "center" }}>
              <b style={{ fontSize: 22 }}>¡Mira la TV!</b>
              <span className="soft">
                {p.phase === "reveal" ? "Se están revelando los votos…" : "Los premios de la tribuna: quién reaccionó a qué."}
              </span>
              {p.phase === "reveal" && <SkipBreak send={send} />}
              {isHost && p.phase === "tribune" && (
                <button className="btn btn-primary" onClick={() => send({ type: "closeAwards" })}>
                  Cerrar Los Premios y seguir cantando
                </button>
              )}
            </div>
          )}

          {leaderless && !isHost && (
            <div className="card col take-host" data-testid="take-host">
              <b>
                <Icon d={CROWN} size={16} color="var(--gold)" width={2.4} />{" "}
                {host ? `${host.name} se desconectó` : "Nadie está mandando la noche"}
              </b>
              <span className="soft">Toma el control: arma la noche, ordena la cola y maneja la música.</span>
              <button className="btn btn-primary" onClick={() => send({ type: "takeHost" })}>
                Ser el anfitrión
              </button>
            </div>
          )}

          {isHost && room.open && !room.started && (
            <div className="card col">
              <b>Eres el anfitrión</b>
              <span className="soft">Cuando haya canciones en la cola, empieza la noche.</span>
              <button className="btn btn-primary" disabled={room.queue.length === 0} onClick={() => send({ type: "startNight" })}>
                Empezar la noche
              </button>
            </div>
          )}

          <Segmented
            className="block tabs-seg"
            label="Secciones"
            value={tab}
            onChange={setTab}
            options={[
              { id: "add" as Tab, label: "Agregar" },
              { id: "queue" as Tab, label: "Cola", badge: room.queue.length },
              ...(isHost ? [{ id: "host" as Tab, label: "Anfitrión" }] : []),
            ]}
          />

          <div key={tab} className="view-in col" style={{ gap: "inherit" }}>
            {tab === "add" && <AddSong room={room} meId={meId} send={send} info={t.info} />}
            {tab === "queue" && <Queue room={room} meId={meId} isHost={isHost} send={send} />}
            {tab === "queue" && host && !leaderless && !isHost && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={Date.now() - asked < 30_000}
                onClick={() => {
                  send({ type: "askHost" });
                  setAsked(Date.now());
                  setToast({ message: `Le pediste el control a ${host.name}`, at: Date.now() });
                }}
                data-testid="ask-host"
              >
                ¿Quieres mandar tú? Pedirle el control a {host.name}
              </button>
            )}
            {tab === "host" && isHost && <HostMenu t={t} room={room} meId={meId} send={send} onSetup={() => setSetup(true)} />}
          </div>
        </>
      )}

      {t.duplicate && (
        <DuplicateSheet dup={t.duplicate} room={room} send={send} onClose={t.clearDuplicate} onDone={() => setTab("queue")} />
      )}
      {isHost && t.hostRequest?.to === meId && (
        <HostRequestSheet room={room} from={t.hostRequest.from} send={send} onClose={t.clearHostRequest} />
      )}
      <Toast msg={toast} />
      <Toast msg={t.lastError && t.lastError.code !== "too_fast" ? t.lastError : null} kind="err" />
    </div>
  );
}

/** Al anfitrión: «Diego quiere mandar la noche». */
function HostRequestSheet({ room, from, send, onClose }: { room: RoomView; from: string; send: Send; onClose: () => void }) {
  const who = room.players.find((p) => p.id === from);
  useEffect(() => void navigator.vibrate?.(120), []);
  if (!who) return null;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <section
        className="sheet"
        role="dialog"
        aria-label="Te piden el control"
        onClick={(e) => e.stopPropagation()}
        data-testid="host-request"
      >
        <div className="row" style={{ gap: 12 }}>
          <Avatar name={who.name} color={who.color} character={who.character} size={48} />
          <div className="col" style={{ gap: 2 }}>
            <b style={{ fontSize: 20 }}>{who.name} quiere mandar la noche</b>
            <span className="soft">Si se lo das, deja de ser tuyo el menú del anfitrión.</span>
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => {
            send({ type: "transferHost", to: from });
            onClose();
          }}
        >
          Dárselo
        </button>
        <button
          className="btn btn-ghost"
          onClick={() => {
            send({ type: "declineHost", to: from });
            onClose();
          }}
        >
          Ahora no
        </button>
      </section>
    </div>
  );
}

/** «¡Te toca, Pablo!»: listo, un momento o pasar el turno. */
function YourTurn({
  room,
  item,
  deadline,
  offset,
  send,
  teams = false,
}: {
  room: RoomView;
  item: QueueItem;
  deadline: number;
  offset: number;
  send: Send;
  /** En Modo Equipos no se pospone ni se pasa: canta tu equipo. */
  teams?: boolean;
}) {
  const now = useNow(250);
  const left = Math.max(0, Math.ceil((deadline - now - offset) / 1000));
  const me = room.players.find((p) => item.singers.includes(p.id));
  const nextOther = room.queue.find((q) => q.id !== item.id && !q.singers.some((s) => item.singers.includes(s)));
  useEffect(() => void navigator.vibrate?.([200, 100, 200]), []);
  return (
    <div className="turn col" role="alert" data-testid="your-turn">
      <span className="eyebrow">Sala {room.code}</span>
      {me && (
        <div className="turn-star" style={{ "--c": me.color } as React.CSSProperties}>
          <CharacterArt kind={me.character} color={me.color} size={124} />
        </div>
      )}
      <h1>¡Te toca{item.singers.length === 1 && me ? `, ${me.name}` : ""}!</h1>
      <span className="soft">
        {item.song.title} · {item.song.artist}
      </span>
      {!teams && item.singers.length > 1 && (
        <span className="muted">
          {item.battle ? "Batalla" : "Dúo"} con{" "}
          {namesOf(
            room,
            item.singers.filter((s) => s !== me?.id),
          )}
        </span>
      )}
      {teams && room.teams && (
        <span className="muted">
          Cantas por el equipo {room.teams.teams[room.teams.teams.findIndex((tm) => me && tm.members.includes(me.id))]?.name ?? ""}
        </span>
      )}
      {!teams && (
        <div className="countdown">
          <b>{left}</b>
          <span>segundos</span>
        </div>
      )}
      {!teams && (
        <p className="muted" style={{ margin: 0, textAlign: "center" }}>
          Si no respondes, bajas un puesto{nextOther ? ` y entra ${namesOf(room, nextOther.singers)}` : ""}. No pierdes tu turno.
        </p>
      )}
      <button className="btn btn-primary big" onClick={() => send({ type: "ready" })} data-testid="ready">
        ¡Estoy listo!
      </button>
      {!teams && (
        <div className="row">
          <button className="btn grow" onClick={() => send({ type: "postpone" })}>
            Dame un momento
          </button>
          <button className="btn btn-ghost grow" onClick={() => send({ type: "passTurn" })}>
            Pasar mi turno
          </button>
        </div>
      )}
    </div>
  );
}

/** «¿Cómo va?»: reacciones grandes con el conteo propio, y el voto secreto. */
function ReactScreen({ room, item, t, meId, isHost }: { room: RoomView; item: QueueItem; t: Taki; meId: string; isHost: boolean }) {
  const send = t.client.send.bind(t.client);
  const [cool, setCool] = useState(false);
  const [mine, setMine] = useState<Record<ReactionKind, number>>({ fire: 0, clap: 0, dale: 0, boo: 0 });
  const [last, setLast] = useState("");
  const now = useNow(1000);
  useEffect(() => setMine({ fire: 0, clap: 0, dale: 0, boo: 0 }), [item.id]);
  const who = namesOf(room, item.singers);
  const msgs: Record<ReactionKind, string> = {
    fire: `¡Fuego para ${who}!`,
    clap: "Aplausos enviados",
    dale: "¡Dale, que sí pueden!",
    boo: "Buh enviado… la tribuna no perdona",
  };
  const react = (kind: ReactionKind) => {
    if (cool) return;
    send({ type: "react", kind });
    navigator.vibrate?.(30);
    setMine((m) => ({ ...m, [kind]: m[kind] + 1 }));
    setLast(msgs[kind]);
    setCool(true);
    setTimeout(() => setCool(false), 1000);
  };
  const tooFast = t.lastError?.code === "too_fast" && Date.now() - t.lastError.at < 1200;
  const pos = room.position
    ? room.position.posMs + (room.phase.phase === "playing" && !room.phase.paused ? now + t.clockOffset - room.position.at : 0)
    : null;
  return (
    <div className="col" data-testid="now-playing">
      <div className="row" style={{ gap: 10 }}>
        <span className="row" style={{ gap: 0 }}>
          {item.singers.map((s, i) => {
            const p = room.players.find((x) => x.id === s);
            return (
              <span key={s} style={{ marginLeft: i ? -10 : 0 }}>
                <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={40} />
              </span>
            );
          })}
        </span>
        <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
          <span className="muted" style={{ fontSize: 13 }}>
            {room.phase.phase === "playing" && room.phase.paused
              ? "En pausa"
              : item.singers.length > 1
                ? "Están cantando"
                : "Está cantando"}
            {pos != null && ` · ${fmtTime(pos / 1000)} de ${fmtTime(item.song.durationS)}`}
          </span>
          <b className="ellipsis">{who}</b>
          <span className="soft ellipsis" style={{ fontSize: 14 }}>
            {item.song.title}
          </span>
        </div>
      </div>
      {isHost && room.phase.phase === "playing" && (
        <div className="row">
          <button
            className="btn grow"
            onClick={() => send({ type: room.phase.phase === "playing" && room.phase.paused ? "resume" : "pause" })}
          >
            {room.phase.paused ? "Seguir" : "Pausar"}
          </button>
          <button className="btn btn-danger grow" onClick={() => confirm("¿Saltar esta canción?") && send({ type: "skip" })}>
            Saltar
          </button>
        </div>
      )}
      <h2 style={{ margin: "8px 0 0" }}>¿Cómo va?</h2>
      <span className="muted" style={{ fontSize: 14 }}>
        {tooFast ? "Espera un segundo" : "Toca cuantas veces quieras. Sale en la TV al instante."}
      </span>
      <div className="react-grid" data-testid="react-bar">
        {REACTIONS.map((r) => (
          <button
            key={r.kind}
            className="react-big"
            style={{ "--rc": r.color } as CSSProperties}
            disabled={cool}
            onClick={() => react(r.kind)}
            aria-label={r.label}
          >
            <ReactionIcon kind={r.kind} size={40} />
            <b>{r.label}</b>
            <span className="muted">Llevas {mine[r.kind]}</span>
          </button>
        ))}
      </div>
      {last && (
        <div className="chip" role="status" style={{ alignSelf: "center" }}>
          {last}
        </div>
      )}
      <span className="muted" style={{ fontSize: 13 }}>
        En la TV salen <b>sin tu nombre</b>. Pero todo se cuenta: al final de la noche, <b>Los premios de la tribuna</b> revelan quién mandó
        más buhs… y a quién.
      </span>
      {/* En equipos no hay estrellas: el público vota al final de la ronda. */}
      {!room.teams && room.settings.scoring !== "voice" && !item.singers.includes(meId) && (
        <VoteCard room={room} singers={item.singers} meId={meId} send={send} live />
      )}
    </div>
  );
}

const STEPS: { stage: string; label: string }[] = [
  { stage: "download", label: "Descargando audio" },
  { stage: "lyrics", label: "Sincronizando la letra" },
  { stage: "instrumental", label: "Quitando la voz con IA (~1 min)" },
  { stage: "melody", label: "Sacando la melodía" },
];

function statusBadge(it: QueueItem) {
  const s = it.status;
  if (s.state === "ready") return <span className="st-badge ready">Lista</span>;
  if (s.state === "failed") return <span className="st-badge failed">{s.reason}</span>;
  const label = {
    metadata: "Buscando…",
    download: `Bajando ${s.pct}%`,
    lyrics: "Buscando letra…",
    instrumental: "Quitando la voz (~1 min)…",
    melody: "Sacando la melodía…",
  }[s.stage];
  return <span className="st-badge">{label}</span>;
}

/** «Preparando tu canción»: pasos con el que va ahora. */
export function Preparing({ room, it }: { room: RoomView; it: QueueItem }) {
  const s = it.status;
  if (s.state !== "preparing") return null;
  const at = STEPS.findIndex((x) => x.stage === s.stage);
  return (
    <section className="card col prep" aria-label="Preparando tu canción">
      <b>{it.song.title}</b>
      <span className="muted" style={{ fontSize: 14 }}>
        {it.song.artist}
        {it.singers.length > 1 && ` · dúo con ${namesOf(room, it.singers.slice(1))}`}
      </span>
      <ol className="steps-ph">
        {STEPS.map((st, i) => (
          <li key={st.stage} className={i < at ? "done" : i === at ? "active" : ""}>
            <span className="ic" aria-hidden="true">
              {i < at ? "✓" : i === at ? "" : ""}
            </span>
            {st.label}
            {i === at && s.stage === "download" && <b style={{ marginLeft: "auto" }}>{s.pct}%</b>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Queue({ room, meId, isHost, send }: { room: RoomView; meId: string; isHost: boolean; send: Send }) {
  const [editGenre, setEditGenre] = useState<string | null>(null);
  const playingId = room.phase.phase === "playing" || room.phase.phase === "upNext" ? room.phase.itemId : null;
  const mine = room.queue.find((q) => q.singers.includes(meId) && q.status.state === "preparing");
  const first = playingId ? 1 : 0;
  const dnd = useHoldToDrag((itemId, to) => send({ type: "moveItem", itemId, to }), first, room.queue.length - 1);
  if (room.queue.length === 0) return <div className="card muted">La cola está vacía. ¡Agrega la primera!</div>;
  return (
    <div className="col" data-testid="phone-queue" ref={dnd.listRef}>
      {mine && <Preparing room={room} it={mine} />}
      <h2 style={{ margin: 0 }}>La cola</h2>
      {room.queue.length - first > 1 && (
        <span className="muted" style={{ fontSize: 13, marginTop: -6 }}>
          Mantén apretada una canción y arrástrala para ordenar
        </span>
      )}
      {room.queue.map((it, i) => {
        const added = it.addedBy === meId;
        const singingIt = it.singers.includes(meId);
        const isCurrent = it.id === playingId;
        return (
          <div
            className={`card q-item ${singingIt ? "mine" : ""} ${isCurrent ? "now" : ""} ${dnd.drag?.id === it.id ? "dragging" : ""}`}
            key={it.id}
            style={dnd.styleOf(it.id, i)}
            {...dnd.handlers(it.id, i, !isCurrent)}
          >
            <span className="n">{isCurrent ? "▶" : i + 1}</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}>
                <b className="grow ellipsis">{it.song.title}</b>
                {(it.singers.length > 1 || it.battle) && (
                  <span className="st-badge duo">{it.battle ? "BATALLA" : it.singers.length > 2 ? "GRUPO" : "DÚO"}</span>
                )}
                {isCurrent ? <span className="st-badge ready">Ahora</span> : statusBadge(it)}
              </div>
              <div className="muted ellipsis" style={{ fontSize: 14 }}>
                {it.song.artist}
                {it.song.durationS > 0 && ` · ${fmtTime(it.song.durationS)}`}
              </div>
              <div className="row" style={{ gap: 10, fontSize: 14, marginTop: 4 }}>
                {it.singers.map((s, k) => {
                  const p = room.players.find((x) => x.id === s);
                  const role = roleName(it, k);
                  return (
                    <span key={s} style={{ color: p?.color }}>
                      {s === meId ? "Tú" : p?.name}
                      {role && <span className="muted"> ({role})</span>}
                    </span>
                  );
                })}
                {it.bumped && <span className="muted">· bajó un puesto</span>}
                {(added || singingIt || isHost) && it.status.state === "ready" && (
                  <button
                    type="button"
                    className="q-genre"
                    style={{ "--g": `var(--genre-${themeOf(it.song.genre).token}-1)` } as CSSProperties}
                    onClick={() => setEditGenre(editGenre === it.id ? null : it.id)}
                    aria-expanded={editGenre === it.id}
                    aria-label={`Género: ${themeOf(it.song.genre).name}. Cambiar`}
                  >
                    <i aria-hidden="true" />
                    {themeOf(it.song.genre).name}
                    <Icon d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16zM13.5 6.5l4 4" size={13} width={2} />
                  </button>
                )}
              </div>
              {editGenre === it.id && <GenrePicker song={it.song} send={send} onDone={() => setEditGenre(null)} />}
              {!isCurrent && (
                <div className="q-actions">
                  {!singingIt &&
                    it.singers.length < maxSingers(it) &&
                    it.status.state !== "failed" &&
                    (freeVoices(it).length > 0 && !it.battle ? (
                      // La canción tiene voces: cada quien elige cuál canta.
                      freeVoices(it).map((v) => (
                        <button key={v} className="btn btn-sm" onClick={() => send({ type: "joinDuo", itemId: it.id, role: v })}>
                          Cantar como {it.song.voices[v]}
                        </button>
                      ))
                    ) : (
                      <button className="btn btn-sm" onClick={() => send({ type: "joinDuo", itemId: it.id })}>
                        {it.battle ? "Entrar a la batalla" : it.singers.length >= 2 ? "Sumarme" : "Cantar a dúo"}
                      </button>
                    ))}
                  {singingIt && it.song.voices.length >= 2 && it.singers.length > 0 && !it.battle && (
                    <label className="role-pick">
                      Tu voz
                      <select
                        value={it.roles[it.singers.indexOf(meId)] ?? 0}
                        onChange={(e) => send({ type: "setRole", itemId: it.id, role: Number(e.target.value) })}
                      >
                        {it.song.voices.map((v, k) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {i > first && (
                    <button className="btn btn-sm" aria-label="Subir" onClick={() => send({ type: "moveItem", itemId: it.id, to: i - 1 })}>
                      ↑
                    </button>
                  )}
                  {i < room.queue.length - 1 && (
                    <button className="btn btn-sm" aria-label="Bajar" onClick={() => send({ type: "moveItem", itemId: it.id, to: i + 1 })}>
                      ↓
                    </button>
                  )}
                  {(added || isHost) && (
                    <button className="btn btn-sm btn-ghost" onClick={() => send({ type: "removeItem", itemId: it.id })}>
                      Quitar
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const songMeta = (s: Song) => `${s.artist} · ${fmtTime(s.durationS)}`;
