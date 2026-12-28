// El celular del anfitrión: armar la noche y el menú para manejarla.
import type { CameraPreset, GameMode, RoomView, ScoreMode } from "@taki/protocol";
import { useRef, type CSSProperties } from "react";
import { log } from "../lib/logger";
import type { Taki } from "../lib/useTaki";
import { CATEGORIES, MODES, SCORING, inRoom, modeOf } from "../lib/night";
import { Avatar, CROWN, Icon } from "../ui/bits";
import { LyricsNudge } from "./Night";
import type { Send } from "./PhoneApp";
import { ask } from "../ui/Ask";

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
        <VotingSwitch on={s.voting} onToggle={(v) => set({ voting: v })} />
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
    <>
      <ScoringButtons value={value} onPick={onPick} />
      {value === "public" && (
        <span className="muted" style={{ fontSize: 13 }} data-testid="scoring-public-hint">
          Sin micrófono: en los celulares no se mide la voz.
        </span>
      )}
    </>
  );
}

function ScoringButtons({ value, onPick }: { value: ScoreMode; onPick: (v: ScoreMode) => void }) {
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

/** «Sin votación»: apaga las estrellas, el voto por ronda y Los Premios. */
function VotingSwitch({ on, onToggle }: { on: boolean; onToggle: (v: boolean) => void }) {
  return (
    <label className="hm-switch">
      <span className="col grow" style={{ gap: 1 }}>
        <b>Votación del público</b>
        <span className="hm-faint">{on ? "Estrellas, voto por ronda y Los Premios" : "Apagada: solo cuenta la voz"}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="sw"
        checked={on}
        onChange={(e) => onToggle(e.target.checked)}
        data-testid="voting-switch"
      />
    </label>
  );
}

const CAMS: { id: CameraPreset; label: string }[] = [
  { id: "front", label: "Frente" },
  { id: "singer", label: "Quien canta" },
  { id: "side", label: "De lado" },
  { id: "crowd", label: "Público" },
  { id: "free", label: "Libre" },
];

// Íconos de la hoja (trazos de 24×24).
const I = {
  mode: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  score: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z",
  vote: "M7 10v11M15 5.9L14 10h5.8a2 2 0 0 1 2 2.3l-1.4 7a2 2 0 0 1-2 1.7H7V10l4-8a3 3 0 0 1 4 3.9z",
  people:
    "M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM22 20v-1a4 4 0 0 0-3-3.9M16 4.1a3.5 3.5 0 0 1 0 6.8",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  tv: "M3 5h18v12H3zM8 21h8M12 17v4",
  cam: "M3 8h4l2-3h6l2 3h4v11H3zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  guide: "M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14",
  bug: "M9 7a3 3 0 0 1 6 0M6 10h12v4a6 6 0 0 1-12 0zM2 13h4M18 13h4M4 7l3 3M20 7l-3 3M4 20l3-3M20 20l-3-3",
  chevron: "M9 6l6 6-6 6",
};

/** Un ícono en su cuadrito de color: distingue cada ajuste de un vistazo. */
function Tile({ d, c }: { d: string; c: string }) {
  return (
    <span className="hm-tile" style={{ "--tc": c } as CSSProperties} aria-hidden="true">
      <Icon d={d} size={18} width={2.1} />
    </span>
  );
}

/** El título de un grupo, con su ícono. */
function GroupHead({ d, children }: { d: string; children: React.ReactNode }) {
  return (
    <h3 className="hm-ghead">
      <Icon d={d} size={14} width={2.4} />
      {children}
    </h3>
  );
}

/** La hoja del anfitrión (la corona de la barra): la noche, sus acciones, personas y la TV, en listas compactas con íconos. Pausar y saltar van en el escenario; ordenar, en la cola. */
export function HostMenu({ t, room, meId, send, onSetup }: { t: Taki; room: RoomView; meId: string; send: Send; onSetup: () => void }) {
  const p = room.phase;
  const nowId = p.phase === "playing" || p.phase === "upNext" ? p.itemId : null;
  const now = nowId ? room.queue.find((q) => q.id === nowId) : null;
  // Primero tú, luego quienes están en línea; los quitados no salen.
  const people = inRoom(room).sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || Number(b.connected) - Number(a.connected));
  const online = people.filter((x) => x.connected).length;
  const cam = room.camera;
  const setCam = (patch: Partial<typeof cam>) => send({ type: "setCamera", camera: { ...cam, ...patch } });
  const canAwards = room.history.some((h) => !h.skipped) && ["lobby", "results", "tribune"].includes(p.phase);
  const canEnd = room.teams ? room.teams.rounds.some((r) => r.scores.length > 0) : room.history.some((h) => !h.skipped);
  const configure = (patch: Partial<RoomView["settings"]>) => send({ type: "configure", settings: { ...room.settings, ...patch } });
  const awardsOpen = p.phase === "awards" || p.phase === "tribune";

  return (
    <div className="col host-menu" data-testid="host-menu">
      <section className="hm-group" aria-label="La noche">
        <GroupHead d={I.mode}>La noche</GroupHead>
        <div className="hm-list">
          <button type="button" className="hm-row hm-tap" onClick={onSetup} aria-label="Cambiar modo y categorías">
            <Tile d={I.mode} c="var(--brand)" />
            <span className="col grow hm-text">
              <b className="ellipsis">{modeOf(room.settings.mode).name}</b>
              <span className="hm-faint">Cambiar modo y categorías</span>
            </span>
            <Icon d={I.chevron} size={18} color="var(--ink-muted)" />
          </button>
          <div className="hm-row hm-stack">
            <div className="row" style={{ gap: 12, alignItems: "center" }}>
              <Tile d={I.score} c="var(--gold)" />
              <b className="grow">Cómo se califica</b>
            </div>
            <ScoringPicker value={room.settings.scoring} onPick={(v) => configure({ scoring: v })} />
          </div>
          <label className="hm-row">
            <Tile d={I.vote} c="var(--lime)" />
            <span className="col grow hm-text">
              <b>Votación del público</b>
              <span className="hm-faint">{room.settings.voting ? "Estrellas, rondas y Los Premios" : "Apagada: solo cuenta la voz"}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="sw"
              checked={room.settings.voting}
              onChange={(e) => configure({ voting: e.target.checked })}
              data-testid="voting-switch"
            />
          </label>
        </div>
        <div className="hm-actions">
          {awardsOpen ? (
            <button type="button" className="hm-action primary" onClick={() => send({ type: "closeAwards" })}>
              <Icon d={I.trophy} size={20} />
              Cerrar Los Premios
            </button>
          ) : (
            <button
              type="button"
              className="hm-action primary"
              disabled={!canAwards}
              onClick={() => send({ type: "startAwards" })}
              data-testid="start-awards"
            >
              <Icon d={I.trophy} size={20} />
              {room.settings.voting ? "Empezar Los Premios" : "Ver los resultados"}
            </button>
          )}
          {canEnd && p.phase !== "tribune" && (
            <button
              type="button"
              className="hm-action"
              onClick={async () =>
                (await ask("¿Terminar la noche?", { detail: "Se vacía la cola y salen los resultados.", ok: "Terminar", danger: true })) &&
                send({ type: "endNight" })
              }
              data-testid="end-night"
            >
              <Icon d={I.moon} size={20} />
              Terminar la noche
            </button>
          )}
        </div>
      </section>

      <section className="hm-group" aria-label="Personas">
        <GroupHead d={I.people}>
          Personas · {people.length}
          {online < people.length && <span className="hm-faint"> · {online} en línea</span>}
        </GroupHead>
        <ul className="hm-list hm-people">
          {people.map((pl) => {
            const me = pl.id === meId;
            return (
              <li key={pl.id} className={`hm-row hm-person ${pl.connected ? "" : "off"}`} data-testid={`person-${pl.name}`}>
                <Avatar name={pl.name} color={pl.color} character={pl.character} size={34} />
                <span className="col grow hm-text">
                  <b className="ellipsis">{pl.name}</b>
                  <span className="hm-status">
                    <i aria-hidden="true" />
                    {me ? "Tú · anfitrión" : pl.connected ? "En línea" : "Desconectado"}
                  </span>
                </span>
                {!me && (
                  <>
                    <button
                      type="button"
                      className="hm-ic"
                      aria-label={`Hacer anfitrión a ${pl.name}`}
                      title="Hacer anfitrión"
                      onClick={async () =>
                        (await ask(`¿Pasarle el control a ${pl.name}?`, { ok: "Dárselo" })) && send({ type: "transferHost", to: pl.id })
                      }
                    >
                      <Icon d={CROWN} size={17} color="var(--gold)" width={2.2} />
                    </button>
                    <button
                      type="button"
                      className="hm-ic danger"
                      aria-label={`Quitar a ${pl.name}`}
                      title="Quitar de la sala"
                      onClick={async () =>
                        (await ask(`¿Sacar a ${pl.name} de la sala?`, { ok: "Sacar", danger: true })) &&
                        send({ type: "kickPlayer", player: pl.id })
                      }
                      data-testid={`kick-${pl.name}`}
                    >
                      <Icon d="M6 6l12 12M18 6L6 18" size={17} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="hm-group" aria-label="La TV">
        <GroupHead d={I.tv}>La TV</GroupHead>
        {p.phase === "playing" && now && <LyricsNudge t={t} songId={now.song.id} />}
        <div className="hm-list">
          <div className="hm-row">
            <Tile d={I.tv} c="var(--brand-2)" />
            <b className="grow">Vista</b>
            <div className="seg hm-seg" role="radiogroup" aria-label="Vista en la TV">
              <button type="button" aria-selected={room.stage === "classic"} onClick={() => send({ type: "setStage", view: "classic" })}>
                Clásica
              </button>
              <button type="button" aria-selected={room.stage === "stage3d"} onClick={() => send({ type: "setStage", view: "stage3d" })}>
                3D
              </button>
            </div>
          </div>
          {room.stage === "stage3d" && (
            <div className="hm-row hm-stack">
              <div className="row" style={{ gap: 12, alignItems: "center" }}>
                <Tile d={I.cam} c="var(--brand-3)" />
                <b className="grow">Cámara</b>
              </div>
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
            </div>
          )}
          <div className="hm-row">
            <Tile d={I.guide} c="var(--coral)" />
            <span className="col grow hm-text">
              <b>Voz guía</b>
              <span className="hm-faint">La original, bajito</span>
            </span>
            <div className="seg three hm-seg" role="radiogroup" aria-label="Voz guía">
              {(
                [
                  ["off", "No"],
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
        </div>
      </section>

      <a className="hm-list hm-row hm-tap" href="/debug">
        <Tile d={I.bug} c="var(--ink-muted)" />
        <b className="grow">Debug y logs</b>
        <Icon d={I.chevron} size={18} color="var(--ink-muted)" />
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
