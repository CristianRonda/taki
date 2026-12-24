// Modo Trivia en la TV: elige la pantalla según la etapa de la partida y lleva la
// música (que sigue de una pantalla a otra sin cortarse).
import type { RoomView, TriviaGame } from "@taki/protocol";
import { useEffect, useMemo } from "react";
import { listJoin, playerName, teamColor } from "../../lib/teams";
import { asTeamGame } from "../../lib/trivia";
import type { Taki } from "../../lib/useTaki";
import { TvFinal } from "../teams/TvFinal";
import { TvForming } from "../teams/TvTeamsSetup";
import { useTriviaAudio } from "./audio";
import { TvBlame } from "./TvBlame";
import { TvLoading } from "./TvLoading";
import { TvAnswer, TvQuestion } from "./TvQuestion";
import { TvStandings } from "./TvStandings";
import { TriviaWaitArt } from "../wait/Waits";
import "../teams/teams.css";
import "./trivia.css";

/** La llave de la escena: cada pregunta y cada etapa entran con un fundido. */
export function triviaSceneKey(room: RoomView): string | null {
  const g = room.trivia;
  if (!g) return null;
  return ["question", "answer", "blame", "standings"].includes(g.stage) ? `trivia-${g.stage}-${g.current}` : `trivia-${g.stage}`;
}

/** La música de la partida: va fuera de la escena para no cortarse entre pantallas. */
export function TriviaMusic({ game, offset }: { game: TriviaGame; offset: number }) {
  useTriviaAudio(game, offset);
  return null;
}

export function TvTrivia({ t, room, game }: { t: Taki; room: RoomView; game: TriviaGame }) {
  // Teclas de la compu: S salta, espacio pausa.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key.toLowerCase() === "s") t.client.send({ type: "triviaSkip" });
      else if (e.key === " " && ["question", "answer", "blame", "standings"].includes(game.stage)) {
        e.preventDefault();
        t.client.send({ type: "triviaPause", paused: game.pausedAt == null });
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [game.stage, game.pausedAt, t.client]);
  switch (game.stage) {
    case "setup":
      return <TvSetup t={t} room={room} game={game} />;
    case "forming":
      return <TvForming t={t} room={room} game={game.roster} trivia />;
    case "loading":
      return <TvLoading room={room} g={game} />;
    case "question":
      return <TvQuestion t={t} room={room} g={game} />;
    case "answer":
      return <TvAnswer room={room} g={game} />;
    case "blame":
      return <TvBlame room={room} g={game} />;
    case "standings":
      return <TvStandings room={room} g={game} />;
    case "final":
      return <TriviaFinal t={t} room={room} game={game} />;
  }
}

function TriviaFinal({ t, room, game }: { t: Taki; room: RoomView; game: TriviaGame }) {
  const g = useMemo(() => asTeamGame(game), [game.winners.join(), game.results.length]);
  return <TvFinal t={t} room={room} game={g} />;
}

/** Mientras el anfitrión arma la trivia en su celular. */
function TvSetup({ t, room, game }: { t: Taki; room: RoomView; game: TriviaGame }) {
  const host = playerName(room, room.hostId);
  const teams = game.roster.teams.filter((tm) => tm.members.length);
  // La espera mientras el anfitrión arma: signos flotando o la ruleta, al azar.
  return (
    <TriviaWaitArt
      t={t}
      chips={
        <>
          {teams.map((tm, k) => (
            <span key={tm.name} className="g wt-chip">
              <i style={{ background: teamColor(k) }} />
              {tm.name} · {listJoin(tm.members.map((m) => playerName(room, m)))}
            </span>
          ))}
        </>
      }
    >
      <span className="wt-kicker">Trivia musical</span>
      <h1 className="disp">{host ? `${host} está armando la trivia` : "Armando la trivia"}</h1>
      <p className="wt-lead">Suena un pedacito, sale una pregunta y cada uno responde en su celular. Más rápido, más puntos.</p>
      {game.problem && (
        <div className="g" style={{ borderRadius: 20, padding: "14px 18px", fontSize: 18, color: "var(--gold)" }}>
          {game.problem}
        </div>
      )}
    </TriviaWaitArt>
  );
}
