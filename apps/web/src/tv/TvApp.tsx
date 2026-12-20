import type { RoomView } from "@taki/protocol";
import { useEffect, useState } from "react";
import { log } from "../lib/logger";
import { useNow, useTaki } from "../lib/useTaki";
import { ConnBadge, Logo, Toast } from "../ui/common";
import { TvDoctor } from "./TvDoctor";
import { TvSing } from "./TvSing";
import "./tv.css";

export function TvApp() {
  // El clic en «Abrir la sala» también le da permiso al navegador para reproducir audio.
  const [open, setOpen] = useState(sessionStorage.getItem("taki.tv.open") === "1");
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
  return <TvRoom />;
}

function TvRoom() {
  const t = useTaki("tv");
  const { room } = t;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!room) return;
      if (e.key === " " && room.phase.phase === "playing") {
        e.preventDefault();
        t.client.send({ type: room.phase.paused ? "resume" : "pause" });
      } else if (e.key.toLowerCase() === "s" && room.phase.phase !== "lobby") t.client.send({ type: "skip" });
      else if (e.key.toLowerCase() === "d") window.open("/debug", "_blank");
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
  return (
    <>
      <ConnBadge state={t.state} />
      {p.phase === "playing" ? (
        <TvSing key={p.itemId} room={room} itemId={p.itemId} paused={p.paused} taki={t} />
      ) : p.phase === "upNext" ? (
        <TvUpNext room={room} itemId={p.itemId} deadline={p.deadline} offset={t.clockOffset} />
      ) : (
        <TvLobby
          room={room}
          joinUrl={t.info?.joinUrl ?? ""}
          hostToken={t.hostToken}
          onStart={() => t.client.send({ type: "startNight" })}
        />
      )}
      <Toast msg={t.lastError} kind="err" />
      <div className="tv-keys">Espacio: pausa · S: saltar · D: debug</div>
    </>
  );
}

const qr = (data: string) => `/api/qr?data=${encodeURIComponent(data)}`;

function statusText(it: RoomView["queue"][number]) {
  const s = it.status;
  if (s.state === "ready") return "Lista";
  if (s.state === "failed") return `No se pudo: ${s.reason}`;
  const stage = { metadata: "Buscando", download: "Bajando", lyrics: "Buscando letra", instrumental: "Quitando la voz" }[s.stage];
  return s.stage === "download" ? `${stage} ${s.pct}%` : `${stage}…`;
}

function TvLobby({
  room,
  joinUrl,
  hostToken,
  onStart,
}: {
  room: RoomView;
  joinUrl: string;
  hostToken: string | null;
  onStart: () => void;
}) {
  const name = (id: string) => room.players.find((p) => p.id === id);
  const hostUrl = hostToken ? `${joinUrl}&host=${hostToken}` : "";
  const host = room.hostId ? name(room.hostId) : null;
  return (
    <main className="tv">
      <div className="tv-top">
        <Logo size={56} />
        <div className="row" style={{ gap: 16 }}>
          <span className="tv-hint">Código de la sala</span>
          <span className="tv-code" data-testid="room-code">
            {room.code}
          </span>
        </div>
      </div>
      <div className="tv-grid">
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
            <h2 className="tv-title grow">En la sala ({room.players.length})</h2>
            {host && (
              <span className="chip">
                Anfitrión: <b style={{ color: host.color }}>{host.name}</b>
              </span>
            )}
          </div>
          <div className="tv-players" data-testid="players">
            {room.players.length === 0 && <span className="tv-hint">Todavía no hay nadie. ¡Escanea el código!</span>}
            {room.players.map((p) => (
              <span key={p.id} className={`tv-player ${p.connected ? "" : "off"}`}>
                <i className="dot" style={{ color: p.color }} />
                {p.name}
              </span>
            ))}
          </div>
          <h3 style={{ fontSize: 28, marginTop: 12 }}>Cola ({room.queue.length})</h3>
          <div className="tv-list" data-testid="queue">
            {room.queue.length === 0 && <span className="tv-hint">Pega un link de YouTube desde tu celular para agregar canciones.</span>}
            {room.queue.map((it, i) => (
              <div className="tv-item" key={it.id}>
                <b className="muted" style={{ width: 28 }}>
                  {i + 1}
                </b>
                <div className="grow">
                  <div className="ellipsis">
                    <b>{it.song.title}</b> <span className="muted">· {it.song.artist}</span>
                  </div>
                  <div className="row" style={{ gap: 8, fontSize: 16 }}>
                    {it.singers.map((s) => (
                      <span key={s} style={{ color: name(s)?.color }}>
                        {name(s)?.name}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="muted" style={{ fontSize: 16 }}>
                  {statusText(it)}
                </span>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: "auto" }}>
            {!room.started ? (
              <>
                <span className="tv-hint grow">El anfitrión empieza la noche desde su celular.</span>
                <button className="btn" onClick={onStart} disabled={room.queue.length === 0}>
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

function TvUpNext({ room, itemId, deadline, offset }: { room: RoomView; itemId: string; deadline: number; offset: number }) {
  const now = useNow(200);
  const it = room.queue.find((q) => q.id === itemId);
  const left = Math.max(0, deadline - (now + offset));
  const frac = left / 20000;
  const singers = it?.singers.map((s) => room.players.find((p) => p.id === s)).filter(Boolean) ?? [];
  const color = singers[0]?.color ?? "var(--brand)";
  return (
    <main className="tv upnext">
      <div className="col" style={{ alignItems: "center", gap: 24 }}>
        <span className="tv-hint">Le toca a</span>
        <h1 className="tv-hero" data-testid="up-next">
          {singers.map((p, i) => (
            <span key={p!.id} style={{ color: p!.color }}>
              {i > 0 && <span className="soft"> y </span>}
              {p!.name}
            </span>
          ))}
        </h1>
        <p className="tv-title soft">
          {it?.song.title} <span className="muted">· {it?.song.artist}</span>
        </p>
        <svg className="ring" viewBox="0 0 220 220" aria-label={`${Math.ceil(left / 1000)} segundos`}>
          <circle cx="110" cy="110" r="96" stroke="var(--surface-2)" />
          <circle
            cx="110"
            cy="110"
            r="96"
            stroke={color}
            strokeDasharray={603}
            strokeDashoffset={603 * (1 - frac)}
            transform="rotate(-90 110 110)"
            strokeLinecap="round"
            style={{ transition: "stroke-dashoffset .2s linear" }}
          />
          <text x="110" y="128" textAnchor="middle" fill="var(--ink)" style={{ font: "700 56px var(--font-display)" }}>
            {Math.ceil(left / 1000)}
          </text>
        </svg>
        <p className="tv-hint">Toca «¡Estoy listo!» en tu celular. Si no, pasa la siguiente canción.</p>
      </div>
    </main>
  );
}
