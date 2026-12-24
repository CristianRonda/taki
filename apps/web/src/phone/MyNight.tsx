// «Mi noche»: lo que cantaste, siempre a mano desde la barra de abajo para
// compartirlo (la pantalla de resultados dura poco), y la imagen de toda tu noche:
// la pared de carátulas con la canción de más puntaje en el medio.
import type { PlayedSong, RoomView } from "@taki/protocol";
import { useEffect, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { fmtPoints, fmtStars, modeOf, playerOf } from "../lib/night";
import type { ShareSpec } from "../lib/shareCard";
import { ShareResult } from "../ui/ShareResult";

type Score = PlayedSong["scores"][number];
const total = (s: Score) => (s.voice?.points ?? 0) + (s.public ?? 0) * 1000;

/** La imagen de una canción cantada, con su carátula. */
export function songSpec(room: RoomView, h: PlayedSong, meId: string): ShareSpec | null {
  const mine = h.scores.find((s) => s.player === meId);
  if (!mine || (!mine.voice && mine.public == null)) return null;
  const me = playerOf(room, meId);
  const rival = h.battle ? h.scores.find((s) => s.player !== meId) : undefined;
  const won = !!rival && total(mine) > total(rival);
  return {
    mode: modeOf(room.settings.mode).name,
    headline: rival ? (won ? "¡Gané la batalla!" : "¡Di batalla!") : h.singers.length > 1 ? "¡Cantamos a dúo!" : "¡Así canté!",
    name: me?.name ?? "Yo",
    color: me?.color ?? "var(--brand)",
    detail: `«${h.song.title}» · ${h.song.artist}`,
    cover: h.song.cover,
    wall: room.history.map((x) => x.song.cover),
    stats: [
      ...(mine.voice ? [{ label: "Voz", value: fmtPoints(mine.voice.points) }] : []),
      ...(mine.public != null ? [{ label: "Público", value: `${fmtStars(mine.public)}★` }] : []),
      ...(rival ? [{ label: "Contra", value: playerOf(room, rival.player)?.name ?? "—" }] : []),
    ],
    stars: mine.public ?? undefined,
  };
}

/** Toda la noche: pared de carátulas y la mejor canción en el centro. */
function nightSpec(room: RoomView, mine: { h: PlayedSong; s: Score }[], meId: string): ShareSpec {
  const me = playerOf(room, meId);
  const best = [...mine].sort((a, b) => total(b.s) - total(a.s))[0];
  const voices = mine.map((x) => x.s.voice?.points).filter((v): v is number => v != null);
  const pubs = mine.map((x) => x.s.public).filter((v): v is number => v != null);
  return {
    mode: modeOf(room.settings.mode).name,
    headline: "Mi noche en Taki",
    name: me?.name ?? "Yo",
    color: me?.color ?? "var(--brand)",
    detail: `Mi mejor: «${best.h.song.title}» · ${best.h.song.artist}`,
    cover: best.h.song.cover,
    wall: room.history.map((h) => h.song.cover).filter(Boolean),
    stats: [
      { label: mine.length === 1 ? "Canción" : "Canciones", value: String(mine.length) },
      ...(voices.length ? [{ label: "Mejor voz", value: fmtPoints(Math.max(...voices)) }] : []),
      ...(pubs.length ? [{ label: "Público", value: `${fmtStars(pubs.reduce((a, b) => a + b, 0) / pubs.length)}★` }] : []),
    ],
  };
}

/** Lo que cantaste esta noche y tiene calificación. */
export function mySongs(room: RoomView, meId: string) {
  return room.history
    .map((h) => ({ h, s: h.scores.find((s) => s.player === meId) }))
    .filter((x): x is { h: PlayedSong; s: Score } => !!x.s && (!!x.s.voice || x.s.public != null));
}

/** «Mi noche»: sale de la barra con un destello y las carátulas caen a la pared. */
export function NightSplash({ room, meId, onClose }: { room: RoomView; meId: string; onClose: () => void }) {
  const mine = mySongs(room, meId);
  const me = playerOf(room, meId);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".share-sheet") && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  const best = [...mine].sort((a, b) => total(b.s) - total(a.s))[0];
  const wall = room.history
    .filter((h) => h.id !== best?.h.id)
    .map((h) => h.song.cover)
    .slice(0, 12);
  while (wall.length < 12) wall.push(null);
  return createPortal(
    <div className="splash" role="dialog" aria-label="Mi noche" data-testid="my-night">
      <div className="splash-bloom" aria-hidden="true" />
      <div className="splash-body col">
        <div className="row splash-up" style={{ alignItems: "flex-start" }}>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="eyebrow splash-eb">Tu noche</span>
            <b className="disp splash-h">
              {mine.length ? `${me?.name ?? "Tú"}, ${mine.length} ${mine.length === 1 ? "canción" : "canciones"}` : "Todavía no cantas"}
            </b>
          </div>
          <button type="button" className="btn btn-sm splash-x" onClick={onClose} aria-label="Cerrar" title="Cerrar">
            ✕
          </button>
        </div>
        {mine.length === 0 ? (
          <p className="soft splash-up" style={{ margin: 0 }}>
            Cuando cantes, aquí quedan tus canciones con su puntaje, listas para compartir. Toca <b>+</b> y pide la primera.
          </p>
        ) : (
          <>
            <div className="splash-wall" aria-hidden="true">
              <span className="sw-best" style={{ "--d": "0.55s" } as CSSProperties}>
                {best.h.song.cover ? <img src={best.h.song.cover} alt="" /> : null}
              </span>
              {wall.map((c, i) => (
                <span key={i} className="sw-tile" style={{ "--d": `${0.1 + i * 0.05}s` } as CSSProperties}>
                  {c ? <img src={c} alt="" /> : null}
                </span>
              ))}
            </div>
            <ul className="my-songs splash-up late">
              {[...mine].reverse().map(({ h, s }) => {
                const spec = songSpec(room, h, meId);
                return (
                  <li key={h.id}>
                    {h.song.cover ? <img src={h.song.cover} alt="" className="my-cover" /> : <span className="my-cover" />}
                    <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
                      <b className="ellipsis">{h.song.title}</b>
                      <span className="muted ellipsis" style={{ fontSize: 13 }}>
                        {[s.voice ? `Voz ${fmtPoints(s.voice.points)}` : null, s.public != null ? `Público ${fmtStars(s.public)}★` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    {spec && <ShareResult spec={spec} compact label={`Compartir «${h.song.title}»`} />}
                  </li>
                );
              })}
            </ul>
            <div className="splash-up later">
              <ShareResult spec={nightSpec(room, mine, meId)} label="Compartir mi noche" testId="share-night" />
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
