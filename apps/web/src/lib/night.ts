// Textos y listas de la noche (los ids salen de taki-core: genre.rs y model.rs).
import type { AwardCategory, GameMode, RoomView, ScoreMode, SingerScore } from "@taki/protocol";

export const MODES: {
  id: GameMode;
  name: string;
  short: string;
  sub: string;
  desc: string;
  meta: string;
  soon?: boolean;
  color: string;
  icon: string;
}[] = [
  {
    id: "free",
    name: "Karaoke libre",
    short: "karaoke libre",
    sub: "Cola libre, solo o a dúo",
    desc: "Cada quien pone sus canciones en la cola, solo o a dúo. Puntaje por voz y por público.",
    meta: "1 o 2 por canción",
    color: "var(--brand)",
    icon: "M9 2h6v12H9zM5 10a7 7 0 0 0 14 0M12 17v5",
  },
  {
    id: "battle",
    name: "Batalla a dúo",
    short: "la batalla",
    sub: "Misma canción, 1 contra 1",
    desc: "Dos personas cantan la misma canción frente a frente. Gana la mejor voz… o la favorita del público.",
    meta: "1 contra 1",
    color: "var(--brand-2)",
    icon: "M4 20l7-7M13 11l7-7M15 4h5v5M4 4l7 7M13 13l7 7M15 20h5v-5",
  },
  {
    id: "teams",
    name: "Equipos",
    short: "por equipos",
    sub: "De 2 a 4 equipos, por rondas",
    desc: "Cada equipo propone canciones, se sortean y en cada ronda canta uno de cada equipo. Los puntos se suman por equipo.",
    meta: "2 a 4 equipos",
    color: "var(--lime)",
    icon: "M9 7a3 3 0 1 0 0 .01M17 8a2.5 2.5 0 1 0 0 .01M3 20a6 6 0 0 1 12 0M15 20a4.5 4.5 0 0 1 7-3.7",
  },
  {
    id: "trivia",
    name: "Trivia musical",
    short: "la trivia",
    sub: "Preguntas con tus canciones",
    desc: "Suena un pedacito y sale una pregunta: la canción, el año, la letra o la portada. Cada uno responde en su celular y más rápido es más puntos.",
    meta: "Por equipos o cada uno",
    color: "var(--gold)",
    icon: "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V15M12 19h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
  },
];

export const modeOf = (id: GameMode) => MODES.find((m) => m.id === id) ?? MODES[0];

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "mix", label: "Mix de todo" },
  { id: "c80", label: "Los 80" },
  { id: "c90", label: "Los 90" },
  { id: "c00", label: "Los 2000" },
  { id: "now", label: "Actuales" },
  { id: "regg", label: "Reggaetón" },
  { id: "bal", label: "Baladas" },
  { id: "rock", label: "Rock en español" },
  { id: "sal", label: "Salsa y bachata" },
  { id: "mine", label: "Las de nuestra biblioteca" },
];

export const SCORING: { id: ScoreMode; label: string }[] = [
  { id: "voice", label: "Solo voz" },
  { id: "voicePublic", label: "Voz + público" },
  { id: "public", label: "Solo público" },
];

export const AWARD_LABEL: Record<AwardCategory, string> = {
  angelVoice: "Voz de ángel",
  bestDuo: "Mejor dúo",
  moreHeartThanTalent: "Le puso más ganas que talento",
  dramaKing: "Rey del drama",
  crowdFavorite: "Favorito del público",
};

/** 8420 → «8.420». */
export const fmtPoints = (n: number) => Math.round(n).toLocaleString("es-EC").replace(/,/g, ".");
/** 3.5 → «3,5». */
export const fmtStars = (n: number) => n.toFixed(1).replace(".", ",").replace(",0", "");

export const playerOf = (room: RoomView, id: string) => room.players.find((p) => p.id === id);
export const nameOf = (room: RoomView, id: string) => playerOf(room, id)?.name ?? "?";
export const namesOf = (room: RoomView, ids: string[]) => ids.map((id) => nameOf(room, id)).join(" y ");

/** Puntaje de una canción según el modo de la noche (voz 0–10.000; público 1–5★ → ×2.000). */
export function songPoints(s: SingerScore, scoring: ScoreMode): number | null {
  const v = s.voice?.points ?? null;
  const p = s.public != null ? s.public * 2000 : null;
  if (scoring === "voice") return v;
  if (scoring === "public") return p;
  if (v == null && p == null) return null;
  if (v == null) return p;
  if (p == null) return v;
  return Math.round(v * 0.6 + p * 0.4);
}

export type RankRow = { player: string; points: number; songs: number; voice: number | null; pub: number | null };

/** Ranking de la noche: suma de puntos de cada canción cantada. */
export function ranking(room: RoomView, upTo = room.history.length): RankRow[] {
  const rows = new Map<string, RankRow & { vs: number[]; ps: number[] }>();
  for (const p of room.players) rows.set(p.id, { player: p.id, points: 0, songs: 0, voice: null, pub: null, vs: [], ps: [] });
  for (const h of room.history.slice(0, upTo)) {
    if (h.skipped) continue;
    for (const s of h.scores) {
      const r = rows.get(s.player);
      if (!r) continue;
      r.songs++;
      r.points += songPoints(s, room.settings.scoring) ?? 0;
      if (s.voice) r.vs.push(s.voice.points);
      if (s.public != null) r.ps.push(s.public);
    }
  }
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return [...rows.values()]
    .map(({ vs, ps, ...r }) => ({ ...r, voice: avg(vs), pub: avg(ps) }))
    .sort((a, b) => b.points - a.points || b.songs - a.songs);
}

/** «Te toca en 3»: cuántas canciones faltan para la primera mía. */
export function turnsUntilMine(room: RoomView, me: string): number | null {
  const i = room.queue.findIndex((q) => q.singers.includes(me));
  return i < 0 ? null : i;
}

/** Quienes están en la sala (sin los que el anfitrión quitó; esos siguen en los resultados). */
export function inRoom(room: Pick<RoomView, "players">) {
  return room.players.filter((p) => !p.removed);
}
