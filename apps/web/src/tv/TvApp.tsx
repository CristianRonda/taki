import type { RoomView } from "@taki/protocol";
import { BattleNextWait, FreeWait } from "./wait/Waits";
import { useEffect, useState, type CSSProperties } from "react";
import { useKeepAwake } from "../lib/awake";
import { useFreshBuild } from "../lib/fresh";
import { themeVars } from "../lib/genre";
import { log } from "../lib/logger";
import { CATEGORIES, MODES, inRoom, modeOf, namesOf } from "../lib/night";
import { useNow, useTaki, type Taki } from "../lib/useTaki";
import { Avatar, GenreBackdrop, Icon } from "../ui/bits";
import { ConnBadge, Logo, Toast } from "../ui/common";
import { ActivityBubble } from "../ui/ActivityBubble";
import { AdminLink } from "./AdminLink";
import { TvDoctor } from "./TvDoctor";
import { TvLaunch, TvRunning } from "./TvLaunch";
import { inDesktopApp } from "../lib/desktop";
import { TvAwards, TvReveal, TvResults, TvTribune } from "./TvNight";
import { TvSing } from "./TvSing";
import { TvTeams, teamsSceneKey } from "./teams/TvTeams";
import { TriviaMusic, TvTrivia, triviaSceneKey } from "./trivia/TvTrivia";
import { CharacterArt } from "../ui/characters";
import "./tv.css";

export function TvApp() {
  // El clic en «Abrir la sala» también le da permiso al navegador para reproducir audio.
  const [open, setOpen] = useState(sessionStorage.getItem("taki.tv.open") === "1");
  // En la app de escritorio, después del Doctor: ¿la TV va aquí o en el navegador?
  const [where, setWhere] = useState(sessionStorage.getItem("taki.tv.where"));
  const choose = (w: "here" | "browser") => {
    sessionStorage.setItem("taki.tv.where", w);
    log("info", `TV: ${w === "here" ? "en la ventana de Taki" : "en el navegador"}`);
    setWhere(w);
  };
  if (!open)
    return (
      <TvDoctor
        onOpen={() => {
          sessionStorage.setItem("taki.tv.open", "1");
          log("info", "TV: sala abierta");
          setOpen(true);
        }}
      />
    );
  if (inDesktopApp() && where !== "here") {
    // Mientras la TV corre en el navegador, esta ventana no se conecta como TV (sonaría dos veces).
    if (where === "browser") return <TvRunning onHere={() => choose("here")} />;
    return <TvLaunch onHere={() => choose("here")} onBrowser={() => choose("browser")} />;
  }
  return <TvRoom />;
}

