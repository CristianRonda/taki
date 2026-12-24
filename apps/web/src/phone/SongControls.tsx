// Los controles de la canción en una fila de íconos, arriba de la pantalla:
// voz guía, desde el inicio, pausa, ajustar letra y saltar. Los ve quien puede
// usarlos (quien canta y el anfitrión); abajo queda libre para la letra.
import type { RoomView } from "@taki/protocol";
import { Icon } from "../ui/bits";
import type { Send } from "./PhoneApp";

const PLAY = "M7 4.5l12 7.5-12 7.5z";
const PAUSE = "M7 5h4v14H7zM13 5h4v14h-4z";
const SKIP = "M5 5l10 7-10 7zM19 5v14";
const RESTART = "M4 4v6h6M4.5 15a8 8 0 1 0 2-8.5L4 10";
const SPEAKER = "M11 5L6 9H2v6h4l5 4z";
const WAVE1 = "M15.5 8.5a5 5 0 0 1 0 7";
const WAVE2 = "M19 5a10 10 0 0 1 0 14";
const MUTE = "M16 9l5 6M21 9l-5 6";
const LYRICS = "M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3";

const GUIDE_NEXT = { off: "low", low: "high", high: "off" } as const;
const GUIDE_LABEL = { off: "Voz guía apagada", low: "Voz guía baja", high: "Voz guía alta" } as const;

export function SongControls({
  room,
  paused,
  send,
  onLyrics,
}: {
  room: RoomView;
  paused: boolean;
  send: Send;
  /** Abre «Ajustar la letra». */
  onLyrics: () => void;
}) {
  const g = room.guide;
  const speaker = g === "off" ? `${SPEAKER}${MUTE}` : g === "low" ? `${SPEAKER}${WAVE1}` : `${SPEAKER}${WAVE1}${WAVE2}`;
  return (
    <div className="song-ctl" role="group" aria-label="Controles de la canción" data-testid="song-controls">
      <button
        type="button"
        className={`ic-btn ${g !== "off" ? "on" : ""}`}
        aria-label={`${GUIDE_LABEL[g]}: toca para cambiar`}
        title={GUIDE_LABEL[g]}
        onClick={() => send({ type: "setGuide", level: GUIDE_NEXT[g] })}
        data-testid="ctl-guide"
      >
        <Icon d={speaker} size={20} />
      </button>
      <button
        type="button"
        className="ic-btn"
        aria-label="Empezar de nuevo"
        title="Desde el inicio"
        onClick={() => confirm("¿Empezar la canción de nuevo?") && send({ type: "restart" })}
      >
        <Icon d={RESTART} size={20} />
      </button>
      <button
        type="button"
        className="ic-btn main"
        aria-label={paused ? "Seguir" : "Pausar"}
        title={paused ? "Seguir" : "Pausar"}
        onClick={() => send({ type: paused ? "resume" : "pause" })}
        data-testid="ctl-pause"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d={paused ? PLAY : PAUSE} />
        </svg>
      </button>
      <button type="button" className="ic-btn" aria-label="Ajustar letra" title="Ajustar letra" onClick={onLyrics} data-testid="ctl-lyrics">
        <Icon d={LYRICS} size={20} />
      </button>
      <button
        type="button"
        className="ic-btn skip"
        aria-label="Saltar canción"
        title="Saltar"
        onClick={() => confirm("¿Saltar esta canción?") && send({ type: "skip" })}
        data-testid="ctl-skip"
      >
        <Icon d={SKIP} size={20} />
      </button>
    </div>
  );
}
