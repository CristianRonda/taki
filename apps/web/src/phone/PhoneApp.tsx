import type { QueueItem, RoomView, Song } from "@taki/protocol";
import { NightSplash, mySongs } from "./MyNight";
import { BottomDock, FullSheet, NowStage, QueueDock, SongArt, StartCard } from "./Home";
import { LookSheet } from "./LookSheet";
import { PhoneNextUp } from "./WaitBits";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useKeepAwake } from "../lib/awake";
import { useFreshBuild } from "../lib/fresh";
import { themeOf, themeVars } from "../lib/genre";
import { log } from "../lib/logger";
import { inRoom, namesOf, turnsUntilMine } from "../lib/night";
import { useNow, useTaki, type Taki } from "../lib/useTaki";
import { Avatar, CROWN, Icon } from "../ui/bits";
import { ConnBadge, Toast, fmtTime } from "../ui/common";
import { AddSong, DuplicateSheet, GenrePicker } from "./Add";
import { freeVoices, maxSingers, roleName } from "../lib/parts";
import { useHoldToDrag } from "./drag";
import { HostMenu, HostSetup } from "./Host";
import { Join } from "./Join";
import { AwardsScreen, MicScreen, MyResults, SkipBreak } from "./Night";
import { CharacterArt } from "../ui/characters";
import { PhonePropose, PhoneTeamPick, PhoneVote, PhoneWatch } from "./teams/PhoneTeams";
import { Calibrate, useCalib } from "./teams/Calibrate";
import { PhoneTrivia } from "./trivia/PhoneTrivia";
import "./phone.css";
import { buzzDouble } from "../lib/haptics";
import { FeedbackButton } from "../ui/Feedback";

export type Send = Taki["client"]["send"];

