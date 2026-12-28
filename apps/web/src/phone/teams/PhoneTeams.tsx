// Modo Equipos en el celular (canvas «Phone-Equipo», «Phone-Proponer» y «Phone-Voto»),
// más las pantallas de espera entre etapas y los controles del anfitrión.
import { ShareResult } from "../../ui/ShareResult";
import "../wait-bits.css";
import type { RoomView, Song, TeamGame, TeamsSettings } from "@taki/protocol";
import { useEffect, useState, type ReactNode } from "react";
import { getJson } from "../../lib/api";
import { log } from "../../lib/logger";
import { currentRound, initial, listJoin, places, playerName, teamColor, teamLimit, teamOf, thousands, tint } from "../../lib/teams";
import type { Taki } from "../../lib/useTaki";
import { fmtTime } from "../../ui/common";
import type { Send } from "../PhoneApp";
import "../../tv/teams/teams.css";
import "./teams-phone.css";
import { buzz } from "../../lib/haptics";
import { inRoom } from "../../lib/night";
import { FeedbackButton } from "../../ui/Feedback";
import { ask } from "../../ui/Ask";

type P = {
  t: Taki;
  room: RoomView;
  game: TeamGame;
  meId: string;
  isHost: boolean;
  onSettings?: () => void;
  calibrated?: boolean;
  onCalibrate?: () => void;
  /** La misma pantalla, para armar los equipos de la trivia. */
  trivia?: boolean;
};
const send = (t: Taki): Send => t.client.send.bind(t.client);

export function Shell({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="ptm" data-testid={testId}>
      <div className="ptm-bg" aria-hidden="true" />
      <div className="ptm-orb" aria-hidden="true" />
      <div className="ptm-body">{children}</div>
    </div>
  );
}

/** Arriba: quién soy y en qué modo (o en qué equipo estoy). */
export function MeChip({
  room,
  meId,
  game,
  onSettings,
  mode = "Modo equipos",
}: {
  room: RoomView;
  meId: string;
  game: TeamGame;
  onSettings?: () => void;
  mode?: string;
}) {
  const me = room.players.find((p) => p.id === meId);
  const k = teamOf(game, meId);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      {k == null ? (
        <div
          className="gs"
          style={{ height: 40, borderRadius: 999, padding: "0 14px 0 5px", display: "flex", alignItems: "center", gap: 10 }}
        >
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: "50%",
              background: me?.color ?? "var(--brand-3)",
              color: "var(--on-brand)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: 12,
            }}
          >
            {initial(me?.name ?? "?")}
          </span>
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            {me?.name} · {mode}
          </span>
        </div>
      ) : (
        <span
          className="gs"
          style={{
            height: 36,
            borderRadius: 999,
            padding: "0 14px",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            fontWeight: 700,
            color: teamColor(k),
          }}
        >
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: teamColor(k), boxShadow: `0 0 10px ${teamColor(k)}` }} />
          {me?.name} · Equipo {game.teams[k].name}
        </span>
      )}
      {onSettings && (
        <button
          type="button"
          className="gs"
          onClick={onSettings}
          style={{ height: 36, borderRadius: 999, padding: "0 14px", fontSize: 13, fontWeight: 700 }}
        >
          Anfitrión
        </button>
      )}
    </div>
  );
}

// ---------- Elige tu equipo ----------

