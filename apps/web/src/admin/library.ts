// Datos de la pantalla de la biblioteca (/admin). El filtrado, el orden, los
// grupos y la paginación los hace el servidor (taki-media/src/browse.rs).
import type { GenreDef, Song } from "@taki/protocol";
import type { SongTrivia, TriviaTab } from "../lib/aiQueue";

export type Issue =
  | "reported"
  | "noLyrics"
  | "unsyncedLyrics"
  | "lyricsOtherVersion"
  | "lyricsWrong"
  | "lyricsPartial"
  | "lyricsShifted"
  | "lyricsUnclear"
  | "noAiSeparation"
  | "noisyTitle"
  | "noGenre"
  | "noYear"
  | "noAlbum"
  | "noCover";

/** Lo que encontró «Revisar letras» (taki-media/src/review.rs). */
export type Verdict = "ok" | "shifted" | "otherVersion" | "partial" | "wrong" | "unclear";
export type LyricsReview = {
  verdict: Verdict;
  /** Parte de las palabras de la letra que se oyen en el audio (0–1). */
  matched: number;
  /** Cuánto correr toda la letra (ms; positivo = que salga después). */
  shiftMs: number | null;
  /** Parte de las líneas que hoy salen a tiempo (0–1). */
  onTime: number | null;
  /** Desde dónde conviene escuchar (ms). */
  firstBadMs: number | null;
  /** `whisper`, o `user` si alguien la escuchó y dijo que está bien. */
  by: string;
};

export type AdminSong = Song & {
  plays: number;
  bestScore: number | null;
  bestBy: string | null;
  addedAt: string;
  lyricLines: number;
  lyricsPreview: string[];
  lyricsOffsetMs: number | null;
  aiSeparated: boolean;
  audioMissing: boolean;
  inQueue: boolean;
  issues: Issue[];
  /** La revisión de la letra de hoy (null: no se revisó o la letra cambió). */
  review: LyricsReview | null;
  reviewPending: boolean;
  /** Lo que informaron desde un celular en la noche (null: nada, o ya se arregló). */
  report: SongReport | null;
  /** Lo que tiene para la trivia (preguntas, datos, emojis, letra contada). */
  trivia?: SongTrivia;
};

export type ReportReason = "lyricsOff" | "lyricsWrong" | "audio" | "other";
export type SongReport = { reason: ReportReason; by: string; at: string };

/** Lo que informaron, en palabras. */
export const REPORT_TEXT: Record<ReportReason, string> = {
  lyricsOff: "la letra no calza con lo que se canta",
  lyricsWrong: "la letra es de otra canción",
  audio: "el audio está mal",
  other: "algo no está bien",
};

export type PageInfo = { page: number; size: number; total: number; pages: number };
export type Group = { key: string; label: string; sub: string; songs: number; cover: string | null; theme: string | null };
export type LibraryGenre = GenreDef & { songs: number };

/** Texto de cada problema y si es grave (se nota al cantar) o solo falta un dato. */
export const ISSUES: Record<Issue, { label: string; hint: string; serious: boolean }> = {
  noLyrics: {
    label: "Sin letra",
    hint: "No se encontró la letra. Prueba «Volver a analizar» o corrige el título y el artista.",
    serious: true,
  },
  unsyncedLyrics: { label: "Letra sin tiempos", hint: "La letra avanza aproximada, no al ritmo.", serious: true },
  lyricsWrong: {
    label: "Letra equivocada",
    hint: "Casi nada de esta letra se oye en el audio: es de otra canción. Elige otra letra o sácala del audio.",
    serious: true,
  },
  lyricsPartial: {
    label: "Letra a medias",
    hint: "Solo una parte de la letra se oye en el audio. Sincronízala con el audio o elige otra letra.",
    serious: true,
  },
  reported: {
    label: "Informada",
    hint: "Alguien la marcó en la noche porque tiene un problema. Revísala y toca «Ya está bien».",
    serious: true,
  },
  lyricsShifted: {
    label: "Letra corrida",
    hint: "La letra es la correcta pero toda sale antes o después de que se cante. Se arregla corriéndola.",
    serious: true,
  },
  lyricsUnclear: {
    label: "Por escuchar",
    hint: "Whisper no entendió bien la voz de esta grabación: escúchala con la letra y márcala si está bien.",
    serious: false,
  },
  lyricsOtherVersion: {
    label: "Letra de otra versión",
    hint: "Los tiempos son de otra grabación (en vivo, dúo, remix). Toca «Sincronizar con el audio» o «Elegir otra letra».",
    serious: true,
  },
  noisyTitle: { label: "Título con ruido", hint: "El título trae cosas del video («Sub. Español», «Letra»…).", serious: true },
  noAiSeparation: { label: "Voz sin IA", hint: "La voz se quitó con el filtro rápido; la IA la limpia en segundo plano.", serious: false },
  noGenre: { label: "Sin género", hint: "Sale con el tema Neón Taki y no entra en las categorías.", serious: false },
  noYear: { label: "Sin año", hint: "No entra en las décadas (Los 80, Los 90…).", serious: false },
  noAlbum: { label: "Sin disco", hint: "No aparece agrupada por disco.", serious: false },
  noCover: { label: "Sin portada", hint: "Se muestra con el color de su ritmo y la inicial.", serious: false },
};

