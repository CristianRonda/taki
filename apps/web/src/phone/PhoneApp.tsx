import type { QueueItem, ReactionKind, RoomView, Song } from "@taki/protocol";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { useNow, useTaki, type Taki } from "../lib/useTaki";
import { ConnBadge, Logo, Toast, fmtTime } from "../ui/common";
import { REACTIONS, ReactionIcon } from "../ui/reactions";
import { Join } from "./Join";
import "./phone.css";

export function PhoneApp() {
  const t = useTaki("phone");
  const claimed = useRef(false);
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
        <Join room={t.room} error={joinError} onJoin={(name, color, gender) => t.client.send({ type: "join", name, color, gender })} />
      ) : (
        <Main t={t} room={t.room} meId={me.id} />
      )}
    </>
  );
}

function Main({ t, room, meId }: { t: Taki; room: RoomView; meId: string }) {
  const [tab, setTab] = useState<"queue" | "add" | "room">("add");
  const me = room.players.find((p) => p.id === meId)!;
  const isHost = room.hostId === meId;
  const current = room.phase.phase === "lobby" ? null : room.queue.find((q) => q.id === (room.phase as { itemId: string }).itemId);
  const singing = !!current?.singers.includes(meId);
  const send = t.client.send.bind(t.client);
  const [toast, setToast] = useState<{ message: string; at: number } | null>(null);

  useEffect(() => {
    if (t.lastAdded) {
      setToast({ message: `Agregada: ${t.lastAdded.title}`, at: t.lastAdded.at });
      setTab("queue");
    }
  }, [t.lastAdded]);

  return (
    <div className="ph" style={{ "--me": me.color } as CSSProperties}>
      <header className="ph-head">
        <Logo size={26} />
        <span className="chip" style={{ marginLeft: "auto" }} data-testid="me">
          <i className="dot" style={{ color: me.color, width: 10, height: 10 }} />
          {me.name}
          {isHost && <b style={{ color: "var(--gold)" }}>· Anfitrión</b>}
        </span>
      </header>

      {room.phase.phase === "upNext" && singing && (
        <YourTurn deadline={room.phase.deadline} offset={t.clockOffset} song={current!.song} onReady={() => send({ type: "ready" })} />
      )}
      {current && room.phase.phase === "playing" && (
        <NowPlaying room={room} item={current} canControl={singing || isHost} paused={room.phase.paused} send={send} />
      )}
      {current && room.phase.phase === "upNext" && !singing && (
        <div className="card muted">Esperando a {names(room, current.singers)}…</div>
      )}

      {isHost && !room.started && (
        <div className="card col">
          <b>Eres el anfitrión</b>
          <span className="soft">Cuando haya canciones en la cola, empieza la noche.</span>
          <button className="btn btn-primary" disabled={room.queue.length === 0} onClick={() => send({ type: "startNight" })}>
            Empezar la noche
          </button>
        </div>
      )}

      <nav className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "add"} onClick={() => setTab("add")}>
          Agregar
        </button>
        <button role="tab" aria-selected={tab === "queue"} onClick={() => setTab("queue")}>
          Cola ({room.queue.length})
        </button>
        {isHost && (
          <button role="tab" aria-selected={tab === "room"} onClick={() => setTab("room")}>
            Sala
          </button>
        )}
      </nav>

      {tab === "add" && <AddSong send={send} />}
      {tab === "queue" && <Queue room={room} meId={meId} isHost={isHost} send={send} />}
      {tab === "room" && isHost && <RoomTab room={room} meId={meId} send={send} />}

      {room.phase.phase === "playing" && !singing && current && (
        <ReactBar target={names(room, current.singers)} send={send} error={t.lastError} />
      )}

      {t.duplicate && (
        <div className="sheet-bg" onClick={t.clearDuplicate}>
          <div className="sheet" role="dialog" aria-label="Canción repetida" onClick={(e) => e.stopPropagation()}>
            <h2>«{t.duplicate.title}» ya está en la cola</h2>
            <p className="soft" style={{ margin: 0 }}>
              La va a cantar {t.duplicate.singers.join(" y ")}. ¿Quieres cantarla a dúo?
            </p>
            <button
              className="btn btn-primary"
              onClick={() => {
                send({ type: "joinDuo", itemId: t.duplicate!.itemId });
                t.clearDuplicate();
                setTab("queue");
              }}
            >
              Cantar a dúo
            </button>
            <button className="btn btn-ghost" onClick={t.clearDuplicate}>
              No, gracias
            </button>
          </div>
        </div>
      )}
      <Toast msg={toast} />
      <Toast msg={t.lastError && t.lastError.code !== "too_fast" ? t.lastError : null} kind="err" />
    </div>
  );
}

