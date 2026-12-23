// Modo Equipos en la TV: elige la pantalla según la etapa del juego y la fase de la sala.
import type { RoomView, TeamGame } from "@taki/protocol";
import { currentRound } from "../../lib/teams";
import type { Taki } from "../../lib/useTaki";
import { TvDraw } from "./TvDraw";
import { TvFinal, TvScoreboard } from "./TvFinal";
import { TvRound } from "./TvRound";
import { TvForming, TvProposing, TvRounds } from "./TvTeamsSetup";
import "./teams.css";

/** La llave de la escena: la ronda entera (salida, canto y votos) es una sola, sin cortes. */
export function teamsSceneKey(room: RoomView): string | null {
  const g = room.teams;
  if (!g) return null;
  return g.stage === "singing" ? `teams-round-${g.current ?? 0}-${currentRound(g)?.itemId ?? ""}` : `teams-${g.stage}`;
}

export function TvTeams({ t, room, game }: { t: Taki; room: RoomView; game: TeamGame }) {
  const p = room.phase;
  switch (game.stage) {
    case "forming":
      return <TvForming t={t} room={room} game={game} />;
    case "proposing":
      return <TvProposing t={t} room={room} game={game} />;
    case "draw":
      return <TvDraw t={t} game={game} />;
    case "rounds":
      return <TvRounds t={t} room={room} game={game} />;
    case "singing": {
      const round = currentRound(game);
      if (!round) return <TvRounds t={t} room={room} game={game} />;
      const phase = p.phase === "playing" ? "playing" : p.phase === "results" ? "results" : "upNext";
      return (
        <TvRound
          t={t}
          room={room}
          game={game}
          round={round}
          itemId={round.itemId}
          phase={phase}
          paused={p.phase === "playing" && p.paused}
        />
      );
    }
    case "scoreboard":
      return <TvScoreboard t={t} room={room} game={game} />;
    case "final":
      return <TvFinal t={t} room={room} game={game} />;
  }
}