export function PhoneTeamPick({ t, room, game, meId, isHost, onSettings, calibrated, onCalibrate, trivia }: P) {
  const mine = teamOf(game, meId);
  const shuffle = game.settings.assign === "shuffle";
  const s = send(t);
  const empty = game.teams.some((tm) => tm.members.length === 0);
  const after = trivia ? "Cuando todos elijan, empieza la trivia." : "Cuando todos elijan, cada equipo propone sus canciones.";
  return (
    <Shell testId="phone-team-pick">
      <MeChip room={room} meId={meId} game={game} onSettings={isHost ? onSettings : undefined} mode={trivia ? "Trivia" : undefined} />
      <div>
        <h1 className="disp">{shuffle && mine != null ? "Tu equipo" : "Elige tu equipo"}</h1>
        <p className="ptm-lead">
          {shuffle
            ? "Se mezclaron solos. El anfitrión puede moverte para que quede parejo."
            : trivia
              ? "Hasta 4 por equipo. Cada equipo va con lo que vota la mayoría."
              : "De 2 a 4 por equipo. El anfitrión puede moverte para que quede parejo."}
        </p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {game.teams.map((tm, k) => {
          const on = k === mine;
          const full = !on && tm.members.length >= 4;
          const color = teamColor(k);
          const names = tm.members.map((m) => (m === meId ? "tú" : playerName(room, m)));
          return (
            <button
              key={k}
              type="button"
              className={`g ptm-pick ${on ? "wb-breathe" : ""}`}
              disabled={full || (shuffle && !isHost)}
              onClick={() => !on && s({ type: "teamJoin", team: k })}
              data-testid={`team-${k}`}
              style={{
                ...(on ? { boxShadow: `inset 0 1px 0 var(--glass-hi),inset 0 0 0 2px ${color},0 0 30px ${tint(color, 27)}` } : {}),
                ...(full ? { opacity: 0.5 } : {}),
              }}
            >
              <span
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: "50%",
                  flex: "none",
                  background: `radial-gradient(circle at 32% 28%,color-mix(in srgb, var(--ink) 55%, transparent),transparent 40%),${color}`,
                  boxShadow: `0 0 18px ${tint(color, 53)}`,
                }}
              />
              <span style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0, textAlign: "left" }}>
                <span className="disp" style={{ fontSize: 20, fontWeight: 700, color }}>
                  {tm.name}
                </span>
                <span style={{ fontSize: 13, color: "var(--ink-soft)" }}>{names.length ? names.join(", ") : "Nadie todavía"}</span>
              </span>
              <span style={{ fontSize: 12, fontWeight: 800, color: on ? color : "var(--ink-muted)" }}>
                {on ? "TU EQUIPO" : full ? "LLENO" : `${tm.members.length}/4`}
              </span>
            </button>
          );
        })}
      </div>
      {isHost && !trivia && <TeamsSettingsCard t={t} game={game} />}
      {isHost && <HostMoves t={t} room={room} game={game} />}
      <div className="ptm-foot">
        {onCalibrate && !trivia && mine != null && (
          <button
            type="button"
            className="g ptm-note"
            onClick={onCalibrate}
            data-testid="open-calibrate"
            style={{ textAlign: "left", display: "flex", alignItems: "center", gap: 12 }}
          >
            <span
              style={{ width: 10, height: 10, borderRadius: "50%", flex: "none", background: calibrated ? "var(--lime)" : "var(--gold)" }}
            />
            <span style={{ flex: 1 }}>
              <b style={{ color: "var(--ink)" }}>{calibrated ? "Micrófono calibrado" : "Calibra tu micrófono"}</b>
              <br />
              {calibrated ? "Toca para probar otra vez." : "Toma 4 segundos: así solo cuenta tu voz."}
            </span>
          </button>
        )}
        <div className="g ptm-note">
          {mine != null ? (
            <>
              Estás en <b style={{ color: teamColor(mine) }}>{game.teams[mine].name}</b>. {after}
            </>
          ) : (
            `Toca un equipo para entrar. ${after}`
          )}
        </div>
        {isHost ? (
          <button
            type="button"
            className="ptm-go"
            disabled={empty}
            onClick={() => s({ type: trivia ? "triviaNext" : "teamsNext" })}
            data-testid="teams-next"
          >
            {empty ? "Falta gente en un equipo" : trivia ? "Listo: ¡a jugar!" : "Siguiente: propón canciones"}
          </button>
        ) : (
          <WaitHost room={room} />
        )}
      </div>
    </Shell>
  );
}

