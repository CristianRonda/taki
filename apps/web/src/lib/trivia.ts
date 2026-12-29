// Modo Trivia: textos, colores y cálculos que comparten la TV y el celular.
import type { BlameTag, Question, QuestionKind, RoomView, TeamGame, TeamResult, TriviaGame, Vote } from "@taki/protocol";
import { listJoin, playerName, teamColor, thousands } from "./teams";

export const KIND: Record<QuestionKind, { label: string; short: string; color: string }> = {
  intro: { label: "Intro", short: "Intro", color: "var(--brand-2)" },
  vocals: { label: "Solo voz", short: "Voz", color: "var(--brand-3)" },
  lyric: { label: "Completa la letra", short: "Letra", color: "var(--brand)" },
  year: { label: "¿De qué año?", short: "Año", color: "var(--gold)" },
  cover: { label: "Portada borrosa", short: "Portada", color: "var(--lime)" },
  trueFalse: { label: "Verdadero o falso", short: "V o F", color: "var(--coral)" },
  emoji: { label: "Emojis", short: "Emojis", color: "var(--success)" },
  retold: { label: "Letra contada raro", short: "Contada", color: "var(--spark)" },
  fact: { label: "Dato curioso", short: "Dato", color: "var(--cloud)" },
};

/** Las de «verdadero o falso»: la de la biblioteca y los datos curiosos de antes (los nuevos traen cuatro opciones). */
export const isTF = (q: Pick<Question, "kind" | "options">) => q.kind === "trueFalse" || (q.kind === "fact" && q.options.length === 2);

