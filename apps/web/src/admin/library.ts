// Datos de la pantalla de la biblioteca (/admin). El filtrado, el orden, los
// grupos y la paginación los hace el servidor (taki-media/src/browse.rs).
import type { GenreDef, Song } from "@taki/protocol";

export type Issue =
  "noLyrics" | "unsyncedLyrics" | "lyricsOtherVersion" | "noAiSeparation" | "noisyTitle" | "noGenre" | "noYear" | "noAlbum" | "noCover";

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
  issues: "" | "any" | "serious";
};

export const NO_FILTERS: Filters = { q: "", sort: "recent", genre: "", decade: "", year: "", artist: "", album: "", issues: "" };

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
