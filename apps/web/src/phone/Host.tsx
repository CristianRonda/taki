// El celular del anfitrión: armar la noche y el menú para manejarla.
import type { CameraPreset, GameMode, RoomView, ScoreMode } from "@taki/protocol";
import { useRef, useState, type CSSProperties } from "react";
import { log } from "../lib/logger";
import { useNow, type Taki } from "../lib/useTaki";
import { CATEGORIES, MODES, SCORING, modeOf, namesOf } from "../lib/night";
import { Avatar, CROWN, Icon } from "../ui/bits";
import { GENRE_OPTIONS } from "./Add";
import { LyricsNudge } from "./Night";
import type { Send } from "./PhoneApp";

/** «Arma la noche»: modo de juego, categorías y puntaje. La TV muestra lo que elijas. */
export function HostSetup({ room, send, onDone }: { room: RoomView; send: Send; onDone: () => void }) {
  const s = room.settings;
  const mode = modeOf(s.mode);
  const set = (patch: Partial<typeof s>) => send({ type: "configure", settings: { ...s, ...patch } });
  const toggleCat = (id: string) => {
    const on = s.categories.includes(id);
    let cats = on ? s.categories.filter((c) => c !== id) : [...s.categories, id];
    if (!cats.length) cats = ["mix"];
    set({ categories: cats });
  };
  return (
    <div className="col setup" style={{ "--accent": mode.color } as CSSProperties} data-testid="host-setup">
      <header className="col" style={{ gap: 4 }}>
        <span className="host-tag big">
          <Icon d={CROWN} size={14} color="var(--gold)" width={2.4} /> Eres el anfitrión
        </span>
        <h1 style={{ margin: 0 }}>Arma la noche</h1>
        <span className="muted">La TV muestra lo que elijas aquí</span>
      </header>
      <section className="col" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Modo de juego</h2>
        <div className="mode-list" role="radiogroup" aria-label="Modo de juego">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={m.id === s.mode}
              disabled={m.soon}
              className="mode-opt"
              style={{ "--mc": m.color } as CSSProperties}
              onClick={() => set({ mode: m.id as GameMode })}
            >
              <span className="mode-ic">
                <Icon d={m.icon} size={22} color={m.color} width={2} />
              </span>
              <span className="col grow" style={{ gap: 0, textAlign: "left" }}>
                <b>{m.name}</b>
                <span className="muted" style={{ fontSize: 13 }}>
                  {m.sub}
                </span>
              </span>
              <span className="radio" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
      <section className="col" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Categorías</h2>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" className="pill" aria-pressed={s.categories.includes(c.id)} onClick={() => toggleCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      </section>
      <section className="col" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Puntaje</h2>
        <ScoringPicker value={s.scoring} onPick={(v) => set({ scoring: v })} />
      </section>
      <button
        className="btn btn-primary big"
        onClick={() => {
          if (!room.open) send({ type: "openRoom" });
          log("info", "Noche configurada", { mode: s.mode, categories: s.categories, scoring: s.scoring });
          onDone();
        }}
        data-testid="open-for-all"
      >
        {room.open ? "Listo" : "Abrir la sala para todos →"}
      </button>
    </div>
  );
}