export function PhoneApp() {
  const t = useTaki("phone");
  const claimed = useRef(false);
  useFreshBuild(t.room?.phase.phase === "playing");
  useKeepAwake(!!t.me);
  const me = t.me && t.room?.players.find((p) => p.id === t.me!.playerId);
  // La página del celular no se desplaza: lo hace #root (ver styles.css).
  useEffect(() => {
    document.documentElement.classList.add("phone");
    return () => document.documentElement.classList.remove("phone");
  }, []);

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
    t.lastError && ["bad_name", "name_taken", "color_taken", "bad_color", "room_full", "kicked"].includes(t.lastError.code)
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

/** Lo que se abre encima de la pantalla principal. */
type Over = "add" | "host" | "night" | null;

function Main({ t, room, meId }: { t: Taki; room: RoomView; meId: string }) {
  const [over, setOver] = useState<Over>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const me = room.players.find((p) => p.id === meId)!;
  const isHost = room.hostId === meId;
  const p = room.phase;
  const itemId = p.phase === "upNext" || p.phase === "playing" ? p.itemId : null;
  const current = itemId ? room.queue.find((q) => q.id === itemId) : null;
  const singing = !!current?.singers.includes(meId);
  const send = t.client.send.bind(t.client);
  const [toast, setToast] = useState<{ message: string; at: number } | null>(null);
  const [setup, setSetup] = useState(false);
  const [look, setLook] = useState(false);

  useEffect(() => {
    if (t.lastAdded) {
      // La hoja de agregar sigue abierta para pedir otra: basta el aviso.
      setToast({ message: `Agregada: ${t.lastAdded.title}`, at: t.lastAdded.at });
    }
  }, [t.lastAdded]);
  // La letra de una que agregaste no calza (o no hay): se pregunta una vez por turno,
  // a veces al agregarla y a veces cuando la IA termina de escucharla.
  const [doubted, setDoubted] = useState<Set<string>>(() => new Set());
  const doubt = room.queue.find((q) => q.lyricsDoubt && q.id !== itemId && q.addedBy === meId && !doubted.has(q.id)) ?? null;
  const doubtSeen = (id: string) => setDoubted((d) => new Set(d).add(id));
  // (Mientras la hoja está abierta, el aviso de abajo taparía sus botones.)
  // «¡Esta ya la tenemos!» sale sola: la hoja de agregar se cierra para no taparla.
  useEffect(() => {
    if (t.duplicate) setOver((o) => (o === "add" ? null : o));
  }, [t.duplicate]);

  // Doble vibración cuando se cierra una votación y salen los resultados.
  const resultsKey =
    p.phase === "awards" && p.stage === "winner"
      ? `award-${p.index}`
      : room.teams?.stage === "scoreboard"
        ? `teams-${room.teams.current}`
        : p.phase === "tribune"
          ? "tribune"
          : null;
  useEffect(() => {
    if (resultsKey) buzzDouble();
  }, [resultsKey]);

  const host = room.hostId ? room.players.find((x) => x.id === room.hostId) : null;
  // Nadie manda: no hay anfitrión o se desconectó. Cualquiera puede tomar el control.
  const leaderless = !host || !host.connected;

  // El anfitrión no quiso pasar el control.
  useEffect(() => {
    if (t.hostDeclined?.to === meId)
      setToast({ message: `${t.hostDeclined.hostName} prefiere seguir mandando por ahora`, at: t.hostDeclined.at });
  }, [t.hostDeclined?.at]);
  const [asked, setAsked] = useState(0);
  // Si cambia quién manda, la hoja del anfitrión ya no corresponde.
  useEffect(() => setOver((o) => (o === "host" ? null : o)), [isHost]);
  const turns = turnsUntilMine(room, meId);
  const genre = current?.song.genre ?? room.queue[0]?.song.genre;
  const nightCount = mySongs(room, meId).length;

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
      focus = <YourTurn room={room} meId={meId} item={current!} deadline={p.deadline} offset={t.clockOffset} send={send} teams />;
    } else if (game.stage === "singing" && p.phase === "playing" && singing)
      focus = <MicScreen t={t} room={room} item={current!} meId={meId} paused={p.paused} />;
    else if (game.stage === "singing" && p.phase === "playing" && current) {
      bare = false;
      focus = <NowStage room={room} item={current} t={t} meId={meId} isHost={isHost} />;
    } else if (game.stage === "singing" && p.phase === "results") focus = <PhoneVote {...tp} />;
    else focus = <PhoneWatch {...tp} />;
  } else if (p.phase === "upNext" && singing)
    focus = <YourTurn room={room} meId={meId} item={current!} deadline={p.deadline} offset={t.clockOffset} send={send} />;
  else if (p.phase === "playing" && singing) focus = <MicScreen t={t} room={room} item={current!} meId={meId} paused={p.paused} />;
  else if (p.phase === "results") focus = <MyResults t={t} room={room} meId={meId} playedId={p.playedId} votesClose={p.votesClose} />;
  else if (p.phase === "awards") focus = <AwardsScreen room={room} phase={p} meId={meId} send={send} isHost={isHost} />;

  // Cantando, la pantalla es toda del micrófono (sin la cabecera de la sala).
  const onMic = p.phase === "playing" && singing && !(isHost && (!room.open || setup));
  if (bare && !onMic)
    return (
      <>
        {focus}
        {doubt && <DoubtSheet item={doubt} send={send} onClose={() => doubtSeen(doubt.id)} />}
        <Toast msg={doubt ? null : toast} />
        <Toast msg={t.lastError && t.lastError.code !== "too_fast" ? t.lastError : null} kind="err" />
      </>
    );
  return (
    <div
      className={`ph ${onMic ? "ph-mic" : ""} ${focus ? "" : "ph-home"}`}
      style={{ "--me": me.color, ...themeVars(genre) } as CSSProperties}
    >
      {!onMic && (
        <header className="ph-head">
          <button
            type="button"
            className="me-avatar"
            onClick={() => setLook(true)}
            aria-label="Cambiar mi avatar"
            title="Cambiar mi avatar"
            data-testid="change-look"
          >
            <Avatar name={me.name} color={me.color} character={me.character} size={44} />
            <span className="me-avatar-edit" aria-hidden="true">
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 20h4L19 9l-4-4L4 16z" />
              </svg>
            </span>
          </button>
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
              Sala {room.code} · {inRoom(room).length} {inRoom(room).length === 1 ? "persona" : "personas"}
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
        <main className="col home-stage">
          {!room.open && (
            <div className="card col">
              <b>{host ? `${host.name} está armando la noche` : "Estamos armando la noche"}</b>
              <span className="soft">
                Mientras tanto ya puedes agregar canciones con el <b>+</b>.
              </span>
            </div>
          )}
          {isHost && room.open && !room.started && <StartCard room={room} send={send} onSetup={() => setSetup(true)} />}
          {!isHost && room.open && !room.started && !leaderless && (
            <div className="card col">
              <b>{host ? `${host.name} va a empezar la noche` : "La noche está por empezar"}</b>
              <span className="soft">
                Toca <b>+</b> y agrega tus canciones para estar en la cola.
              </span>
            </div>
          )}
          {current && p.phase === "playing" && !singing && <NowStage room={room} item={current} t={t} meId={meId} isHost={isHost} />}
          {current && p.phase === "upNext" && !singing && (
            <div className="card row wait-up">
              <SongArt song={current.song} size={56} />
              <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
                <span className="muted" style={{ fontSize: 13 }}>
                  Esperando a {namesOf(room, current.singers)}…
                </span>
                <b className="ellipsis">{current.song.title}</b>
              </div>
            </div>
          )}
          {room.started && p.phase !== "playing" && !singing && <PhoneNextUp room={room} meId={meId} />}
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
              {p.phase === "tribune" && (
                <FeedbackButton where="phone-tribune" className="btn btn-ghost btn-sm" label="¿Cómo estuvo? Opina o reporta un error" />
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
        </main>
      )}

      {!focus && (
        <>
          <QueueDock room={room} meId={meId} open={queueOpen} setOpen={setQueueOpen} turns={singing ? null : turns}>
            <Queue room={room} meId={meId} isHost={isHost} send={send} />
          </QueueDock>
          <BottomDock
            covers={mySongs(room, meId).map((x) => x.h.song.cover)}
            nightCount={nightCount}
            onNight={() => setOver("night")}
            onAdd={() => setOver("add")}
            onHost={() => setOver("host")}
          />
          {over === "add" && (
            <FullSheet title="Agrega una canción" onClose={() => setOver(null)} testId="add-sheet">
              <AddSong room={room} meId={meId} send={send} info={t.info} />
            </FullSheet>
          )}
          {over === "host" && (
            <FullSheet title={isHost ? "Eres el anfitrión" : "Quién manda la noche"} onClose={() => setOver(null)} testId="host-sheet">
              {isHost ? (
                <HostMenu t={t} room={room} meId={meId} send={send} onSetup={() => setSetup(true)} />
              ) : (
                <div className="col host-guest">
                  {host && (
                    <div className="card row" style={{ gap: 12 }}>
                      <Avatar name={host.name} color={host.color} character={host.character} size={48} />
                      <div className="col grow" style={{ gap: 0 }}>
                        <span className="muted" style={{ fontSize: 13 }}>
                          <Icon d={CROWN} size={13} color="var(--gold)" width={2.4} /> Anfitrión
                        </span>
                        <b>{host.name}</b>
                        {!host.connected && <span className="muted">Se desconectó</span>}
                      </div>
                    </div>
                  )}
                  <span className="soft">El anfitrión elige el modo, ordena la cola, pausa o salta canciones y maneja la TV.</span>
                  {leaderless ? (
                    <button className="btn btn-primary" onClick={() => send({ type: "takeHost" })}>
                      Ser el anfitrión
                    </button>
                  ) : (
                    host && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={Date.now() - asked < 30_000}
                        onClick={() => {
                          send({ type: "askHost" });
                          setAsked(Date.now());
                          setToast({ message: `Le pediste el control a ${host.name}`, at: Date.now() });
                        }}
                        data-testid="ask-host"
                      >
                        ¿Quieres mandar tú? Pídele el control a {host.name}
                      </button>
                    )
                  )}
                </div>
              )}
            </FullSheet>
          )}
          {over === "night" && <NightSplash room={room} meId={meId} onClose={() => setOver(null)} />}
        </>
      )}

      {look && <LookSheet room={room} me={me} send={send} onClose={() => setLook(false)} />}
      {t.duplicate && (
        <DuplicateSheet dup={t.duplicate} room={room} send={send} onClose={t.clearDuplicate} onDone={() => setQueueOpen(true)} />
      )}
      {isHost && t.hostRequest?.to === meId && (
        <HostRequestSheet room={room} from={t.hostRequest.from} send={send} onClose={t.clearHostRequest} />
      )}
      {doubt && <DoubtSheet item={doubt} send={send} onClose={() => doubtSeen(doubt.id)} />}
      <Toast msg={doubt ? null : toast} />
      <Toast msg={t.lastError && t.lastError.code !== "too_fast" ? t.lastError : null} kind="err" />
    </div>
  );
}