/** El anfitrión: tocar a alguien lo pasa al siguiente equipo. */
function HostMoves({ t, room, game }: { t: Taki; room: RoomView; game: TeamGame }) {
  const s = send(t);
  const loose = inRoom(room).filter((p) => teamOf(game, p.id) == null);
  const all = [...game.teams.flatMap((tm) => tm.members), ...loose.map((p) => p.id)];
  if (all.length < 2) return null;
  return (
    <div className="g" style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <span className="lbl" style={{ color: "var(--ink-muted)", fontSize: 11 }}>
        Mover gente · toca para pasar al siguiente
      </span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {all.map((id) => {
          const k = teamOf(game, id);
          const color = k == null ? "var(--ink-muted)" : teamColor(k);
          const next = k == null ? 0 : (k + 1) % game.teams.length;
          return (
            <button
              key={id}
              type="button"
              className="gs"
              onClick={() => s({ type: "teamMove", player: id, team: next })}
              style={{
                height: 36,
                borderRadius: 999,
                padding: "0 12px 0 4px",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: color,
                  color: "var(--on-brand)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                {initial(playerName(room, id))}
              </span>
              {playerName(room, id)}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="gs"
        onClick={() => s({ type: "teamsShuffle" })}
        style={{ height: 40, borderRadius: 999, fontSize: 13, fontWeight: 700 }}
      >
        Mezclar otra vez
      </button>
    </div>
  );
}

export function WaitHost({ room }: { room: RoomView }) {
  const host = room.hostId ? room.players.find((p) => p.id === room.hostId) : null;
  return (
    <div
      style={{
        height: 52,
        borderRadius: 999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 14,
        color: "var(--ink-muted)",
      }}
      className="gs"
    >
      {host ? `${host.name} sigue cuando estén todos` : "Se sigue desde la TV"}
    </div>
  );
}

// ---------- Ajustes del anfitrión ----------

export function TeamsSettingsCard({ t, game }: { t: Taki; game: TeamGame }) {
  const st = game.settings;
  const set = (patch: Partial<TeamsSettings>) => t.client.send({ type: "teamsSetup", settings: { ...st, ...patch } });
  const seg = <T extends string | number>(label: string, value: T, opts: [T, string][], on: (v: T) => void) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="lbl" style={{ color: "var(--ink-muted)", fontSize: 11 }}>
        {label}
      </span>
      <div className="ptm-seg" role="group" aria-label={label}>
        {opts.map(([v, l]) => (
          <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => on(v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
  const length = st.length ?? (game.teams.length > 2 ? "piece" : "full");
  return (
    <div
      className="g"
      style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 14 }}
      data-testid="teams-settings"
    >
      {seg(
        "Equipos",
        st.teams,
        [
          [2, "2"],
          [3, "3"],
          [4, "4"],
        ],
        (v) => set({ teams: v }),
      )}
      {seg(
        "Cómo se arman",
        st.assign,
        [
          ["choose", "Cada quien elige"],
          ["shuffle", "Mezclar solos"],
        ],
        (v) => set({ assign: v }),
      )}
      {seg(
        "Canción",
        length,
        [
          ["full", "Completa"],
          ["piece", "Un pedazo (1:30)"],
        ],
        (v) => set({ length: v }),
      )}
      {seg(
        "Cómo se canta",
        st.sing,
        [
          ["together", "Todos a la vez"],
          ["relay", "Relevo por frases"],
        ],
        (v) => set({ sing: v }),
      )}
    </div>
  );
}

// ---------- ¿Qué quiere cantar tu equipo? ----------

type Listed = Song & { plays?: number };

export function PhonePropose({ t, room, game, meId, isHost, onSettings }: P) {
  const s = send(t);
  const k = teamOf(game, meId);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Listed[]>([]);
  useEffect(() => {
    const id = setTimeout(
      () =>
        getJson<{ songs: Listed[] }>(`/api/library/search?q=${encodeURIComponent(q)}&page=1&size=6`)
          .then((r) => setHits(r.songs))
          .catch((e) => log("warn", "Equipos: falló la búsqueda", { error: String(e) })),
      200,
    );
    return () => clearTimeout(id);
  }, [q]);
  const ours = k == null ? [] : game.proposals.filter((p) => p.teams.includes(k));
  const limit = k == null ? 0 : teamLimit(game.teams[k].members.length);
  const myCount = game.proposals.filter((p) => p.by.includes(meId)).length;
  const full = myCount >= 2 || ours.length >= limit;
  const isUrl = /^https?:\/\//i.test(q.trim());
  return (
    <Shell testId="phone-propose">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        {k != null ? (
          <span
            className="gs"
            style={{
              height: 36,
              borderRadius: 999,
              padding: "0 14px",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              fontWeight: 700,
              color: teamColor(k),
            }}
          >
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: teamColor(k), boxShadow: `0 0 10px ${teamColor(k)}` }} />
            Equipo {game.teams[k].name}
          </span>
        ) : (
          <span />
        )}
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-soft)" }}>
          {ours.length} de {limit} propuestas
        </span>
      </div>
      <h1 className="disp" style={{ fontSize: 30, lineHeight: "32px" }}>
        {k == null ? "Los equipos están eligiendo" : "¿Qué quiere cantar tu equipo?"}
      </h1>
      {k != null && (
        <>
          <label className="g" style={{ height: 52, borderRadius: 999, display: "flex", alignItems: "center", gap: 10, padding: "0 18px" }}>
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--ink-soft)"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
              Busca en la biblioteca o pega un link
            </span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Busca o pega un link"
              enterKeyHint="search"
              data-testid="propose-search"
              style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, color: "var(--ink)", fontSize: 15, outline: "none" }}
            />
          </label>
          {full ? (
            <div className="g ptm-note">
              {myCount >= 2 ? "Ya propusiste tus 2. Si quieres cambiar una, quítala abajo." : "Tu equipo ya llenó sus propuestas."}
            </div>
          ) : (
            <div className="g" style={{ borderRadius: 22, padding: 6, display: "flex", flexDirection: "column" }}>
              {isUrl && (
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 8 }}>
                  <span
                    className="ph"
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 12,
                      flex: "none",
                      background: "linear-gradient(160deg,var(--brand-3),var(--brand) 55%,var(--atmo-plum-low))",
                    }}
                  />
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 15 }} className="ptm-ell">
                    Proponer este link
                  </span>
                  <AddBtn label="Proponer este link" onClick={() => (s({ type: "addSong", url: q.trim() }), setQ(""))} />
                </div>
              )}
              {!isUrl &&
                hits.map((r) => {
                  const p = game.proposals.find((x) => x.song.id === r.id);
                  const done = !!p && p.teams.includes(k);
                  const other = !!p && !done;
                  return (
                    <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 8 }}>
                      {r.cover ? (
                        <img alt="" src={r.cover} style={{ width: 48, height: 48, borderRadius: 12, flex: "none", objectFit: "cover" }} />
                      ) : (
                        <span
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 12,
                            flex: "none",
                            background: "linear-gradient(160deg,var(--brand-3),var(--brand-2) 55%,var(--atmo-plum-low))",
                          }}
                        />
                      )}
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span className="ptm-ell" style={{ display: "block", fontWeight: 700, fontSize: 15 }}>
                          {r.title}
                        </span>
                        <span style={{ display: "block", fontSize: 12, color: "var(--ink-soft)" }} className="ptm-ell">
                          {r.artist} · {other ? `ya la propuso ${listJoin(p!.teams.map((x) => game.teams[x].name))}` : fmtTime(r.durationS)}
                        </span>
                      </span>
                      {done ? (
                        <span style={{ fontSize: 12, fontWeight: 800, color: teamColor(k) }}>PROPUESTA</span>
                      ) : other ? (
                        <button
                          type="button"
                          className="gs"
                          onClick={() => s({ type: "addFromLibrary", songId: r.id })}
                          style={{ height: 40, padding: "0 14px", borderRadius: 999, fontSize: 12, fontWeight: 800, color: "var(--lime)" }}
                        >
                          También
                        </button>
                      ) : (
                        <AddBtn label={`Proponer ${r.title}`} onClick={() => s({ type: "addFromLibrary", songId: r.id })} />
                      )}
                    </div>
                  );
                })}
              {!isUrl && !hits.length && (
                <div style={{ padding: 14, fontSize: 14, color: "var(--ink-soft)" }}>
                  {q.trim()
                    ? "No hay canciones con ese nombre. Pega un link de YouTube."
                    : "Busca una canción de la biblioteca o pega un link de YouTube."}
                </div>
              )}
            </div>
          )}
          <div className="lbl" style={{ color: "var(--ink-muted)", marginTop: 4 }}>
            Las de tu equipo
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
            {ours.map((p) => {
              const preparing = room.queue.find((it) => it.id === p.itemId)?.status;
              const canRemove = p.by.includes(meId) || isHost;
              return (
                <div key={p.itemId} style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, position: "relative" }}>
                  <div style={{ aspectRatio: "1 / 1", borderRadius: 14, overflow: "hidden", boxShadow: "0 10px 24px var(--shade)" }}>
                    {p.song.cover ? (
                      <img
                        alt={p.song.title}
                        src={p.song.cover}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                          opacity: preparing && preparing.state !== "ready" ? 0.6 : 1,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: "100%",
                          height: "100%",
                          background: "linear-gradient(160deg,var(--brand-3),var(--brand) 55%,var(--atmo-plum-low))",
                        }}
                      />
                    )}
                  </div>
                  {canRemove && (
                    <button
                      type="button"
                      aria-label={`Quitar ${p.song.title}`}
                      onClick={() => s({ type: "removeItem", itemId: p.itemId })}
                      className="gs"
                      style={{
                        position: "absolute",
                        right: 6,
                        top: 6,
                        width: 28,
                        height: 28,
                        borderRadius: "50%",
                        fontSize: 14,
                        fontWeight: 800,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: "var(--shade)",
                      }}
                    >
                      ×
                    </button>
                  )}
                  <div className="ptm-ell" style={{ fontSize: 12, fontWeight: 700 }}>
                    {p.song.title}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div className="ptm-foot">
        <p style={{ margin: 0, fontSize: 13, lineHeight: "18px", color: "var(--ink-soft)", textAlign: "center" }}>
          Así salen en la TV. Al menos una de tus canciones sale en el sorteo.
        </p>
        {isHost ? (
          <button
            type="button"
            className="ptm-go"
            disabled={!game.proposals.length}
            onClick={() => s({ type: "teamsNext" })}
            data-testid="teams-next"
          >
            ¡Sortear!
          </button>
        ) : (
          <WaitHost room={room} />
        )}
        {isHost && onSettings && (
          <button
            type="button"
            className="gs"
            onClick={onSettings}
            style={{ height: 40, borderRadius: 999, fontSize: 13, fontWeight: 700 }}
          >
            Anfitrión
          </button>
        )}
      </div>
    </Shell>
  );
}

function AddBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      style={{
        width: 44,
        height: 44,
        borderRadius: "50%",
        border: 0,
        background: "var(--brand)",
        color: "var(--on-brand)",
        fontSize: 22,
        fontWeight: 800,
        boxShadow: "0 0 18px color-mix(in srgb, var(--brand) 50%, transparent)",
        flex: "none",
      }}
    >
      +
    </button>
  );
}

// ---------- ¿Quién lo hizo mejor? ----------

export function PhoneVote({ t, room, game, meId, isHost }: P) {
  const round = currentRound(game);
  const mine = teamOf(game, meId);
  const [pick, setPick] = useState<string | null>(null);
  // `null`: todavía no; "": omitió.
  const [sent, setSent] = useState<string | null>(null);
  const voted = room.voted.includes(meId);
  if (!round) return null;
  const singers = round.singers.map((id, k) => ({ id, k })).filter((x): x is { id: string; k: number } => !!x.id);
  // Se vota por cualquiera que cantó (también de tu equipo), menos por ti.
  const options = singers.filter((x) => x.id !== meId);
  const chosen = pick ?? (options.length === 1 ? options[0].id : null);
  const n = (game.current ?? 0) + 1;
  if (round.tiebreak)
    return (
      <Shell testId="phone-vote">
        <span className="lbl" style={{ color: "var(--spark)" }}>
          Desempate
        </span>
        <h1 className="disp">Cuenta solo la voz</h1>
        <p className="ptm-lead">En el desempate no se vota. ¡Mira la TV!</p>
      </Shell>
    );
  return (
    <Shell testId="phone-vote">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span className="lbl" style={{ color: "var(--spark)" }}>
          Ronda {n} · Voto secreto
        </span>
        {mine != null ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, color: teamColor(mine) }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: teamColor(mine) }} />
            Eres {game.teams[mine].name}
          </span>
        ) : (
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-soft)" }}>Tribuna</span>
        )}
      </div>
      <div>
        <h1 className="disp">¿Quién lo hizo mejor?</h1>
        <p className="ptm-lead">
          {round.song.title} · {round.song.artist}. Elige a una persona{singers.some((x) => x.id === meId) ? "; por ti no se vota." : "."}
        </p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {singers.map(({ id, k }) => {
          const own = id === meId;
          const on = !own && (sent ?? chosen) === id;
          const color = teamColor(k);
          return (
            <button
              key={id}
              type="button"
              className="g ptm-pick"
              disabled={own || voted}
              onClick={() => setPick(id)}
              data-testid={`vote-${id}`}
              style={{
                ...(on ? { boxShadow: `inset 0 1px 0 var(--glass-hi),inset 0 0 0 2px ${color},0 0 30px ${tint(color, 27)}` } : {}),
                ...(own ? { opacity: 0.45 } : {}),
              }}
            >
              <span
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: "50%",
                  background: color,
                  color: "var(--on-brand)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: 18,
                  flex: "none",
                }}
              >
                {initial(playerName(room, id))}
              </span>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, textAlign: "left" }}>
                <span style={{ fontSize: 19, fontWeight: 700 }}>{playerName(room, id)}</span>
                <span style={{ fontSize: 13, fontWeight: 600, color }}>Equipo {game.teams[k].name}</span>
              </span>
              <span style={{ fontSize: 12, fontWeight: 800, color: on ? "var(--lime)" : "var(--ink-muted)" }}>
                {own ? "TÚ" : on ? "TU VOTO" : ""}
              </span>
            </button>
          );
        })}
      </div>
      <div className="ptm-foot">
        <div style={{ fontSize: 13, lineHeight: "18px", color: "var(--ink-soft)", textAlign: "center" }}>
          El público vale el 30 % de la ronda; la voz, el 70 %.
        </div>
        <button
          type="button"
          className="ptm-go"
          disabled={!chosen || voted}
          data-testid="team-vote"
          onClick={() => {
            if (!chosen) return;
            t.client.send({ type: "teamVote", singer: chosen });
            buzz();
            setSent(chosen);
          }}
        >
          {voted
            ? sent === ""
              ? "Omitiste esta votación"
              : `¡Listo! Votaste${sent ? ` por ${playerName(room, sent)}` : ""}`
            : chosen
              ? `Votar por ${playerName(room, chosen)}`
              : "Elige a alguien"}
        </button>
        {!voted && (
          <button
            type="button"
            className="gs"
            data-testid="team-vote-skip"
            onClick={() => {
              t.client.send({ type: "teamVote", singer: null });
              buzz();
              setSent("");
            }}
            style={{ height: 44, borderRadius: 999, fontSize: 14, fontWeight: 700 }}
          >
            Omitir
          </button>
        )}
        {isHost && (
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="gs"
              data-testid="skip-team-vote"
              onClick={() => t.client.send({ type: "teamsNext" })}
              style={{ flex: 1, height: 44, borderRadius: 999, fontSize: 14, fontWeight: 700 }}
            >
              Saltar votación
            </button>
            <button
              type="button"
              className="gs"
              data-testid="end-night"
              onClick={async () =>
                (await ask("¿Terminar la noche?", { detail: "Se vacía la cola y salen los resultados.", ok: "Terminar", danger: true })) &&
                t.client.send({ type: "endNight" })
              }
              style={{ flex: 1, height: 44, borderRadius: 999, fontSize: 14, fontWeight: 700 }}
            >
              Terminar la noche
            </button>
          </div>
        )}
      </div>
    </Shell>
  );
}