function TvRoom() {
  const t = useTaki("tv");
  const { room } = t;
  useFreshBuild(room?.phase.phase === "playing");
  useKeepAwake(true);
  // Sin anfitrión: con Enter la compu arma la noche.
  const [tvHost, setTvHost] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!room || (e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (e.key === " " && room.phase.phase === "playing") {
        e.preventDefault();
        t.client.send({ type: room.phase.paused ? "resume" : "pause" });
      } else if (k === "s" && !["lobby", "awards", "tribune"].includes(room.phase.phase)) t.client.send({ type: "skip" });
      else if (k === "v" && room.phase.phase === "playing")
        t.client.send({ type: "setStage", view: room.stage === "classic" ? "stage3d" : "classic" });
      // Flechas: la letra va tarde (←, que salga antes) o adelantada (→).
      else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && room.phase.phase === "playing")
        t.client.send({ type: "nudgeLyrics", deltaMs: e.key === "ArrowLeft" ? -250 : 250 });
      else if (k === "d") window.open("/debug", "_blank");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [room, t.client]);

  if (!room)
    return (
      <main className="tv upnext">
        <Logo size={72} />
      </main>
    );
  const p = room.phase;
  let screen;
  if (!room.open && !room.hostId && !tvHost) screen = <TvWelcome t={t} onSelf={() => setTvHost(true)} />;
  else if (!room.open) screen = <TvHome t={t} room={room} />;
  else if (room.trivia) screen = <TvTrivia t={t} room={room} game={room.trivia} />;
  else if (room.teams) screen = <TvTeams t={t} room={room} game={room.teams} />;
  else if (p.phase === "playing") screen = <TvSing key={p.itemId} room={room} itemId={p.itemId} paused={p.paused} taki={t} />;
  else if (p.phase === "upNext") screen = <TvUpNext t={t} room={room} itemId={p.itemId} deadline={p.deadline} offset={t.clockOffset} />;
  else if (p.phase === "results")
    screen = <TvResults room={room} playedId={p.playedId} votesClose={p.votesClose} deadline={p.deadline} offset={t.clockOffset} />;
  else if (p.phase === "reveal") screen = <TvReveal room={room} reveal={p.reveal} nextAt={p.nextAt} offset={t.clockOffset} />;
  else if (p.phase === "awards") screen = <TvAwards room={room} phase={p} offset={t.clockOffset} />;
  else if (p.phase === "tribune") screen = <TvTribune room={room} />;
  // Ya empezó la noche: mientras se prepara la que sigue (o la cola está vacía), la espera del modo libre.
  else if (room.started || room.settings.mode === "free" || room.settings.mode === "battle") screen = <FreeWait t={t} room={room} />;
  else screen = <TvLobby t={t} room={room} />;
  return (
    <>
      <ConnBadge state={t.state} />
      {/* Cada pantalla entra con un fundido (sin cortes de golpe entre fases). */}
      <div
        key={
          !room.open
            ? "home"
            : room.trivia
              ? triviaSceneKey(room)!
              : room.teams
                ? teamsSceneKey(room)!
                : p.phase === "playing" || p.phase === "upNext"
                  ? `${p.phase}-${p.itemId}`
                  : p.phase
        }
        className="tv-scene"
      >
        {screen}
      </div>
      {room.open && room.trivia && <TriviaMusic game={room.trivia} offset={t.clockOffset} />}
      <Toast msg={t.lastError} kind="err" />
      {/* Al cantar, el pie de la pantalla ya está lleno (avance y reacciones). */}
      {/* Lo que corre en segundo plano: solo con la sala tranquila, no en la noche. */}
      {(!room.open || p.phase === "lobby") && <ActivityBubble place="tv" />}
      {/* Al cantar no se ofrece: un clic sin querer sacaría a todos de la canción. */}
      {p.phase !== "playing" && (
        <>
          <AdminLink />
          <div className="tv-keys">Espacio: pausa · S: saltar · V: vista · A: biblioteca · D: debug</div>
        </>
      )}
    </>
  );
}

const qr = (data: string) => `/api/qr?data=${encodeURIComponent(data)}`;

/** «Esta noche se canta. ¿Quién manda?»: QR de anfitrión antes de abrir la sala. */
function TvWelcome({ t, onSelf }: { t: Taki; onSelf: () => void }) {
  const joinUrl = t.info?.joinUrl ?? "";
  const hostUrl = t.hostToken ? `${joinUrl}&host=${t.hostToken}` : "";
  const last = t.info?.lastHost;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Enter" && onSelf();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onSelf]);
  const steps = [
    "El anfitrión escanea y elige el modo de juego",
    "Aparece el código de la sala para todos",
    "Cada quien entra con su nombre y su color",
  ];
  return (
    <main className="tv welcome">
      <GenreBackdrop genre="neon" />
      <div className="welcome-body">
        <section className="col" style={{ gap: 24, maxWidth: 620 }}>
          <Logo size={44} />
          <h1 className="tv-hero">
            Esta noche se canta.
            <br />
            ¿Quién manda?
          </h1>
          <p className="soft" style={{ fontSize: 22, margin: 0 }}>
            Escanea este código para ser el <b style={{ color: "var(--gold)" }}>anfitrión</b>: eliges el modo de juego y controlas la cola.
            Después entran los demás.
          </p>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s} className={i === 0 ? "on" : ""}>
                <span>{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </section>
        <section className="welcome-qr col">
          <span className="eyebrow" style={{ color: "var(--gold)" }}>
            Solo para el anfitrión
          </span>
          {hostUrl && (
            <div className="tv-qr">
              <img src={qr(hostUrl)} alt="Código QR de anfitrión" data-testid="host-qr" data-url={hostUrl} />
            </div>
          )}
          {last && (
            <div className="row last-host">
              <Avatar name={last} color="var(--gold)" size={44} />
              <div className="col" style={{ gap: 2 }}>
                <b>La última vez mandó {last}</b>
                <span className="muted">Abre la app en tu celular para seguir</span>
              </div>
            </div>
          )}
        </section>
      </div>
      <p className="tv-hint" style={{ position: "relative", textAlign: "center" }}>
        Desde la compu también puedes elegir el modo con <kbd>Enter</kbd>
      </p>
    </main>
  );
}

