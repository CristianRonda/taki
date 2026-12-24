// Modo Equipos en la TV antes de cantar: arma los equipos, las canciones de
// cada equipo y las rondas. Copia del canvas (pantallas 1, 3 y 6).
import { TeamsWaitMusic } from "../wait/Waits";
import type { RoomView, Round, TeamGame, TeamsSettings } from "@taki/protocol";
import { useState, type CSSProperties, type DragEvent } from "react";
import type { Taki } from "../../lib/useTaki";
import { initial, lengthOf, listJoin, playerName, suggestedRounds, teamColor, teamLimit, tint } from "../../lib/teams";
import { Bar, Board, Chip, Head } from "./Board";
import { inRoom } from "../../lib/night";

type Props = { t: Taki; room: RoomView; game: TeamGame };

const send = (t: Taki, m: Parameters<Taki["client"]["send"]>[0]) => t.client.send(m);

function setup(t: Taki, game: TeamGame, change: Partial<TeamsSettings>) {
  send(t, { type: "teamsSetup", settings: { ...game.settings, ...change } });
}

// ---------- 1 · Arma los equipos ----------

/** `trivia`: la misma pantalla para armar los equipos de la trivia (sin rondas ni canciones). */
export function TvForming({ t, room, game, trivia = false }: Props & { trivia?: boolean }) {
  const count = game.teams.length;
  const min = trivia ? 1 : 2;
  const shuffle = game.settings.assign === "shuffle";
  const [over, setOver] = useState<number | null>(null);
  const teams = game.teams.map((tm, k) => {
    const color = teamColor(k);
    const short = tm.members.length < min;
    return { ...tm, color, k, short, warnText: `Le falta ${min - tm.members.length}` };
  });
  const empty = teams.some((x) => x.members.length === 0);
  const ok = teams.every((x) => !x.short);
  const free = room.players.filter((p) => p.connected && !game.teams.some((tm) => tm.members.includes(p.id)));
  const rounds = game.settings.rounds ?? suggestedRounds(game);
  const piece = lengthOf(game) === "piece";
  const relay = game.settings.sing === "relay";
  const hint = !ok
    ? trivia
      ? "Cada equipo necesita al menos una persona."
      : "Cada equipo necesita de 2 a 4 personas."
    : free.length
      ? `Falta elegir: ${listJoin(free.map((p) => p.name))}.`
      : "Arrastra a alguien para cambiarlo de equipo.";
  const drop = (k: number) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const player = e.dataTransfer.getData("text/taki-player");
    if (player) send(t, { type: "teamMove", player, team: k });
  };
  return (
    <Board testId="tv-teams-forming">
      <TeamsWaitMusic />
      <Head
        label={trivia ? "Trivia musical" : "Modo equipos"}
        title="Arma los equipos"
        size={64}
        right={
          <div
            className="gs"
            style={{
              height: 48,
              borderRadius: 999,
              padding: "0 20px",
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: 15,
              color: "var(--ink-soft)",
              alignSelf: "flex-start",
            }}
          >
            {inRoom(room).length} en la sala · Código{" "}
            <b className="disp" style={{ color: "var(--ink)", fontSize: 20, letterSpacing: ".12em" }}>
              {room.code}
            </b>
          </div>
        }
      />
      <div
        className="g"
        style={{
          position: "absolute",
          left: 48,
          top: 150,
          width: 300,
          bottom: 112,
          borderRadius: 24,
          padding: 22,
          display: "flex",
          flexDirection: "column",
          gap: 20,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="lbl" style={{ color: "var(--ink-muted)" }}>
            Equipos
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {[2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className={`tm-pill ${n === count ? "on" : "gs"}`}
                style={{ width: 58, textAlign: "center", padding: 0 }}
                onClick={() => setup(t, game, { teams: n })}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="lbl" style={{ color: "var(--ink-muted)" }}>
            Cómo se arman
          </div>
          <button type="button" className={`tm-pill ${!shuffle ? "on" : "gs"}`} onClick={() => setup(t, game, { assign: "choose" })}>
            Cada quien elige
          </button>
          <button type="button" className={`tm-pill ${shuffle ? "on" : "gs"}`} onClick={() => setup(t, game, { assign: "shuffle" })}>
            Mezclar solos
          </button>
        </div>
        {!trivia && (
          <>
            <button
              type="button"
              style={{ all: "unset", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
              onClick={() => setup(t, game, { rounds: rounds >= 8 ? null : rounds + 1 })}
            >
              <div className="lbl" style={{ color: "var(--ink-muted)" }}>
                Rondas
              </div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>
                {rounds} {rounds === 1 ? "ronda" : "rondas"}{" "}
                <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-soft)" }}>
                  · {game.settings.rounds == null ? "sugerido" : "elegido"}
                </span>
              </div>
              <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>Para que todos canten al menos una vez</div>
            </button>
            <button
              type="button"
              style={{ all: "unset", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
              onClick={() => setup(t, game, { length: piece ? "full" : "piece" })}
            >
              <div className="lbl" style={{ color: "var(--ink-muted)" }}>
                Canción
              </div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{piece ? "Un pedazo de 1:30" : "Completa"}</div>
            </button>
            <button
              type="button"
              style={{ all: "unset", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
              onClick={() => setup(t, game, { sing: relay ? "together" : "relay" })}
            >
              <div className="lbl" style={{ color: "var(--ink-muted)" }}>
                Cómo se canta
              </div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{relay ? "Relevo por frases" : "Todos a la vez"}</div>
            </button>
          </>
        )}
      </div>

      <div
        style={{
          position: "absolute",
          left: 372,
          right: 48,
          top: 150,
          bottom: 112,
          display: "grid",
          gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
          gap: 16,
        }}
      >
        {teams.map((tm) => (
          <div
            key={tm.k}
            className="g rise wt-breathe"
            data-testid={`team-card-${tm.k}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(tm.k);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={drop(tm.k)}
            style={{
              borderRadius: 24,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              minWidth: 0,
              overflow: "hidden",
              animationDelay: `${tm.k * 0.08}s, ${tm.k * 1.2}s`,
              boxShadow: `inset 0 1px 0 var(--glass-hi),inset 0 0 0 ${over === tm.k ? 2 : 1}px ${over === tm.k ? tm.color : tint(tm.color, 33)},0 24px 60px var(--shade-soft)`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: tm.color,
                    boxShadow: `0 0 14px ${tm.color}`,
                    flex: "none",
                  }}
                />
                <span className="disp tm-ell" style={{ fontSize: 28, fontWeight: 700, color: tm.color }}>
                  {tm.name}
                </span>
              </div>
              <span style={{ fontSize: 14, fontWeight: 700, color: "var(--ink-soft)" }}>{tm.members.length}/4</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {tm.members.map((id) => {
                const name = playerName(room, id);
                const gone = !room.players.find((p) => p.id === id)?.connected;
                return (
                  <div
                    key={id}
                    className="gs"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/taki-player", id)}
                    style={{
                      height: 48,
                      borderRadius: 999,
                      padding: "0 16px 0 6px",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      cursor: "grab",
                      opacity: gone ? 0.45 : 1,
                    }}
                  >
                    <span className="tm-av" style={{ width: 36, height: 36, fontSize: 14, background: tm.color }}>
                      {initial(name)}
                    </span>
                    <span className="tm-ell" style={{ fontSize: 17, fontWeight: 600 }}>
                      {name}
                    </span>
                  </div>
                );
              })}
            </div>
            {tm.short && <div style={{ marginTop: "auto", fontSize: 14, fontWeight: 700, color: "var(--coral)" }}>{tm.warnText}</div>}
          </div>
        ))}
      </div>

      <Bar
        text={hint}
        extra={
          shuffle && (
            <button
              type="button"
              className="gs"
              style={{ height: 48, padding: "0 22px", borderRadius: 999, fontSize: 15, fontWeight: 700 }}
              onClick={() => send(t, { type: "teamsShuffle" })}
            >
              Mezclar otra vez
            </button>
          )
        }
        go={trivia ? "Listo: ¡a jugar!" : "Listo: a elegir canciones"}
        disabled={empty}
        onGo={() => send(t, { type: trivia ? "triviaNext" : "teamsNext" })}
      />
    </Board>
  );
}

// ---------- 3 · Las canciones de cada equipo ----------

export function Cover({ src, title, radius = 16, style }: { src?: string | null; title: string; radius?: number; style?: CSSProperties }) {
  return (
    <div className="tile" style={{ aspectRatio: "1 / 1", borderRadius: radius, ...style }}>
      {src ? (
        <img alt={title} src={src} />
      ) : (
        <div
          aria-label={title}
          style={{
            width: "100%",
            height: "100%",
            background: "linear-gradient(160deg, var(--brand-3), var(--brand) 55%, var(--atmo-plum))",
          }}
        />
      )}
    </div>
  );
}

export function TvProposing({ t, room, game }: Props) {
  const T = game.teams.length;
  const shared = game.proposals.find((p) => p.teams.length > 1);
  return (
    <Board testId="tv-teams-proposing">
      <div style={{ position: "absolute", left: 48, top: 36 }}>
        <div className="lbl" style={{ color: "var(--spark)" }}>
          Modo equipos
        </div>
        <h1 className="disp" style={{ margin: "6px 0 0", fontSize: 60, lineHeight: "62px", fontWeight: 700, letterSpacing: "-.04em" }}>
          ¿Qué cantamos <span style={{ color: "var(--brand)" }}>hoy?</span>
        </h1>
        <div style={{ marginTop: 6, fontSize: 17, color: "var(--ink-soft)" }}>Propón desde tu celular · hasta 2 por persona</div>
      </div>
      <div
        style={{
          position: "absolute",
          left: 48,
          right: 48,
          top: 190,
          display: "grid",
          gridTemplateColumns: `repeat(${T}, minmax(0, 1fr))`,
          gap: 24,
        }}
      >
        {game.teams.map((tm, c) => {
          const color = teamColor(c);
          const songs = game.proposals.filter((p) => p.teams.includes(c));
          const limit = teamLimit(tm.members.length);
          const cols = limit > 6 || T === 4 ? 4 : 3;
          return (
            <div key={c} style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ width: 12, height: 12, borderRadius: "50%", background: color }} />
                <b style={{ fontSize: 20 }}>{tm.name}</b>
                <span style={{ marginLeft: "auto", fontSize: 14, color: "var(--ink-soft)" }}>
                  {songs.length} de {limit}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 12 }}>
                {songs.map((s, k) => {
                  const others = s.teams.filter((x) => x !== c).map((x) => game.teams[x]?.name);
                  const by = s.by.filter((b) => tm.members.includes(b)).map((b) => playerName(room, b));
                  return (
                    <div
                      key={s.itemId}
                      className="rise"
                      style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, animationDelay: `${c * 0.1 + k * 0.08}s` }}
                    >
                      <Cover src={s.song.cover} title={s.song.title} />
                      <div className="tm-ell" style={{ fontSize: 13, fontWeight: 700, lineHeight: "16px" }}>
                        {s.song.title}
                      </div>
                      <div className="tm-ell" style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                        {[by[0] ?? tm.name, ...others.map((o) => `también ${o}`)].join(" · ")}
                      </div>
                    </div>
                  );
                })}
                {Array.from({ length: Math.max(0, limit - songs.length) }, (_, k) => (
                  <div
                    key={`e${k}`}
                    style={{ aspectRatio: "1 / 1", borderRadius: 16, border: "1px dashed color-mix(in srgb, var(--ink) 22%, transparent)" }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Bar
        text={
          shared
            ? `${shared.song.title} la propusieron ${listJoin(shared.teams.map((x) => game.teams[x]?.name ?? ""))}: cuenta para los dos.`
            : game.proposals.length
              ? "Cuando estén todas, se sortean las rondas."
              : "Cada equipo propone desde su celular. Un equipo puede no proponer nada."
        }
        go="¡Sortear!"
        disabled={!game.proposals.length}
        onGo={() => send(t, { type: "teamsNext" })}
      />
    </Board>
  );
}

// ---------- 6 · Así va la noche ----------

export function lengthLabel(game: TeamGame) {
  const len = lengthOf(game) === "piece" ? "Un pedazo de 1:30 · empieza en el coro" : "Canción completa";
  return game.settings.sing === "relay" ? `Relevo por frases · ${len}` : len;
}

export function proposedBy(game: TeamGame, r: Round) {
  return r.proposedBy.length ? listJoin(r.proposedBy.map((x) => game.teams[x]?.name ?? "")) : "";
}

export function TvRounds({ t, room, game }: Props) {
  const n = game.rounds.length;
  const twoCols = n > 4;
  const [drag, setDrag] = useState<number | null>(null);
  return (
    <Board testId="tv-teams-rounds">
      <Head
        label={`Modo equipos · ${n} ${n === 1 ? "ronda" : "rondas"}`}
        title="Así va la noche"
        right={<Chip>{lengthLabel(game)}</Chip>}
      />
      <div
        style={{
          position: "absolute",
          left: 48,
          right: 48,
          top: 160,
          display: "grid",
          gridTemplateColumns: twoCols ? "1fr 1fr" : "1fr",
          gridAutoFlow: twoCols ? "column" : "row",
          gridTemplateRows: twoCols ? `repeat(${Math.ceil(n / 2)}, auto)` : undefined,
          gap: 14,
        }}
      >
        {game.rounds.map((r, k) => {
          const first = r.proposedBy[0];
          const color = first == null ? "var(--ink)" : teamColor(first);
          const cv = twoCols ? 64 : 84;
          return (
            <div
              key={r.itemId + k}
              className="g rise"
              draggable
              onDragStart={() => setDrag(k)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (drag != null && drag !== k) send(t, { type: "teamsReorder", from: drag, to: k });
                setDrag(null);
              }}
              style={{
                borderRadius: 26,
                padding: twoCols ? "12px 16px" : "16px 20px",
                display: "flex",
                alignItems: "center",
                gap: twoCols ? 14 : 20,
                cursor: "grab",
                animationDelay: `${k * 0.12}s`,
                boxShadow: `inset 0 1px 0 var(--glass-hi),inset 0 0 0 1px ${tint(color, 27)},0 24px 60px var(--shade-soft)`,
              }}
            >
              <div style={{ width: twoCols ? 64 : 84, flex: "none" }}>
                <div className="lbl" style={{ color: "var(--ink-muted)" }}>
                  Ronda
                </div>
                <div className="disp" style={{ fontSize: twoCols ? 40 : 52, lineHeight: twoCols ? "40px" : "52px", fontWeight: 700 }}>
                  {k + 1}
                </div>
              </div>
              <Cover
                src={r.song.cover}
                title={r.song.title}
                radius={18}
                style={{ width: cv, height: cv, flex: "none", boxShadow: "0 10px 24px var(--shade)" }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="tm-ell" style={{ fontSize: twoCols ? 19 : 24, fontWeight: 700, letterSpacing: "-.01em" }}>
                  {r.song.title}
                </div>
                <div className="tm-ell" style={{ fontSize: 15, color: "var(--ink-soft)", marginTop: 3 }}>
                  {r.song.artist}
                  {r.tiebreak ? (
                    <> · desempate</>
                  ) : (
                    <>
                      {" "}
                      · la propuso <b style={{ color }}>{proposedBy(game, r)}</b>
                    </>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", gap: twoCols ? 4 : 8, flex: "none" }}>
                {r.singers.map((s, tk) =>
                  s ? (
                    twoCols ? (
                      <span
                        key={tk}
                        className="tm-av"
                        title={playerName(room, s)}
                        style={{ width: 36, height: 36, fontSize: 13, background: teamColor(tk) }}
                      >
                        {initial(playerName(room, s))}
                      </span>
                    ) : (
                      <span
                        key={tk}
                        className="gs"
                        style={{
                          height: 46,
                          borderRadius: 999,
                          padding: "0 16px 0 5px",
                          display: "flex",
                          alignItems: "center",
                          gap: 9,
                          fontSize: 15,
                          fontWeight: 600,
                        }}
                      >
                        <span className="tm-av" style={{ width: 36, height: 36, fontSize: 13, background: teamColor(tk) }}>
                          {initial(playerName(room, s))}
                        </span>
                        {playerName(room, s)}
                      </span>
                    )
                  ) : null,
                )}
              </div>
            </div>
          );
        })}
      </div>
      <Bar
        text={<ShortWarning game={game} fallback="Canta uno de cada equipo, por turnos. El anfitrión puede cambiar el orden." />}
        go="¡Empezar la ronda 1!"
        onGo={() => send(t, { type: "teamsNext" })}
      />
    </Board>
  );
}

/** Si a un equipo le falta gente conectada, la TV le avisa al anfitrión. */
export function ShortWarning({ game, fallback }: { game: TeamGame; fallback: React.ReactNode }) {
  if (!game.short.length) return <>{fallback}</>;
  const names = listJoin(game.short.map((x) => game.teams[x]?.name ?? ""));
  return (
    <span style={{ color: "var(--coral)", fontWeight: 700 }}>
      {game.short.length > 1 ? `A ${names} les falta gente` : `Al equipo ${names} le falta gente`}: muévele a alguien desde tu celular o
      sigan así.
    </span>
  );
}