/** Las figuras de las opciones (iguales en la TV y el celular: se reconocen sin leer). */
export const SHAPES = [
  { color: "var(--brand)", path: "M12 3 22 20H2z", name: "triángulo" },
  { color: "var(--brand-2)", path: "M12 2 22 12 12 22 2 12z", name: "rombo" },
  { color: "var(--gold)", path: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z", name: "círculo" },
  { color: "var(--lime)", path: "M3 3h18v18H3z", name: "cuadrado" },
];
export const TF_SHAPES = [
  { color: "var(--success)", path: "M4 12.5l5 5L20 6.5", name: "verdadero" },
  { color: "var(--coral)", path: "M5 5l14 14M19 5 5 19", name: "falso" },
];

export const shapeOf = (q: Question, i: number) => (isTF(q) ? TF_SHAPES[i] : SHAPES[i]) ?? SHAPES[0];

export const TAG: Record<BlameTag, { label: string; color: string }> = {
  blame: { label: "La culpa", color: "var(--coral)" },
  right: { label: "Tenía razón", color: "var(--success)" },
  saved: { label: "La salvaron", color: "var(--gold)" },
  near: { label: "El más cerca", color: "var(--success)" },
  far: { label: "El más lejos", color: "var(--coral)" },
};

/** Color de un equipo: con equipos, el de su puesto; en versus, el de la persona. */
export function sideColor(g: TriviaGame, k: number): string {
  return g.settings.versus ? (g.teams[k]?.color ?? teamColor(k)) : teamColor(k);
}

export const current = (g: TriviaGame): Question | null => g.questions[g.current] ?? null;
export const lastResults = (g: TriviaGame): TeamResult[] => g.results[g.current] ?? [];

export function teamOfPlayer(g: TriviaGame, id: string): number | null {
  const i = g.teams.findIndex((t) => t.members.includes(id));
  return i < 0 ? null : i;
}

/** «Pregunta 4 de 12 · Ronda 1». Rondas de 4 (de 5 con 20). */
export function roundOf(g: TriviaGame, i = g.current) {
  const per = g.total >= 20 ? 5 : 4;
  return { round: Math.floor(i / per) + 1, rounds: Math.max(1, Math.ceil(g.total / per)), per };
}

export const secs = (ms: number) => (ms / 1000).toLocaleString("es-EC", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " s";

/** Lo que dijo alguien (texto de la opción o el año). */
export function said(q: Question, choice: number): string {
  return q.kind === "year" ? String(choice) : (q.options[choice] ?? "?");
}

/** Cómo quedó la respuesta («Era Bad Bunny», «Era 1997», «Era verdadero»). */
export function truth(q: Question): string {
  if (q.answer == null) return "";
  if (q.kind === "year") return String(q.answer);
  if (isTF(q)) return q.answer === 0 ? "verdadero" : "falso";
  return q.options[q.answer] ?? "";
}

/** Por qué el equipo eligió eso (texto corto de la tarjeta de la TV). */
export function teamWhy(q: Question, r: TeamResult): string {
  const n = r.votes.length;
  if (r.choice == null) return "Nadie respondió";
  if (q.kind === "year") {
    const off = Math.abs(r.choice - (q.answer ?? r.choice));
    return n === 1
      ? `Dijo ${r.choice}${off ? ` · por ${off} ${off === 1 ? "año" : "años"}` : " · ¡exacto!"}`
      : `${n === 2 ? "El promedio" : "El del medio"}: ${r.choice}${off ? ` · por ${off}` : " · ¡exacto!"}`;
  }
  const same = r.votes.filter((v) => v.choice === r.choice).length;
  if (n === 1) return `Dijo ${said(q, r.choice)}`;
  const top = Math.max(...countBy(r.votes).values());
  const tied = [...countBy(r.votes).values()].filter((c) => c === top).length > 1;
  return tied ? `Empate: se fueron con ${said(q, r.choice)}` : `${same} de ${n} dijeron ${said(q, r.choice)}`;
}

function countBy(votes: Vote[]) {
  const m = new Map<number, number>();
  for (const v of votes) m.set(v.choice, (m.get(v.choice) ?? 0) + 1);
  return m;
}

/** Texto del celular: qué decidió tu equipo y por qué. */
export function teamStory(room: RoomView, g: TriviaGame, q: Question, r: TeamResult, meId: string): string {
  const name = g.teams[r.team]?.name ?? "";
  const who = (v: Vote) => (v.player === meId ? "tú" : playerName(room, v.player));
  const pts = r.points ? `Suman +${thousands(r.points)}.` : "Esta vez no suman.";
  if (r.choice == null) return `Nadie de ${name} respondió a tiempo.`;
  if (g.settings.versus) return r.correct || q.kind === "year" ? `Sumas +${thousands(r.points)}.` : "Esta vez no sumas.";
  if (q.kind === "year") {
    const list = r.votes.map((v) => `${who(v)} (${v.choice})`);
    if (r.votes.length === 1) return `${name} dijo ${r.choice}. ${pts}`;
    const how = r.votes.length === 2 ? "el promedio de" : "el del medio entre";
    return `Era ${q.answer}. ${name} dijo ${r.choice}: ${how} ${listJoin(list)}. ${pts}`;
  }
  const n = r.votes.length;
  const voters = r.votes.filter((v) => v.choice === r.choice);
  const top = Math.max(...countBy(r.votes).values());
  const tied = [...countBy(r.votes).values()].filter((c) => c === top).length > 1;
  const opt = said(q, r.choice);
  if (n === 1) return `${listJoin(voters.map(who))} dijo ${opt}. ${pts}`;
  if (tied) return `Empate en ${name}: va ${opt}, que ${listJoin(voters.map(who))} dijo más rápido. ${pts}`;
  const say = voters.length === 1 ? "dijo" : "dijeron";
  return `${capital(listJoin(voters.map(who)))} ${say} ${opt}: ${voters.length} de ${n}, así que ${name} se fue con ${opt}. ${pts}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «¿Quién tuvo la culpa?»: el veredicto y la frase de cada equipo. */
export function blameLines(room: RoomView, g: TriviaGame, q: Question, r: TeamResult) {
  const name = g.teams[r.team]?.name ?? "";
  const nm = (v: Vote) => playerName(room, v.player);
  const tagged = (t: BlameTag) => r.votes.filter((v) => v.tag === t);
  if (r.choice == null) return { verdict: "Nadie respondió", caption: "" };
  if (q.kind === "year") {
    const off = Math.abs(r.choice - (q.answer ?? r.choice));
    const verdict = `${name} dijo ${r.choice}${off ? ` · por ${off} ${off === 1 ? "año" : "años"}` : " · ¡exacto!"}`;
    const far = tagged("far")[0],
      near = tagged("near")[0];
    const caption =
      far && near
        ? r.votes.length === 2
          ? `Con dos, cuenta el promedio. ${nm(near)} estuvo más cerca; ${nm(far)} los movió a ${r.choice}.`
          : `${nm(far)} se fue hasta ${far.choice}. Por suerte cuenta el del medio.`
        : "Todos dijeron lo mismo.";
    return { verdict, caption };
  }
  const opt = said(q, r.choice);
  const same = r.votes.filter((v) => v.choice === r.choice).length;
  const top = Math.max(...countBy(r.votes).values());
  const tied = [...countBy(r.votes).values()].filter((c) => c === top).length > 1;
  const verdict = tied
    ? `Empate ${[...countBy(r.votes).values()].join(" a ")} · se fueron con ${opt}`
    : `Se fueron con ${opt} · ${same} de ${r.votes.length}`;
  let caption = "";
  const saved = tagged("saved"),
    blame = tagged("blame"),
    right = tagged("right");
  const saviours = r.votes.filter((v) => v.choice === q.answer);
  if (saved.length)
    caption = `${listJoin(saved.map(nm))} dijo ${said(q, saved[0].choice)}… pero ${listJoin(saviours.map(nm))} la salvaron.`;
  else if (blame.length && right.length)
    caption = tied
      ? `${listJoin(blame.map(nm))} respondió primero y se llevó al equipo. ${listJoin(right.map(nm))} tenía razón.`
      : `${listJoin(blame.map(nm))} los llevó a ${opt}. ${listJoin(right.map(nm))} tenía razón.`;
  else if (r.correct) caption = "Todos de acuerdo, y bien.";
  else caption = "Nadie le atinó. Nadie tiene la culpa… o todos.";
  return { verdict, caption };
}

/** Los equipos que salen en «¿Quién tuvo la culpa?» (los que votaron). */
export const blameTeams = (g: TriviaGame) => lastResults(g).filter((r) => r.votes.length > 0);

/** Segundos por pregunta por defecto y los de más para el año (igual que en taki-core). */
export const DEFAULT_SECS = 15;
export const YEAR_EXTRA = 5;

/** Lo que dura cada pantalla en la TV (igual que en taki-core). */
export const BLAME_LEAD = 0.6;
export const BLAME_SEG = 3.4;

/** Lo que dura «Armando la trivia» con `n` cartas (igual que `loading_ms` en taki-core). */
export function loadingPlan(n: number) {
  const lands: number[] = [];
  let L = 2.9;
  for (let k = 0; k < n; k++) {
    if (k) L += Math.max(0.3, 0.55 - 0.025 * k);
    lands.push(L);
  }
  const F = (lands[lands.length - 1] ?? 2.9) + 0.6;
  return { lands, F, D: F + 2.3 };
}

/** Puestos: 0 = primero (empates comparten puesto). */
export function ranking(totals: number[]): number[] {
  const order = totals.map((_, i) => i).sort((a, b) => totals[b] - totals[a] || a - b);
  const r: number[] = [];
  order.forEach((i, p) => (r[i] = p > 0 && totals[order[p - 1]] === totals[i] ? r[order[p - 1]] : p));
  return r;
}

export function totalsUntil(g: TriviaGame, upto: number): number[] {
  const t = g.teams.map(() => 0);
  g.results.slice(0, upto).forEach((q) => q.forEach((r) => (t[r.team] = (t[r.team] ?? 0) + r.points)));
  return t;
}

/**
 * La trivia como si fuera una noche de Equipos, para reusar el final de Equipos:
 * cada ronda de preguntas es una «ronda» con la carátula de su primera canción.
 * El final de Equipos tiene lugar para 4: en versus van los 4 mejores.
 */
export function asTeamGame(g: TriviaGame): TeamGame {
  const totals = totalsUntil(g, g.results.length);
  const order = g.teams.map((_, i) => i).sort((a, b) => totals[b] - totals[a] || a - b);
  const keep = order.slice(0, 4).sort((a, b) => a - b);
  const map = new Map(keep.map((k, i) => [k, i]));
  // Una carátula por pregunta en el final; con más de 10 no caben legibles: de a 2.
  const per = g.results.length > 10 ? 2 : 1;
  const rounds: TeamGame["rounds"] = [];
  for (let i = 0; i < g.results.length; i += per) {
    const qs = g.questions.slice(i, i + per);
    const song = qs.find((q) => q.song)?.song;
    const scores = keep.map((k) => ({
      team: map.get(k)!,
      singer: null,
      voice: null,
      tuning: null,
      votes: 0,
      points: g.results.slice(i, i + per).reduce((a, q) => a + (q.find((r) => r.team === k)?.points ?? 0), 0),
    }));
    rounds.push({
      itemId: `trivia-${i}`,
      song: {
        id: song?.id ?? "",
        title: per === 1 || i + 1 >= g.results.length ? `Pregunta ${i + 1}` : `Preguntas ${i + 1} y ${i + 2}`,
        artist: song?.artist ?? "",
        durationS: 0,
        hasLyrics: false,
        syncedLyrics: false,
        hasInstrumental: false,
        genre: null,
        genreLabel: null,
        year: song?.year ?? null,
        album: null,
        cover: song?.cover ?? null,
        style: null,
        voices: [],
      },
      proposedBy: [],
      singers: [],
      relay: false,
      parts: [],
      clip: null,
      tiebreak: false,
      scores,
    });
  }
  return {
    stage: "final",
    settings: g.roster.settings,
    teams: keep.map((k) => g.teams[k]),
    proposals: [],
    rounds,
    current: null,
    winners: g.winners.filter((w) => map.has(w)).map((w) => map.get(w)!),
    seed: g.total * 7 + g.results.length,
    short: [],
  };
}