export const hasSerious = (s: AdminSong) => s.issues.some((i) => ISSUES[i].serious);

/** Filtros de la lista de canciones (van tal cual a /api/admin/songs). */
export type Filters = {
  q: string;
  sort: "recent" | "title" | "artist" | "year" | "plays" | "issues";
  genre: string;
  decade: string;
  year: string;
  artist: string;
  album: string;
  issues: "" | "any" | "serious" | "lyrics" | "data";
  /** Lo que tiene para la trivia: sin nada, sin datos curiosos o con datos por revisar. */
  trivia: TriviaTab;
};

export const NO_FILTERS: Filters = {
  q: "",
  sort: "recent",
  genre: "",
  decade: "",
  year: "",
  artist: "",
  album: "",
  issues: "",
  trivia: "",
};

/** La dirección para pedir una página con esos filtros (sin los vacíos). */
export function songsUrl(f: Filters, page: number, size = 24) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== "" && !(k === "sort" && v === "recent")) p.set(k, v);
  p.set("page", String(page));
  p.set("size", String(size));
  return `/api/admin/songs?${p}`;
}

/** Décadas para el filtro: desde los 50 hasta la actual. */
export function decades(now = new Date().getFullYear()) {
  const out: { value: string; label: string }[] = [];
  for (let d = Math.floor(now / 10) * 10; d >= 1950; d -= 10)
    out.push({ value: String(d), label: d < 2000 ? `Los ${d % 100}` : `Los ${d}` });
  return out;
}

/** Problemas de la letra (pestaña «Letras»); los demás van en «Datos». */
export const LYRICS_ISSUES: Issue[] = [
  "reported",
  "lyricsWrong",
  "noLyrics",
  "lyricsPartial",
  "lyricsOtherVersion",
  "unsyncedLyrics",
  "lyricsShifted",
  "lyricsUnclear",
];

/** «1,4 s», «23 s». */
export function fmtSeconds(ms: number) {
  const s = Math.abs(ms) / 1000;
  return `${s >= 10 ? Math.round(s) : s.toFixed(1).replace(".", ",")} s`;
}

/** Lo que encontró la revisión, en una frase para quien la va a escuchar. */
export function reviewText(r: LyricsReview): string {
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  switch (r.verdict) {
    case "wrong":
      return `Solo se oye el ${pct(r.matched)} de esta letra en el audio.`;
    case "partial":
      return `Se oye el ${pct(r.matched)} de la letra${r.onTime != null ? ` y sale a tiempo el ${pct(r.onTime)} de las líneas` : ""}.`;
    case "shifted":
      return r.shiftMs == null
        ? "Toda la letra va corrida."
        : r.shiftMs > 0
          ? `Toda la letra sale ${fmtSeconds(r.shiftMs)} antes de que se cante.`
          : `Toda la letra sale ${fmtSeconds(r.shiftMs)} después de que se canta.`;
    case "otherVersion":
      return `La letra es la correcta, pero solo el ${pct(r.onTime ?? 0)} de las líneas sale a tiempo: los tiempos son de otra versión.`;
    case "unclear":
      return "Whisper no entendió bien la voz: escúchala tú con la letra.";
    case "ok":
      return r.by === "user" ? "La escuchaste y está bien." : "Se canta bien.";
  }
}
