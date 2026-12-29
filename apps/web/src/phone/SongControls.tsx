// Los controles de la canción en una fila de íconos, arriba de la pantalla:
// voz guía, desde el inicio, pausa, ajustar letra y saltar. Los ve quien puede
// usarlos (quien canta y el anfitrión); abajo queda libre para la letra.
import type { ReportReason, RoomView } from "@taki/protocol";
import { useState } from "react";
import { createPortal } from "react-dom";
import { buzz } from "../lib/haptics";
import { Icon } from "../ui/bits";
import type { Send } from "./PhoneApp";
import { ask } from "../ui/Ask";

const PLAY = "M7 4.5l12 7.5-12 7.5z";
const PAUSE = "M7 5h4v14H7zM13 5h4v14h-4z";
const SKIP = "M5 5l10 7-10 7zM19 5v14";
const RESTART = "M4 4v6h6M4.5 15a8 8 0 1 0 2-8.5L4 10";
const SPEAKER = "M11 5L6 9H2v6h4l5 4z";
const WAVE1 = "M15.5 8.5a5 5 0 0 1 0 7";
const WAVE2 = "M19 5a10 10 0 0 1 0 14";
const MUTE = "M16 9l5 6M21 9l-5 6";
const LYRICS = "M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3";
const FLAG = "M5 21V4M5 4h11l-2 4 2 4H5";

const REASONS: { id: ReportReason; label: string; hint: string }[] = [
  { id: "lyricsOff", label: "La letra no calza", hint: "Sale antes o después de lo que se canta" },
  { id: "lyricsWrong", label: "La letra es de otra canción", hint: "No es lo que suena" },
  { id: "audio", label: "El audio está mal", hint: "Otra canción, se corta o se oye la voz" },
  { id: "other", label: "Otra cosa", hint: "Que la revise el anfitrión en la compu" },
];

const GUIDE_NEXT = { off: "low", low: "high", high: "off" } as const;
const GUIDE_LABEL = { off: "Voz guía apagada", low: "Voz guía baja", high: "Voz guía alta" } as const;

export function SongControls({
  room,
  songId,
  paused,
  send,
  onLyrics,
}: {
  room: RoomView;
  /** La canción que suena (para informar un problema). */
  songId: string;
  paused: boolean;
  send: Send;
  /** Abre «Ajustar la letra». */
  onLyrics: () => void;
}) {
  const [report, setReport] = useState(false);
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
        onClick={async () => (await ask("¿Empezar la canción de nuevo?", { ok: "Desde el inicio" })) && send({ type: "restart" })}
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
        className="ic-btn"
        aria-label="Informar un problema con la canción"
        title="Informar un problema"
        onClick={() => setReport(true)}
        data-testid="ctl-report"
      >
        <Icon d={FLAG} size={20} />
      </button>
      <button
        type="button"
        className="ic-btn skip"
        aria-label="Saltar canción"
        title="Saltar"
        onClick={async () => (await ask("¿Saltar esta canción?", { ok: "Saltar" })) && send({ type: "skip" })}
        data-testid="ctl-skip"
      >
        <Icon d={SKIP} size={20} />
      </button>
      {report && <ReportSheet songId={songId} send={send} onClose={() => setReport(false)} />}
    </div>
  );
}

/** «¿Qué pasa con esta canción?»: queda por revisar en la biblioteca y, si quieres, se salta. */
function ReportSheet({ songId, send, onClose }: { songId: string; send: Send; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [skip, setSkip] = useState(true);
  const [sent, setSent] = useState(false);
  const submit = () => {
    if (!reason) return;
    buzz();
    setSent(true);
    // Si se salta, el aviso sale después del «¡Gracias!»: al saltar, el celular pasa a
    // la votación y esta hoja desaparece antes de que alguien alcance a leerlo.
    const report = () => send({ type: "reportSong", songId, reason, skip });
    if (skip) {
      setTimeout(() => {
        report();
        onClose();
      }, 1200);
    } else {
      report();
      setTimeout(onClose, 1400);
    }
  };
  return createPortal(
    <div className="sheet-bg share-bg" onClick={onClose}>
      <section className="sheet report-sheet" role="dialog" aria-label="Informar un problema" onClick={(e) => e.stopPropagation()}>
        {sent ? (
          <div className="col" style={{ alignItems: "center", textAlign: "center", gap: 6, padding: "12px 0" }} data-testid="report-sent">
            <b style={{ fontSize: 20 }}>¡Gracias!</b>
            <span className="soft">La marcamos para revisarla en la compu{skip ? " y la saltamos" : ""}.</span>
          </div>
        ) : (
          <>
            <b style={{ fontSize: 20 }}>¿Qué pasa con esta canción?</b>
            <div className="col" role="radiogroup" aria-label="Qué pasa" style={{ gap: 8 }}>
              {REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={reason === r.id}
                  className={`report-opt ${reason === r.id ? "on" : ""}`}
                  onClick={() => setReason(r.id)}
                  data-testid={`report-${r.id}`}
                >
                  <b>{r.label}</b>
                  <span>{r.hint}</span>
                </button>
              ))}
            </div>
            <label className="hm-switch">
              <span className="col grow" style={{ gap: 1 }}>
                <b>Saltarla ahora</b>
                <span className="hm-faint">Pasa a la siguiente de la cola</span>
              </span>
              <input type="checkbox" role="switch" className="sw" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
            </label>
            <button type="button" className="btn btn-primary" disabled={!reason} onClick={submit} data-testid="report-send">
              Marcar para revisar
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancelar
            </button>
          </>
        )}
      </section>
    </div>,
    document.body,
  );
}