const names = (room: RoomView, ids: string[]) => ids.map((id) => room.players.find((p) => p.id === id)?.name ?? "?").join(" y ");

function YourTurn({ deadline, offset, song, onReady }: { deadline: number; offset: number; song: Song; onReady: () => void }) {
  const now = useNow(250);
  const left = Math.max(0, Math.ceil((deadline - now - offset) / 1000));
  useEffect(() => void navigator.vibrate?.([200, 100, 200]), []);
  return (
    <div className="card turn col" role="alert">
      <h1>¡Te toca!</h1>
      <span className="soft">
        {song.title} · {song.artist}
      </span>
      <button className="btn btn-primary big" onClick={onReady} data-testid="ready">
        ¡Estoy listo! ({left})
      </button>
      <span className="muted" style={{ fontSize: 13 }}>
        Si no respondes, tu canción baja un puesto.
      </span>
    </div>
  );
}

function NowPlaying({
  room,
  item,
  canControl,
  paused,
  send,
}: {
  room: RoomView;
  item: QueueItem;
  canControl: boolean;
  paused: boolean;
  send: Taki["client"]["send"];
}) {
  return (
    <div className="card col" data-testid="now-playing">
      <span className="muted" style={{ fontSize: 13 }}>
        {paused ? "EN PAUSA" : "SONANDO"}
      </span>
      <b className="ellipsis">{item.song.title}</b>
      <span className="soft">{names(room, item.singers)}</span>
      {canControl && (
        <div className="row">
          <button className="btn grow" onClick={() => send({ type: paused ? "resume" : "pause" })}>
            {paused ? "Seguir" : "Pausar"}
          </button>
          <button className="btn btn-danger" onClick={() => confirm("¿Saltar esta canción?") && send({ type: "skip" })}>
            Saltar
          </button>
        </div>
      )}
    </div>
  );
}