/** A quien la agregó: la letra no calza con el audio (o no hay). Mejor no cantarla
 * ahora; el anfitrión la arregla en la compu. En Equipos, quitarla es retirar la propuesta. */
function DoubtSheet({ item, send, onClose }: { item: QueueItem; send: Send; onClose: () => void }) {
  const noLyrics = !item.song.hasLyrics;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <section
        className="sheet"
        role="dialog"
        aria-label="La letra no está lista"
        onClick={(e) => e.stopPropagation()}
        data-testid="doubt-sheet"
      >
        <span className="eyebrow" style={{ color: "var(--gold)" }}>
          Letra por revisar
        </span>
        <b style={{ fontSize: 20 }}>{item.song.title}</b>
        <p className="soft" style={{ margin: 0 }}>
          {noLyrics
            ? "No encontramos la letra de esta canción."
            : "La letra no calza con el audio: sale antes, después o es de otra versión."}{" "}
          Te sugerimos no cantarla ahora: el anfitrión la puede arreglar en la compu y la cantas otro rato.
        </p>
        <button
          className="btn btn-primary"
          onClick={() => {
            send({ type: "removeItem", itemId: item.id });
            onClose();
          }}
          data-testid="doubt-remove"
        >
          Quitarla de la cola
        </button>
        <button className="btn" onClick={onClose} data-testid="doubt-keep">
          Dejarla igual
        </button>
      </section>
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
  meId,
  item,
  deadline,
  offset,
  send,
  teams = false,
}: {
  room: RoomView;
  /** Quien tiene este celular: en dúo o batalla no es siempre el primero de la canción. */
  meId: string;
  item: QueueItem;
  deadline: number;
  offset: number;
  send: Send;
  /** En Modo Equipos no se pospone ni se pasa: canta tu equipo. */
  teams?: boolean;
}) {
  const now = useNow(250);
  const left = Math.max(0, Math.ceil((deadline - now - offset) / 1000));
  const me = room.players.find((p) => p.id === meId);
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
      {item.lyricsDoubt && (
        <div className="card turn-doubt" role="note" data-testid="turn-doubt">
          La letra de esta canción todavía no calza bien.{" "}
          {teams ? "Igual se puede cantar." : "Si prefieres, pasa tu turno y cántala cuando el anfitrión la arregle."}
        </div>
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

const STEPS: { stage: string; label: string }[] = [
  { stage: "download", label: "Descargando audio" },
  { stage: "lyrics", label: "Sincronizando la letra" },
  { stage: "instrumental", label: "Quitando la voz con IA (~1 min)" },
  { stage: "melody", label: "Sacando la melodía" },
];

export function statusBadge(it: QueueItem) {
  const s = it.status;
  if (s.state === "ready") return <span className="q-st ok">Lista</span>;
  if (s.state === "failed") return <span className="q-st failed">{s.reason}</span>;
  const label = {
    metadata: "Buscando…",
    download: `Bajando ${s.pct}%`,
    lyrics: "Buscando letra…",
    instrumental: "Quitando la voz (~1 min)…",
    melody: "Sacando la melodía…",
  }[s.stage];
  return <span className="q-st wait">{label}</span>;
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
  // Fila con sus opciones abiertas (dúo, voz, género, subir y bajar).
  const [opts, setOpts] = useState<string | null>(null);
  const playingId = room.phase.phase === "playing" || room.phase.phase === "upNext" ? room.phase.itemId : null;
  const mine = room.queue.find((q) => q.singers.includes(meId) && q.status.state === "preparing");
  const first = playingId ? 1 : 0;
  const dnd = useHoldToDrag((itemId, to) => send({ type: "moveItem", itemId, to }), first, room.queue.length - 1);
  if (room.queue.length === 0) return <div className="card muted">La cola está vacía. ¡Agrega la primera con el +!</div>;
  return (
    <div className="col q-list" data-testid="phone-queue" ref={dnd.listRef}>
      {mine && <Preparing room={room} it={mine} />}
      <span className="q-hint">
        {room.queue.length - first > 1
          ? "Mantén apretada para ordenar · toca una canción para más opciones"
          : "Toca una canción para más opciones"}
      </span>
      {room.queue.map((it, i) => {
        const added = it.addedBy === meId;
        const singingIt = it.singers.includes(meId);
        const isCurrent = it.id === playingId;
        const open = opts === it.id;
        const canGenre = (added || singingIt || isHost) && it.status.state === "ready";
        const canJoin = !singingIt && it.singers.length < maxSingers(it) && it.status.state !== "failed";
        const canVoice = singingIt && it.song.voices.length >= 2 && it.singers.length > 0 && !it.battle;
        const canRemove = added || isHost;
        const group = it.battle ? "Batalla" : it.singers.length > 2 ? "Grupo" : it.singers.length > 1 ? "Dúo" : null;
        const st = isCurrent ? (
          <span className="q-st now">Ahora</span>
        ) : it.status.state !== "ready" ? (
          statusBadge(it)
        ) : it.lyricsDoubt ? (
          <span className="q-st doubt" data-testid="q-doubt">
            Letra por revisar
          </span>
        ) : group ? (
          <span className="q-st duo">{group}</span>
        ) : (
          <span className="q-st ok">Lista</span>
        );
        return (
          <div
            className={`q-item ${singingIt ? "mine" : ""} ${isCurrent ? "now" : ""} ${open ? "open" : ""} ${dnd.drag?.id === it.id ? "dragging" : ""}`}
            key={it.id}
            style={dnd.styleOf(it.id, i)}
            {...dnd.handlers(it.id, i, !isCurrent)}
          >
            <button
              type="button"
              className="q-main"
              aria-expanded={isCurrent ? undefined : open}
              aria-label={`Más opciones de «${it.song.title}»`}
              disabled={isCurrent}
              onClick={() => setOpts(open ? null : it.id)}
            >
              <svg className="q-grip" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                {isCurrent ? (
                  <path d="M8 5l11 7-11 7z" />
                ) : (
                  <path d="M9 4.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zm6 0a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zM9 10.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zm6 0a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zM9 16.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zm6 0a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z" />
                )}
              </svg>
              <SongArt song={it.song} size={40} />
              <span className="grow q-text">
                <span className="ellipsis q-t">{it.song.title}</span>
                <span className="ellipsis q-who">
                  {it.song.artist} ·{" "}
                  {it.singers.map((s, k) => {
                    const p = room.players.find((x) => x.id === s);
                    const role = roleName(it, k);
                    return (
                      <span key={s} style={{ color: p?.color }}>
                        {k > 0 ? " y " : ""}
                        {s === meId ? "Tú" : p?.name}
                        {role && <span className="muted"> ({role})</span>}
                      </span>
                    );
                  })}
                  {it.bumped && " · bajó un puesto"}
                </span>
              </span>
              {st}
            </button>
            {open && (
              <div className="q-actions">
                {canJoin &&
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
                {canVoice && (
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
                {canGenre && (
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
                {canRemove && (
                  <button className="btn btn-sm btn-ghost q-remove" onClick={() => send({ type: "removeItem", itemId: it.id })}>
                    Quitar
                  </button>
                )}
                {editGenre === it.id && <GenrePicker song={it.song} send={send} onDone={() => setEditGenre(null)} />}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export const songMeta = (s: Song) => `${s.artist} · ${fmtTime(s.durationS)}`;
