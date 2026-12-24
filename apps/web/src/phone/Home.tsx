// La pantalla principal del celular (opción D del canvas «Pantalla del celular»):
// el escenario arriba, la cola en una hoja que asoma desde abajo y una barra fija
// con Mi noche · + · Anfitrión. Lo demás se abre encima y se cierra con la ✕.
import type { QueueItem, ReactionKind, RoomView, Song } from "@taki/protocol";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { themeOf } from "../lib/genre";
import { modeOf, namesOf } from "../lib/night";
import { useNow, type Taki } from "../lib/useTaki";
import { Icon } from "../ui/bits";
import { fmtTime } from "../ui/common";
import { REACTIONS, ReactionIcon } from "../ui/reactions";
import { VoteCard } from "./Night";
import type { Send } from "./PhoneApp";

const PLUS = "M12 5v14M5 12h14";
const PLAY = "M7 4.5l12 7.5-12 7.5z";
const SKIP = "M5 5l10 7-10 7zM19 5v14";
const RESTART = "M4 4v6h6M4.5 15a8 8 0 1 0 2-8.5L4 10";
const CROWN_D = "M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z";
const CLOSE = "M6 6l12 12M18 6L6 18";

/** La carátula de la canción; sin carátula, el degradado de su género. */
export function SongArt({ song, size, className = "" }: { song: Song; size: number; className?: string }) {
  const th = themeOf(song.genre);
  const style = {
    width: size,
    height: size,
    "--t1": `var(--genre-${th.token}-1)`,
    "--t2": `var(--genre-${th.token}-2)`,
  } as CSSProperties;
  return song.cover ? (
    <img className={`art ${className}`} src={song.cover} alt="" style={style} />
  ) : (
    <span className={`art ${className}`} style={style} aria-hidden="true" />
  );
}