function ScoringPicker({ value, onPick }: { value: ScoreMode; onPick: (v: ScoreMode) => void }) {
  return (
    <div className="seg three" role="radiogroup" aria-label="Cómo se combinan voz y público">
      {SCORING.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          aria-selected={value === o.id}
          onClick={() => onPick(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const CAMS: { id: CameraPreset; label: string }[] = [
  { id: "front", label: "Frente" },
  { id: "singer", label: "Quien canta" },
  { id: "side", label: "De lado" },
  { id: "crowd", label: "Público" },
  { id: "free", label: "Libre" },
];

/** Menú del anfitrión: ahora suena, cola para ordenar, escenario, puntaje, personas y Los Premios. */
export function HostMenu({ t, room, meId, send, onSetup }: { t: Taki; room: RoomView; meId: string; send: Send; onSetup: () => void }) {
  const p = room.phase;
  const nowId = p.phase === "playing" || p.phase === "upNext" ? p.itemId : null;
  const now = nowId ? room.queue.find((q) => q.id === nowId) : null;
  const paused = p.phase === "playing" && p.paused;
  const [people, setPeople] = useState(false);
  const [pass, setPass] = useState(false);
  const cam = room.camera;
  const setCam = (patch: Partial<typeof cam>) => send({ type: "setCamera", camera: { ...cam, ...patch } });
  const canAwards = room.history.some((h) => !h.skipped) && ["lobby", "results", "tribune"].includes(p.phase);

  return (
    <div className="col host-menu" data-testid="host-menu">
      <section className="card col" aria-label="Ahora suena">
        <span className="eyebrow muted">Ahora suena</span>
        {now ? (
          <b className="ellipsis">
            {now.song.title} · {namesOf(room, now.singers)}
          </b>
        ) : (
          <span className="muted">Nada todavía</span>
        )}
        {p.phase === "playing" && now && <SongProgress t={t} room={room} durationS={now.song.durationS} paused={paused} />}
        <div className="row">
          <button
            className="btn btn-primary grow"
            disabled={p.phase !== "playing"}
            onClick={() => send({ type: paused ? "resume" : "pause" })}
          >
            {paused ? "Seguir" : "Pausar"}
          </button>
          <button className="btn grow" disabled={p.phase !== "playing"} onClick={() => send({ type: "restart" })}>
            Reiniciar
          </button>
          <button
            className="btn grow"
            disabled={!["playing", "upNext", "results", "reveal"].includes(p.phase)}
            onClick={() => send({ type: "skip" })}
          >
            Saltar
          </button>
        </div>
        {p.phase === "playing" && now && <LyricsNudge t={t} songId={now.song.id} />}
        <div className="col" style={{ gap: 6 }}>
          <span className="muted" style={{ fontSize: 13 }}>
            Vista en la TV
          </span>
          <div className="seg" role="radiogroup" aria-label="Vista en la TV">
            <button type="button" aria-selected={room.stage === "classic"} onClick={() => send({ type: "setStage", view: "classic" })}>
              Clásica
            </button>
            <button type="button" aria-selected={room.stage === "stage3d"} onClick={() => send({ type: "setStage", view: "stage3d" })}>
              Escenario 3D
            </button>
          </div>
          {room.stage === "stage3d" && (
            <>
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }} role="radiogroup" aria-label="Cámara">
                {CAMS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="pill"
                    aria-pressed={cam.preset === c.id}
                    onClick={() => setCam({ preset: c.id })}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {cam.preset === "free" && <CameraPad yaw={cam.yaw} pitch={cam.pitch} zoom={cam.zoom} onChange={setCam} />}
            </>
          )}
          <span className="muted" style={{ fontSize: 13 }}>
            Voz guía (la original, bajito)
          </span>
          <div className="seg three" role="radiogroup" aria-label="Voz guía">
            {(
              [
                ["off", "Sin voz"],
                ["low", "Baja"],
                ["high", "Alta"],
              ] as const
            ).map(([id, l]) => (
              <button key={id} type="button" aria-selected={room.guide === id} onClick={() => send({ type: "setGuide", level: id })}>
                {l}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="card col">
        <h2 style={{ margin: 0 }}>Cola · arrastra para ordenar</h2>
        <DragQueue room={room} nowId={nowId} send={send} />
      </section>

      <section className="card col">
        <h2 style={{ margin: 0 }}>Puntaje de la noche</h2>
        <ScoringPicker
          value={room.settings.scoring}
          onPick={(v) => send({ type: "configure", settings: { ...room.settings, scoring: v } })}
        />
        <button className="btn btn-ghost" onClick={onSetup}>
          Cambiar modo y categorías
        </button>
      </section>

      <div className="row">
        <button className="btn grow" onClick={() => setPass((x) => !x)}>
          <Icon d={CROWN} size={18} color="var(--gold)" width={2.4} /> Pasar anfitrión a…
        </button>
        <button className="btn grow" onClick={() => setPeople((x) => !x)}>
          Personas ({room.players.length})
        </button>
      </div>
      {(people || pass) && (
        <div className="card col">
          {room.players.map((pl) => (
            <div className="row" key={pl.id}>
              <Avatar name={pl.name} color={pl.color} character={pl.character} size={30} />
              <span className="grow">
                {pl.name}
                {pl.id === meId && <span className="muted"> · tú</span>}
                {!pl.connected && <span className="muted"> · desconectado</span>}
              </span>
              {pl.id !== meId && (pass || people) && (
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() => confirm(`¿Pasarle el control a ${pl.name}?`) && send({ type: "transferHost", to: pl.id })}
                >
                  Hacer anfitrión
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {p.phase === "awards" || p.phase === "tribune" ? (
        <button className="btn btn-primary" onClick={() => send({ type: "closeAwards" })}>
          Cerrar Los Premios
        </button>
      ) : (
        <button className="btn btn-primary" disabled={!canAwards} onClick={() => send({ type: "startAwards" })} data-testid="start-awards">
          Empezar Los Premios
        </button>
      )}
      <a className="btn btn-ghost" href="/debug">
        Debug y logs
      </a>
    </div>
  );
}

/** Mover la cámara libre con el dedo (giro) y dos botones de zoom. */
function CameraPad({
  yaw,
  pitch,
  zoom,
  onChange,
}: {
  yaw: number;
  pitch: number;
  zoom: number;
  onChange: (c: { yaw?: number; pitch?: number; zoom?: number }) => void;
}) {
  const start = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const last = useRef(0);
  return (
    <div className="col" style={{ gap: 6 }}>
      <div
        className="cam-pad"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, y: e.clientY, yaw, pitch };
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || Date.now() - last.current < 120) return;
          last.current = Date.now();
          onChange({
            yaw: Math.max(-180, Math.min(180, s.yaw + (e.clientX - s.x) * 0.6)),
            pitch: Math.max(0, Math.min(60, s.pitch - (e.clientY - s.y) * 0.3)),
          });
        }}
        onPointerUp={() => (start.current = null)}
      >
        Arrastra para girar · {Math.round(yaw)}°
      </div>
      <div className="row">
        <button className="btn btn-sm grow" onClick={() => onChange({ zoom: Math.max(0.5, zoom - 0.25) })}>
          Alejar
        </button>
        <button className="btn btn-sm grow" onClick={() => onChange({ zoom: Math.min(2, zoom + 0.25) })}>
          Acercar
        </button>
      </div>
    </div>
  );
}

/** Cola que se ordena arrastrando (con el dedo), quitar y corregir el género. */
function DragQueue({ room, nowId, send }: { room: RoomView; nowId: string | null; send: Send }) {
  const [drag, setDrag] = useState<{ id: string; y: number; dy: number } | null>(null);
  const [editGenre, setEditGenre] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const first = nowId ? 1 : 0;
  const targetIndex = (id: string, dy: number) => {
    const from = room.queue.findIndex((q) => q.id === id);
    const h = rows.current.get(id)?.offsetHeight ?? 56;
    return Math.max(first, Math.min(room.queue.length - 1, from + Math.round(dy / (h + 8))));
  };
  return (
    <ul className="drag-list">
      {room.queue.map((it, i) => {
        const locked = it.id === nowId;
        const d = drag?.id === it.id ? drag.dy : 0;
        return (
          <li
            key={it.id}
            ref={(el) => {
              if (el) rows.current.set(it.id, el);
            }}
            className={`drag-row ${drag?.id === it.id ? "dragging" : ""}`}
            style={{ transform: d ? `translateY(${d}px)` : undefined }}
          >
            <span
              className="handle"
              aria-label="Arrastrar para ordenar"
              style={{ visibility: locked ? "hidden" : "visible" }}
              onPointerDown={(e) => {
                if (locked) return;
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                setDrag({ id: it.id, y: e.clientY, dy: 0 });
              }}
              onPointerMove={(e) => drag?.id === it.id && setDrag({ ...drag, dy: e.clientY - drag.y })}
              onPointerUp={() => {
                if (drag?.id !== it.id) return;
                const to = targetIndex(it.id, drag.dy);
                if (to !== i) send({ type: "moveItem", itemId: it.id, to });
                setDrag(null);
              }}
            >
              <Icon d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01" size={18} color="var(--ink-faint)" />
            </span>
            <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
              <b className="ellipsis">{it.song.title}</b>
              <span className="muted ellipsis" style={{ fontSize: 13 }}>
                {namesOf(room, it.singers)}
                {it.singers.length > 1 ? (it.battle ? " · batalla" : " · dúo") : ""}
                {locked ? " · sonando" : ""}
              </span>
              {editGenre === it.id && (
                <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                  {GENRE_OPTIONS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className="pill"
                      aria-pressed={it.song.genre === g.id}
                      onClick={() => {
                        send({ type: "setGenre", songId: it.song.id, genre: g.id });
                        setEditGenre(null);
                      }}
                    >
                      {g.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="pill"
                    onClick={() => (send({ type: "setGenre", songId: it.song.id, genre: null }), setEditGenre(null))}
                  >
                    Neón Taki
                  </button>
                </div>
              )}
            </div>
            {it.status.state === "ready" && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label="Cambiar género"
                onClick={() => setEditGenre(editGenre === it.id ? null : it.id)}
              >
                ♪
              </button>
            )}
            {!locked && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label="Quitar de la cola"
                onClick={() => send({ type: "removeItem", itemId: it.id })}
              >
                ✕
              </button>
            )}
          </li>
        );
      })}
      {room.queue.length === 0 && <li className="muted">La cola está vacía.</li>}
    </ul>
  );
}

/** Por dónde va la canción (con la posición que manda la TV). */
function SongProgress({ t, room, durationS, paused }: { t: Taki; room: RoomView; durationS: number; paused: boolean }) {
  const now = useNow(500);
  const pos = room.position;
  if (!pos || !durationS) return null;
  const ms = pos.posMs + (paused ? 0 : now + t.clockOffset - pos.at);
  const pct = Math.min(100, Math.max(0, ms / (durationS * 10)));
  return (
    <div
      className="bar"
      aria-label="Avance de la canción"
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: `${pct}%`, background: "var(--gold)", transition: "none" }} />
    </div>
  );
}