/** «¿A qué jugamos hoy?»: refleja lo que el anfitrión elige en su celular (o se maneja con las flechas). */
function TvHome({ t, room }: { t: Taki; room: RoomView }) {
  const s = room.settings;
  const mode = modeOf(s.mode);
  const host = room.hostId ? room.players.find((p) => p.id === room.hostId) : null;
  const [focus, setFocus] = useState(0);
  const send = t.client.send.bind(t.client);

  useEffect(() => {
    if (host) return; // el anfitrión elige desde su celular
    const playable = MODES.filter((m) => !m.soon);
    const onKey = (e: KeyboardEvent) => {
      const i = playable.findIndex((m) => m.id === s.mode);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const n = playable[(i + (e.key === "ArrowRight" ? 1 : playable.length - 1)) % playable.length];
        send({ type: "configure", settings: { ...s, mode: n.id } });
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        setFocus((f) => (f + (e.key === "ArrowDown" ? 1 : CATEGORIES.length - 1)) % CATEGORIES.length);
      } else if (e.key === " ") {
        e.preventDefault();
        const id = CATEGORIES[focus].id;
        const on = s.categories.includes(id);
        const cats = on ? s.categories.filter((c) => c !== id) : [...s.categories, id];
        if (cats.length) send({ type: "configure", settings: { ...s, categories: cats } });
      } else if (e.key === "Enter") send({ type: "openRoom" });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [host, s, focus]);

  return (
    <main className="tv home" style={{ "--accent": mode.color } as CSSProperties}>
      <div className="tv-top">
        <Logo size={44} />
        <div className="row" style={{ gap: 16 }}>
          <span className="chip">{t.info?.librarySongs ?? 0} canciones listas</span>
          <span className="chip">
            Sala <b>{room.code}</b> · {inRoom(room).length} {inRoom(room).length === 1 ? "persona" : "personas"}
          </span>
        </div>
      </div>
      <h1 className="tv-title">¿A qué jugamos hoy?</h1>
      <div className="modes" role="radiogroup" aria-label="Modo de juego">
        {MODES.map((m) => {
          const on = m.id === s.mode;
          return (
            <div
              key={m.id}
              className={`mode ${on ? "on" : ""} ${m.soon ? "soon" : ""}`}
              role="radio"
              aria-checked={on}
              style={{ "--mc": m.color } as CSSProperties}
            >
              <span className="mode-ic">
                <Icon d={m.icon} size={30} color={m.color} />
              </span>
              {m.soon && <span className="soon-tag">PRÓXIMAMENTE</span>}
              <b>{m.name}</b>
              <span className="soft">{m.desc}</span>
              <span className="muted" style={{ marginTop: "auto" }}>
                {m.meta}
              </span>
            </div>
          );
        })}
      </div>
      <section className="tv-panel" style={{ flex: "none" }}>
        <div className="row">
          <h2 style={{ fontSize: 26, margin: 0 }}>Categorías</h2>
          <span className="muted">Elige una o varias y hacemos un mix</span>
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }} data-testid="tv-categories">
          {CATEGORIES.map((c, i) => (
            <span key={c.id} className={`pill ${!host && i === focus ? "focus" : ""}`} aria-pressed={s.categories.includes(c.id)}>
              {c.label}
            </span>
          ))}
        </div>
      </section>
      <div className="row">
        <span className="tv-hint grow">
          {host ? (
            <>
              <b style={{ color: "var(--gold)" }}>{host.name}</b> elige desde su celular
            </>
          ) : (
            "Flechas para elegir · Espacio marca la categoría · Enter empieza"
          )}
        </span>
        {!host && (
          <button className="btn btn-primary" onClick={() => send({ type: "openRoom" })} data-testid="tv-open">
            Empezar {mode.short}
          </button>
        )}
      </div>
    </main>
  );
}