/** Lo que suena ahora: carátula grande, controles del anfitrión, reacciones y el voto secreto. */
export function NowStage({ room, item, t, meId, isHost }: { room: RoomView; item: QueueItem; t: Taki; meId: string; isHost: boolean }) {
  const send = t.client.send.bind(t.client);
  const [cool, setCool] = useState(false);
  const [mine, setMine] = useState<Record<ReactionKind, number>>({ fire: 0, clap: 0, dale: 0, boo: 0 });
  const [last, setLast] = useState("");
  const now = useNow(500);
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
  const playing = room.phase.phase === "playing";
  const paused = room.phase.phase === "playing" && room.phase.paused;
  const tooFast = t.lastError?.code === "too_fast" && Date.now() - t.lastError.at < 1200;
  const pos = room.position ? room.position.posMs + (playing && !paused ? now + t.clockOffset - room.position.at : 0) : null;
  const dur = item.song.durationS;
  const pct = pos != null && dur > 0 ? Math.min(100, Math.max(0, pos / (dur * 10))) : null;
  return (
    <section className="stage col" data-testid="now-playing" aria-label="Ahora suena">
      <SongArt song={item.song} size={160} className="stage-art" />
      <div className="col stage-meta">
        <span className="eyebrow stage-who">
          {!paused && (
            <span className="eq" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
          {paused ? "En pausa" : `Ahora ${item.singers.length > 1 ? "cantan" : "canta"} ${who}`}
        </span>
        <b className="disp stage-title ellipsis">{item.song.title}</b>
        <span className="muted ellipsis stage-sub">
          {item.song.artist}
          {pos != null && dur > 0 && ` · ${fmtTime(pos / 1000)} de ${fmtTime(dur)}`}
        </span>
      </div>
      {pct != null && (
        <div
          className="bar stage-bar"
          role="progressbar"
          aria-label="Avance de la canción"
          aria-valuenow={Math.round(pct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${pct}%`, transition: "none" }} />
        </div>
      )}
      {isHost && playing && (
        <div className="row stage-ctl" role="group" aria-label="Controles del anfitrión">
          <button
            type="button"
            className="ctl-pill"
            aria-label="Volver a empezar"
            onClick={() => confirm("¿Empezar la canción de nuevo?") && send({ type: "restart" })}
          >
            <Icon d={RESTART} size={18} />
            Desde el inicio
          </button>
          <button
            type="button"
            className="ctl-main"
            aria-label={paused ? "Seguir" : "Pausar"}
            title={paused ? "Seguir" : "Pausar"}
            onClick={() => send({ type: paused ? "resume" : "pause" })}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d={paused ? PLAY : "M7 5h4v14H7zM13 5h4v14h-4z"} />
            </svg>
          </button>
          <button
            type="button"
            className="ctl-pill"
            aria-label="Saltar"
            onClick={() => confirm("¿Saltar esta canción?") && send({ type: "skip" })}
          >
            <Icon d={SKIP} size={18} />
            Saltar
          </button>
        </div>
      )}
      <div className="row stage-react" data-testid="react-bar">
        {REACTIONS.map((r) => (
          <button
            key={r.kind}
            type="button"
            className="react-dot"
            style={{ "--rc": r.color } as CSSProperties}
            disabled={cool}
            onClick={() => react(r.kind)}
            aria-label={r.label}
            title={mine[r.kind] ? `${r.label} · llevas ${mine[r.kind]}` : r.label}
          >
            <ReactionIcon kind={r.kind} size={22} />
            {mine[r.kind] > 0 && <span className="react-n">{mine[r.kind]}</span>}
          </button>
        ))}
      </div>
      <span className="muted stage-note" role="status">
        {tooFast ? "Espera un segundo" : last || "Sale en la TV sin tu nombre… pero Los premios de la tribuna lo cuentan todo."}
      </span>
      {/* En equipos no hay estrellas: el público vota al final de la ronda. */}
      {!room.teams && room.settings.scoring !== "voice" && !item.singers.includes(meId) && (
        <VoteCard room={room} singers={item.singers} meId={meId} send={send} live />
      )}
    </section>
  );
}

/** Antes de empezar, el anfitrión ve el modo y el botón grande. */
export function StartCard({ room, send, onSetup }: { room: RoomView; send: Send; onSetup: () => void }) {
  const n = room.queue.length;
  return (
    <section className="card col start-card" aria-label="Empezar la noche">
      <span className="eyebrow muted">La noche de hoy</span>
      <b className="disp start-mode">{modeOf(room.settings.mode).name}</b>
      <span className="soft">
        {n === 0 ? "Cuando haya canciones en la cola, empieza la noche." : `${n} ${n === 1 ? "canción lista" : "canciones"} en la cola.`}
      </span>
      <button className="btn btn-primary big" disabled={n === 0} onClick={() => send({ type: "startNight" })}>
        Empezar la noche
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onSetup}>
        Cambiar modo
      </button>
    </section>
  );
}

/** Un toque abre o cierra; también se sube o se baja con el dedo. */
function useSwipe(open: boolean, setOpen: (o: boolean) => void) {
  const start = useRef<number | null>(null);
  const swiped = useRef(false);
  return {
    onPointerDown: (e: { clientY: number }) => {
      start.current = e.clientY;
      swiped.current = false;
    },
    onPointerUp: (e: { clientY: number }) => {
      if (start.current == null) return;
      const dy = e.clientY - start.current;
      start.current = null;
      if (dy < -30 && !open) {
        swiped.current = true;
        setOpen(true);
      } else if (dy > 30 && open) {
        swiped.current = true;
        setOpen(false);
      }
    },
    onClick: () => {
      if (swiped.current) swiped.current = false;
      else setOpen(!open);
    },
  };
}

/** La cola como hoja: asoman las 2 que siguen; subida, la cola entera. */
export function QueueDock({
  room,
  meId,
  open,
  setOpen,
  turns,
  children,
}: {
  room: RoomView;
  meId: string;
  open: boolean;
  setOpen: (o: boolean) => void;
  /** Cuántas faltan para que cantes (null: no estás en la cola). */
  turns: number | null;
  children: ReactNode;
}) {
  const p = room.phase;
  const nowId = p.phase === "playing" || p.phase === "upNext" ? p.itemId : null;
  const next = room.queue.filter((q) => q.id !== nowId);
  const swipe = useSwipe(open, setOpen);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".sheet-bg, .fsheet-bg") && setOpen(false);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, setOpen]);
  return (
    <>
      {open && <div className="qd-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <section
        className={`qdock ${open ? "open" : ""}`}
        aria-label="La cola"
        style={{ "--rows": Math.max(1, Math.min(2, next.length)) } as CSSProperties}
      >
        <button
          type="button"
          className="qd-head"
          aria-expanded={open}
          aria-label={open ? "Bajar la cola" : "Ver la cola entera"}
          data-testid="queue-toggle"
          {...swipe}
        >
          <span className="qd-grip" aria-hidden="true" />
          <span className="row qd-row">
            {open ? (
              <>
                <b className="grow disp qd-title open">La cola · {room.queue.length}</b>
                {turns != null && turns > 0 && <span className="qd-turn">Te toca en {turns}</span>}
              </>
            ) : (
              <>
                <b className="grow ellipsis disp qd-title">
                  {next.length === 0 ? "La cola está vacía" : `Sigue · ${next.length} en la cola`}
                </b>
                {next.length > 0 && <span className="qd-hint">Desliza hacia arriba</span>}
              </>
            )}
          </span>
        </button>
        {open ? (
          <div className="qd-body">{children}</div>
        ) : (
          <ul className="qd-peek" data-testid="queue-peek">
            {next.length === 0 && (
              <li className="muted qd-empty">
                Toca <b>+</b> y agrega la primera.
              </li>
            )}
            {next.slice(0, 2).map((it, i) => {
              const mine = it.singers.includes(meId);
              return (
                <li key={it.id}>
                  <button type="button" className={`qd-item ${mine ? "mine" : ""}`} onClick={() => setOpen(true)}>
                    <span className="n">{i + 1}</span>
                    <SongArt song={it.song} size={34} />
                    <span className="grow ellipsis qd-t">
                      <b>{it.song.title}</b>
                      {it.singers.map((s, k) => {
                        const pl = room.players.find((x) => x.id === s);
                        return (
                          <span key={s} style={{ color: pl?.color }}>
                            {k > 0 ? " y " : " "}
                            {s === meId ? "Tú" : pl?.name}
                          </span>
                        );
                      })}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

/** La barra flotante de abajo: siempre las mismas tres cosas, con su nombre. */
export function BottomDock({
  covers,
  nightCount,
  onNight,
  onAdd,
  onHost,
}: {
  /** Las carátulas de lo que cantaste (las 3 últimas), para el botón Mi noche. */
  covers: (string | null)[];
  nightCount: number;
  onNight: () => void;
  onAdd: () => void;
  onHost: () => void;
}) {
  const minis = [...covers.slice(-3)];
  while (minis.length < 3) minis.unshift(null);
  return (
    <nav className="dock" aria-label="Acciones">
      <button
        type="button"
        className="dock-btn on"
        onClick={onNight}
        aria-label="Mi noche: compartir lo que cantaste"
        data-testid="dock-night"
      >
        <span className="dock-minis" aria-hidden="true">
          {minis.map((c, i) => (c ? <img key={i} src={c} alt="" /> : <span key={i} className={`m${i}`} />))}
        </span>
        Mi noche
        {nightCount > 0 && <span className="dock-badge">{nightCount}</span>}
      </button>
      <button
        type="button"
        className="dock-add"
        onClick={onAdd}
        aria-label="Agregar canción"
        title="Agregar canción"
        data-testid="dock-add"
      >
        <Icon d={PLUS} size={28} width={2.8} />
      </button>
      <button type="button" className="dock-btn" onClick={onHost} data-testid="dock-host">
        <Icon d={CROWN_D} size={24} color="var(--gold)" width={2} />
        Anfitrión
      </button>
    </nav>
  );
}

/** Hoja casi a pantalla completa (agregar, anfitrión). Se cierra deslizándola hacia abajo
 * (desde la manija, el título o la lista cuando ya está arriba del todo), con ✕, Escape
 * o tocando afuera, y siempre baja antes de irse. */
export function FullSheet({
  title,
  onClose,
  testId,
  children,
}: {
  title: string;
  onClose: () => void;
  testId?: string;
  children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef(() => {});
  close.current = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(onClose, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200);
  };
  useEffect(() => {
    // Si encima hay otra hoja (pegar link, «ya la tenemos»), Escape cierra solo esa.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".sheet-bg") && close.current();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    let y0 = 0;
    let t0 = 0;
    let dy = 0;
    let state: "idle" | "maybe" | "drag" | "off" = "idle";
    let fromHead = false;
    const move = (y: number, e?: Event) => {
      dy = y - y0;
      if (state === "maybe") {
        // Hacia abajo y con la lista arriba del todo: es para cerrar. Si no, es scroll.
        if (dy > 6 && (fromHead || (body.current?.scrollTop ?? 0) <= 0)) state = "drag";
        else if (Math.abs(dy) > 6) state = "off";
      }
      if (state !== "drag") return;
      e?.preventDefault();
      el.style.transition = "none";
      el.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const end = () => {
      if (state === "drag") {
        const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
        el.style.transition = "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)";
        if (dy > 110 || (fast && dy > 30)) close.current();
        else el.style.transform = "";
      }
      state = "idle";
    };
    const begin = (y: number, target: EventTarget | null) => {
      if (target instanceof Element && target.closest("input, textarea, select")) return;
      y0 = y;
      t0 = performance.now();
      dy = 0;
      fromHead = target instanceof Element && !!target.closest(".fsheet-head, .fsheet-grip");
      state = "maybe";
    };
    const ts = (e: TouchEvent) => begin(e.touches[0].clientY, e.target);
    const tm = (e: TouchEvent) => move(e.touches[0].clientY, e);
    // Con mouse, solo desde la manija o el título (en la lista el mouse selecciona).
    const md = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(".fsheet-head, .fsheet-grip") || e.target.closest("button")) return;
      begin(e.clientY, e.target);
      const mm = (ev: MouseEvent) => move(ev.clientY, ev);
      const mu = () => {
        end();
        removeEventListener("mousemove", mm);
        removeEventListener("mouseup", mu);
      };
      addEventListener("mousemove", mm);
      addEventListener("mouseup", mu);
    };
    el.addEventListener("touchstart", ts, { passive: true });
    el.addEventListener("touchmove", tm, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    el.addEventListener("mousedown", md);
    return () => {
      el.removeEventListener("touchstart", ts);
      el.removeEventListener("touchmove", tm);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("mousedown", md);
    };
  }, []);
  return createPortal(
    <div className={`fsheet-bg ${leaving ? "leaving" : ""}`} onClick={() => close.current()}>
      <div className="fsheet" ref={sheet} role="dialog" aria-label={title} data-testid={testId} onClick={(e) => e.stopPropagation()}>
        <span className="fsheet-grip" aria-hidden="true" />
        <div className="row fsheet-head">
          <b className="grow disp">{title}</b>
          <button
            type="button"
            className="btn btn-ghost btn-sm fsheet-x"
            onClick={() => close.current()}
            aria-label="Cerrar"
            title="Cerrar"
          >
            <Icon d={CLOSE} size={18} width={2.4} />
          </button>
        </div>
        <div className="fsheet-body col" ref={body}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
