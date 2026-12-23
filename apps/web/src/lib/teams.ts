// Modo Equipos: datos que comparten la TV y el celular (los calcula taki-core;
// aquí solo se leen y se les da color).
import type { Player, Round, RoomView, TeamGame } from "@taki/protocol";

/** Color de cada puesto (Rojo, Azul, Verde, Dorado), desde los tokens. */
export const TEAM_VARS = ["var(--coral)", "var(--brand-2)", "var(--lime)", "var(--gold)"];
export const teamColor = (i: number) => TEAM_VARS[i] ?? "var(--ink-muted)";

/** El color con transparencia (`pct` de 0 a 100). */
export const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

export const initial = (name: string) => (name.trim()[0] ?? "?").toUpperCase();

export function teamOf(game: TeamGame, playerId: string): number | null {
  const i = game.teams.findIndex((t) => t.members.includes(playerId));
  return i < 0 ? null : i;
}

export function playerName(room: RoomView, id: string | null | undefined): string {
  return (id && room.players.find((p) => p.id === id)?.name) || "Alguien";
}

export function players(room: RoomView, ids: string[]): Player[] {
  return ids.map((id) => room.players.find((p) => p.id === id)).filter((p): p is Player => !!p);
}

/** Rondas sugeridas (igual que taki-core): para que todos canten una vez. */
export function suggestedRounds(game: TeamGame): number {
  const biggest = Math.max(1, ...game.teams.map((t) => t.members.length));
  const proposing = new Set(game.proposals.flatMap((p) => p.teams)).size;
  return Math.min(8, Math.max(biggest, proposing, 1));
}

/** Largo de la canción: completa con 2 equipos, un pedazo con 3 o 4. */
export function lengthOf(game: TeamGame): "full" | "piece" {
  return game.settings.length ?? (game.teams.length <= 2 ? "full" : "piece");
}

/** Hasta cuántas canciones puede proponer un equipo: 2 por persona, máximo 8. */
export const teamLimit = (members: number) => Math.min(8, Math.max(2, members * 2));

export const currentRound = (game: TeamGame): Round | null => (game.current == null ? null : (game.rounds[game.current] ?? null));

/** Lista en español: «Ana, Diego y Luis». */
export function listJoin(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return names.slice(0, -1).join(", ") + " y " + names[names.length - 1];
}

/** 9120 → «9.120». */
export const thousands = (n: number) => Math.round(n).toLocaleString("es-EC").replace(/,/g, ".");

/** Puesto de cada equipo con empates (los empatados comparten puesto). */
export function places(totals: number[]): number[] {
  return totals.map((t) => totals.filter((x) => x > t).length + 1);
}

/** Qué equipo canta cada línea en el relevo (−1: todos). Sin relevo: todos. */
export function relayTeamAt(round: Round | null, line: number): number {
  if (!round?.relay || line < 0) return -1;
  return round.parts[line] ?? -1;
}
