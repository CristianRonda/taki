// Esperas del celular (canvas «Taki · Pantallas de espera»): piezas chicas que
// acompañan lo que ya dice la pantalla, sin tapar los botones.
import type { RoomView } from "@taki/protocol";
import type { CSSProperties } from "react";
import "./wait-bits.css";

const PALETTE = ["var(--brand-2)", "var(--brand)", "var(--gold)", "var(--brand-3)", "var(--lime)", "var(--coral)"];

/** Libre: «Te toca después de Ana», con un vinilo que gira. */
export function PhoneNextUp({ room, meId }: { room: RoomView; meId: string }) {
  const k = room.queue.findIndex((q) => q.singers.includes(meId));
  if (k <= 0) return null;
  const mine = room.queue[k];
  const before = room.queue[k - 1];
  const prev = room.players.find((p) => p.id === before.singers[0]);
  const prep = room.queue.find((q) => q.status.state === "preparing");
  const pct = prep && prep.status.state === "preparing" && prep.status.stage === "download" ? prep.status.pct : null;
  return (
    <div className="card col wb-next" data-testid="phone-next-up">
      <div className="wb-vinyl" aria-hidden="true">
        <span className="wb-ring" />
        <span className="wb-ring late" />
        <div className="wb-disc">
          <i />
        </div>
      </div>
      <span className="soft">
        Te toca después de <b style={{ color: prev?.color }}>{prev?.name ?? "alguien"}</b>
      </span>
      <b className="disp wb-title">{mine.song.title}</b>
      {prep && (
        <div className="col wb-prep">
          <div className="row" style={{ justifyContent: "space-between", fontSize: 13 }}>
            <span className="muted ellipsis">Ahora se prepara «{prep.song.title}»</span>
            {pct != null && <b>{pct} %</b>}
          </div>
          <div className="bar">
            <i style={{ width: `${pct ?? 60}%` }} />
          </div>
        </div>
      )}
      <span className="muted" style={{ fontSize: 13 }}>
        Eres el {k + 1}.º en la fila · quedan {room.queue.length}
      </span>
    </div>
  );
}

/** Batalla: estrellas que titilan mientras llegan los votos. */
export function VoteStars({ voted, total }: { voted: number; total: number }) {
  return (
    <div className="col wb-votes" data-testid="phone-vote-stars">
      <div className="wb-beam" aria-hidden="true" />
      <div className="row wb-stars" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <svg key={i} viewBox="0 0 24 24" width="36" height="36" style={{ animationDelay: `${i * 0.25}s` }}>
            <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6z" fill="var(--gold)" />
          </svg>
        ))}
      </div>
      {total > 0 && (
        <>
          <div className="row" style={{ justifyContent: "space-between", fontSize: 15 }}>
            <span className="soft">Votaron</span>
            <b>
              {voted} de {total}
            </b>
          </div>
          <div className="row wb-vote-bars">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={i < voted ? "on" : ""} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Trivia: signos de pregunta que suben lento. */
export function FloatingQs() {
  return (
    <div className="wb-qs" aria-hidden="true">
      {PALETTE.map((c, i) => (
        <span
          key={i}
          className="disp"
          style={
            {
              left: `${6 + i * 15}%`,
              fontSize: 44 + (i % 3) * 18,
              color: c,
              animationDuration: `${5 + (i % 3)}s`,
              animationDelay: `${-i * 0.9}s`,
            } as CSSProperties
          }
        >
          ?
        </span>
      ))}
    </div>
  );
}