function AddSong({ send }: { send: Taki["client"]["send"] }) {
  const [url, setUrl] = useState("");
  const [q, setQ] = useState("");
  const [songs, setSongs] = useState<Song[]>([]);
  useEffect(() => {
    const t = setTimeout(
      () =>
        getJson<{ songs: Song[] }>(`/api/library/search?q=${encodeURIComponent(q)}`)
          .then((r) => setSongs(r.songs))
          .catch(() => {}),
      200,
    );
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="col">
      <form
        className="card col"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) {
            send({ type: "addSong", url: url.trim() });
            setUrl("");
          }
        }}
      >
        <b>Pega un link de YouTube</b>
        <input
          className="field"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://youtu.be/…"
          inputMode="url"
          name="url"
          autoComplete="off"
        />
        <button className="btn btn-primary" disabled={!url.trim()}>
          Agregar a la cola
        </button>
        <span className="muted" style={{ fontSize: 13 }}>
          En YouTube toca «Compartir» → «Copiar enlace» y pégalo aquí.
        </span>
      </form>
      <div className="card col">
        <b>Ya cantadas en esta compu</b>
        <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por canción o artista" name="search" />
        {songs.length === 0 && <span className="muted">{q ? "No hay resultados." : "Aquí aparecen las canciones que ya se bajaron."}</span>}
        {songs.map((s) => (
          <div className="row" key={s.id}>
            <div className="grow">
              <div className="ellipsis">
                <b>{s.title}</b>
              </div>
              <div className="muted ellipsis" style={{ fontSize: 14 }}>
                {s.artist} · {fmtTime(s.durationS)}
                {s.syncedLyrics ? "" : " · sin letra sincronizada"}
              </div>
            </div>
            <button className="btn btn-sm" onClick={() => send({ type: "addFromLibrary", songId: s.id })}>
              Agregar
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function statusBadge(it: QueueItem) {
  const s = it.status;
  if (s.state === "ready") return <span className="st-badge ready">Lista</span>;
  if (s.state === "failed") return <span className="st-badge failed">{s.reason}</span>;
  const label = { metadata: "Buscando…", download: `Bajando ${s.pct}%`, lyrics: "Buscando letra…", instrumental: "Quitando la voz…" }[
    s.stage
  ];
  return <span className="st-badge">{label}</span>;
}

function Queue({ room, meId, isHost, send }: { room: RoomView; meId: string; isHost: boolean; send: Taki["client"]["send"] }) {
  if (room.queue.length === 0) return <div className="card muted">La cola está vacía. ¡Agrega la primera!</div>;
  const playingId = room.phase.phase === "lobby" ? null : room.phase.itemId;
  return (
    <div className="col" data-testid="phone-queue">
      {room.queue.map((it, i) => {
        const mine = it.addedBy === meId;
        const singingIt = it.singers.includes(meId);
        const isCurrent = it.id === playingId;
        return (
          <div className={`card q-item ${singingIt ? "mine" : ""}`} key={it.id}>
            <span className="n">{i + 1}</span>
            <div className="grow">
              <div className="row" style={{ gap: 8 }}>
                <b className="grow ellipsis">{it.song.title}</b>
                {isCurrent ? <span className="st-badge ready">Ahora</span> : statusBadge(it)}
              </div>
              <div className="muted ellipsis" style={{ fontSize: 14 }}>
                {it.song.artist}
              </div>
              <div className="row" style={{ gap: 10, fontSize: 14, marginTop: 4 }}>
                {it.singers.map((s) => {
                  const p = room.players.find((x) => x.id === s);
                  return (
                    <span key={s} style={{ color: p?.color }}>
                      {p?.name}
                    </span>
                  );
                })}
                {it.bumped && <span className="muted">· bajó un puesto</span>}
              </div>
              {!isCurrent && (
                <div className="q-actions">
                  {!singingIt && it.singers.length < 2 && it.status.state !== "failed" && (
                    <button className="btn btn-sm" onClick={() => send({ type: "joinDuo", itemId: it.id })}>
                      Cantar a dúo
                    </button>
                  )}
                  {isHost && i > (playingId ? 1 : 0) && (
                    <button className="btn btn-sm" aria-label="Subir" onClick={() => send({ type: "moveItem", itemId: it.id, to: i - 1 })}>
                      ↑
                    </button>
                  )}
                  {isHost && i < room.queue.length - 1 && (
                    <button className="btn btn-sm" aria-label="Bajar" onClick={() => send({ type: "moveItem", itemId: it.id, to: i + 1 })}>
                      ↓
                    </button>
                  )}
                  {(mine || isHost) && (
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

function RoomTab({ room, meId, send }: { room: RoomView; meId: string; send: Taki["client"]["send"] }) {
  return (
    <div className="col">
      <div className="card col">
        <b>En la sala</b>
        {room.players.map((p) => (
          <div className="row" key={p.id}>
            <i className="dot" style={{ color: p.color, width: 10, height: 10 }} />
            <span className="grow">
              {p.name}
              {!p.connected && <span className="muted"> · desconectado</span>}
            </span>
            {p.id !== meId && (
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => confirm(`¿Pasarle el control a ${p.name}?`) && send({ type: "transferHost", to: p.id })}
              >
                Hacer anfitrión
              </button>
            )}
          </div>
        ))}
      </div>
      <a className="btn btn-ghost" href="/debug">
        Debug y logs
      </a>
    </div>
  );
}

function ReactBar({ target, send, error }: { target: string; send: Taki["client"]["send"]; error: Taki["lastError"] }) {
  const [cool, setCool] = useState(false);
  const react = (kind: ReactionKind) => {
    if (cool) return;
    send({ type: "react", kind });
    navigator.vibrate?.(30);
    setCool(true);
    setTimeout(() => setCool(false), 1000);
  };
  const tooFast = error?.code === "too_fast" && Date.now() - error.at < 1200;
  return (
    <div className="react-bar" data-testid="react-bar">
      <span className="react-hint">{tooFast ? "Espera un segundo" : `Reacciona a ${target}`}</span>
      {REACTIONS.map((r) => (
        <button
          key={r.kind}
          className="react-btn"
          style={{ color: r.color }}
          disabled={cool}
          onClick={() => react(r.kind)}
          aria-label={r.label}
        >
          <ReactionIcon kind={r.kind} size={30} />
          <span style={{ color: "var(--ink)" }}>{r.label}</span>
        </button>
      ))}
    </div>
  );
}