function statusText(it: RoomView["queue"][number]) {
  const s = it.status;
  if (s.state === "ready") return "Lista";
  if (s.state === "failed") return `No se pudo: ${s.reason}`;
  const stage = {
    metadata: "Buscando",
    download: "Bajando",
    lyrics: "Buscando letra",
    instrumental: "Quitando la voz",
    melody: "Sacando la melodía",
  }[s.stage];
  return s.stage === "download" ? `${stage} ${s.pct}%` : `${stage}…`;
}

/** Sala y cola: código para entrar, quién está y qué sigue. */
function TvLobby({ t, room }: { t: Taki; room: RoomView }) {
  const joinUrl = t.info?.joinUrl ?? "";
  const hostUrl = t.hostToken ? `${joinUrl}&host=${t.hostToken}` : "";
  const name = (id: string) => room.players.find((p) => p.id === id);
  const host = room.hostId ? name(room.hostId) : null;
  const mode = modeOf(room.settings.mode);
  const next = room.queue[0];
  return (
    <main className="tv" style={{ ...themeVars(next?.song.genre), "--accent": mode.color } as CSSProperties}>
      <GenreBackdrop genre={next?.song.genre} />
      <div className="tv-top" style={{ position: "relative" }}>
        <Logo size={56} />
        <span className="chip">
          {mode.name} · {room.settings.categories.length} {room.settings.categories.length === 1 ? "categoría" : "categorías"}
        </span>
        <div className="row" style={{ gap: 16 }}>
          <span className="tv-hint">Código de la sala</span>
          <span className="tv-code" data-testid="room-code">
            {room.code}
          </span>
        </div>
      </div>
      <div className="tv-grid" style={{ position: "relative" }}>
        <section className="tv-panel" style={{ alignItems: "center", textAlign: "center" }}>
          <h2 className="tv-title">Entra desde tu celular</h2>
          {joinUrl && (
            <div className="tv-qr">
              <img src={qr(joinUrl)} alt="Código QR para entrar" />
            </div>
          )}
          <p className="tv-hint" data-testid="join-url">
            {joinUrl.replace(/^https?:\/\//, "")}
          </p>
          <p className="muted">Conéctate al mismo WiFi que esta compu.</p>
          {!host && hostUrl && (
            <div className="row" style={{ marginTop: "auto", textAlign: "left" }}>
              <div className="tv-qr small">
                <img src={qr(hostUrl)} alt="Código QR de anfitrión" data-testid="host-qr" data-url={hostUrl} />
              </div>
              <div className="col" style={{ gap: 4 }}>
                <b style={{ fontSize: 20 }}>¿Quién es el anfitrión?</b>
                <span className="soft">Escanea este código para manejar la noche desde tu celular.</span>
              </div>
            </div>
          )}
        </section>
        <section className="tv-panel">
          <div className="row">
            <h2 className="tv-title grow">En la sala ({inRoom(room).length})</h2>
            {host && (
              <span className="chip">
                Anfitrión: <b style={{ color: host.color }}>{host.name}</b>
              </span>
            )}
          </div>
          <div className="tv-players" data-testid="players">
            {inRoom(room).length === 0 && <span className="tv-hint">Todavía no hay nadie. ¡Escanea el código!</span>}
            {inRoom(room).map((p) => (
              <span key={p.id} className={`tv-player ${p.connected ? "" : "off"}`}>
                <i className="dot" style={{ color: p.color }} />
                {p.name}
              </span>
            ))}
          </div>
          <h3 style={{ fontSize: 28, marginTop: 12 }}>Cola ({room.queue.length})</h3>
          <div className="tv-list" data-testid="queue">
            {room.queue.length === 0 && <span className="tv-hint">Pega un link de YouTube desde tu celular para agregar canciones.</span>}
            {room.queue.map((it, i) => {
              const s = it.status;
              const pct = s.state === "preparing" ? (s.stage === "download" ? s.pct : null) : null;
              return (
                <div className="tv-item" key={it.id}>
                  <b className="muted" style={{ width: 28 }}>
                    {i + 1}
                  </b>
                  <div className="grow">
                    <div className="ellipsis">
                      <b>{it.song.title}</b> <span className="muted">· {it.song.artist}</span>
                      {(it.battle || it.singers.length > 1) && <span className="tag-duo">{it.battle ? "BATALLA" : "DÚO"}</span>}
                    </div>
                    <div className="row" style={{ gap: 8, fontSize: 16 }}>
                      {it.singers.map((s) => (
                        <span key={s} style={{ color: name(s)?.color }}>
                          {name(s)?.name}
                        </span>
                      ))}
                    </div>
                    {pct != null && (
                      <div className="bar" style={{ marginTop: 6 }}>
                        <i style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                  <span className="muted" style={{ fontSize: 16 }}>
                    {statusText(it)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: "auto" }}>
            {!room.started ? (
              <>
                <span className="tv-hint grow">El anfitrión empieza la noche desde su celular.</span>
                <button className="btn" onClick={() => t.client.send({ type: "startNight" })} disabled={room.queue.length === 0}>
                  Empezar desde la TV
                </button>
              </>
            ) : (
              <span className="tv-hint">Esperando que una canción esté lista…</span>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

function TvUpNext({ t, room, itemId, deadline, offset }: { t: Taki; room: RoomView; itemId: string; deadline: number; offset: number }) {
  const now = useNow(200);
  const it = room.queue.find((q) => q.id === itemId);
  // Entre batallas: la marquesina con la cuenta regresiva.
  if (it?.battle && it.singers.length >= 2) return <BattleNextWait t={t} room={room} it={it} deadline={deadline} offset={offset} />;
  const left = Math.max(0, deadline - (now + offset));
  const frac = left / 20000;
  const singers = it?.singers.map((s) => room.players.find((p) => p.id === s)).filter(Boolean) ?? [];
  return (
    <main className="tv upnext" style={themeVars(it?.song.genre) as CSSProperties}>
      <GenreBackdrop genre={it?.song.genre} />
      <div className="col upnext-body">
        {/* Foco en el personaje de quien sube, con el conteo alrededor. */}
        <div className="up-stars">
          {singers.map((p) => (
            <div key={p!.id} className="up-star" style={{ "--c": p!.color } as CSSProperties}>
              <svg className="up-ring" viewBox="0 0 320 320" aria-hidden="true">
                <circle cx="160" cy="160" r="150" stroke="var(--line)" />
                <circle
                  cx="160"
                  cy="160"
                  r="150"
                  stroke={p!.color}
                  strokeDasharray={942}
                  strokeDashoffset={942 * (1 - frac)}
                  transform="rotate(-90 160 160)"
                  strokeLinecap="round"
                />
              </svg>
              <CharacterArt kind={p!.character} color={p!.color} size={220} className="up-art" />
            </div>
          ))}
        </div>
        <span className="chip up-count" aria-label={`${Math.ceil(left / 1000)} segundos`}>
          {Math.ceil(left / 1000)} s
        </span>
        <span className="tv-hint up-kicker">{it?.battle ? "Batalla" : "Al escenario"}</span>
        <h1 className="tv-hero" data-testid="up-next">
          {singers.map((p, i) => (
            <span key={p!.id} style={{ color: p!.color }}>
              {i > 0 && <span className="soft">{it?.battle ? " vs " : " y "}</span>}
              {p!.name}
            </span>
          ))}
        </h1>
        <div className="glass up-song">
          <b>{it?.song.title}</b>
          <span className="muted">{it?.song.artist}</span>
        </div>
        <p className="tv-hint">
          {namesOf(room, it?.singers ?? [])}: toca «¡Estoy listo!» en tu celular. Si no, pasa la siguiente canción y no pierdes tu turno.
        </p>
      </div>
    </main>
  );
}