// ---------- Entre etapas: mira la TV ----------

export function PhoneWatch({ t, room, game, meId, isHost, onSettings }: P) {
  const s = send(t);
  const mine = teamOf(game, meId);
  const drawn = game.rounds.filter((r) => !r.tiebreak);
  const totals = game.teams.map((_, k) => drawn.reduce((a, r) => a + (r.scores.find((x) => x.team === k)?.points ?? 0), 0));
  const pos = places(totals);
  const cur = game.current ?? 0;
  const next = game.stage === "rounds" ? (game.rounds[game.current == null ? 0 : cur] ?? null) : (game.rounds[cur + 1] ?? null);
  const myRound = next && mine != null ? next.singers[mine] : null;
  let title = "¡Mira la TV!";
  let lead: ReactNode = "";
  let go: string | null = null;
  if (game.stage === "draw") lead = "Se están sorteando las canciones.";
  else if (game.stage === "rounds") {
    title = "Las rondas";
    lead =
      myRound === meId ? (
        <>
          Te toca en la ronda 1: <b>{next!.song.title}</b>. ¡Prepárate!
        </>
      ) : (
        `Primera: ${next?.song.title ?? ""}.`
      );
    go = "¡Empezar la ronda 1!";
  } else if (game.stage === "scoreboard") {
    title = "El marcador";
    lead =
      mine != null ? (
        <>
          Tu equipo va <b style={{ color: teamColor(mine) }}>{pos[mine]}°</b> con {thousands(totals[mine])} puntos.
          {myRound === meId && next && (
            <>
              {" "}
              Te toca en la siguiente: <b>{next.song.title}</b>.
            </>
          )}
        </>
      ) : (
        "Mira cómo van en la TV."
      );
    const leaders = totals.filter((x) => x === Math.max(...totals)).length;
    go = next ? "Siguiente ronda" : leaders > 1 && !game.rounds.some((r) => r.tiebreak) ? "Al desempate" : "¿Quién ganó?";
  } else if (game.stage === "final") {
    const w = game.winners;
    title = w.length === 1 ? `¡Ganó ${game.teams[w[0]].name}!` : "¡Empate!";
    lead =
      w.length === 1
        ? `${listJoin(game.teams[w[0]].members.map((m) => playerName(room, m)))} · ${totals[w[0]]} puntos`
        : listJoin(w.map((k) => game.teams[k].name));
  } else if (game.stage === "singing") {
    const r = currentRound(game);
    title = r ? r.song.title : "¡Mira la TV!";
    lead = r ? `${listJoin(r.singers.filter((x): x is string => !!x).map((x) => playerName(room, x)))} se preparan.` : "";
  }
  const winColor = game.stage === "final" && game.winners.length === 1 ? teamColor(game.winners[0]) : undefined;
  return (
    <Shell testId="phone-watch">
      <MeChip room={room} meId={meId} game={game} onSettings={isHost ? onSettings : undefined} />
      <div
        style={{ marginTop: "auto", textAlign: "center", display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}
        className="rise"
      >
        <span className="lbl" style={{ color: "var(--spark)" }}>
          {game.stage === "final" ? "La noche terminó" : "Modo equipos"}
        </span>
        <h1 className="disp" style={{ fontSize: 36, lineHeight: "40px", color: winColor }}>
          {title}
        </h1>
        <p className="ptm-lead" style={{ margin: 0 }}>
          {lead}
        </p>
        {game.stage === "final" && mine != null && (
          <ShareResult
            spec={{
              mode: "Modo equipos",
              headline: game.winners.includes(mine) ? (game.winners.length > 1 ? "¡Empatamos arriba!" : "¡Ganamos!") : "¡Qué noche!",
              name: game.teams[mine].name,
              color: teamColor(mine),
              detail: `Equipo ${game.teams[mine].name} · ${listJoin(game.teams[mine].members.map((m) => playerName(room, m)))}`,
              stats: [
                { label: "Puesto", value: `${pos[mine]}.º` },
                { label: "Puntos", value: thousands(totals[mine]) },
              ],
              wall: game.rounds.map((r) => r.song.cover),
              // Al centro, la canción en que el equipo sacó más puntos.
              cover: [...game.rounds].sort(
                (x, y) => (y.scores.find((r) => r.team === mine)?.points ?? -1) - (x.scores.find((r) => r.team === mine)?.points ?? -1),
              )[0]?.song.cover,
              rows: game.teams
                .map((tm, k) => ({ name: tm.name, value: thousands(totals[k]), color: teamColor(k), me: k === mine, t: totals[k] }))
                .sort((a, b) => b.t - a.t),
            }}
          />
        )}
      </div>
      <div className="ptm-foot">
        {isHost && go ? (
          <button type="button" className="ptm-go" onClick={() => s({ type: "teamsNext" })} data-testid="teams-next">
            {go}
          </button>
        ) : game.stage !== "final" && game.stage !== "singing" ? (
          <WaitHost room={room} />
        ) : null}
        {game.stage === "final" && (
          <FeedbackButton where="phone-teams-final" className="btn btn-ghost btn-sm" label="¿Cómo estuvo? Opina o reporta un error" />
        )}
      </div>
    </Shell>
  );
}
