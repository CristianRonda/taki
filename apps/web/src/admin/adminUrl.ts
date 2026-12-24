// La dirección del admin dice dónde estás: la sección, los filtros, la página,
// el grupo abierto y la canción o el modal. Al recargar vuelves al mismo lugar.
//   /admin/artistas?d=…&p=2   /admin/canciones?q=amor&genero=salsa&cancion=abc
import { NO_FILTERS, type Filters, type Group } from "./library";

export type View =
  "songs" | "issues" | "artist" | "album" | "decade" | "genre" | "genres" | "import" | "share" | "ai" | "trivia" | "facts" | "people";

/** Cada sección con su nombre en la dirección. */
const SLUG: Record<View, string> = {
  songs: "canciones",
  issues: "problemas",
  artist: "artistas",
  album: "discos",
  decade: "decadas",
  genre: "por-genero",
  genres: "generos",
  import: "agregar",
  share: "exportar",
  ai: "ia",
  trivia: "preguntas",
  facts: "datos-curiosos",
  people: "personas",
};

/** Los filtros con su nombre en la dirección. */
const PARAM: Record<keyof Filters, string> = {
  q: "q",
  sort: "orden",
  genre: "genero",
  decade: "decada",
  year: "anio",
  artist: "artista",
  album: "disco",
  issues: "problema",
  trivia: "trivia",
};

/** Un paso del camino por los grupos (artista → disco). */
export type Step = { by: string; g: Group; set: Partial<Filters> };

export type AdminPlace = {
  view: View;
  filters: Filters;
  page: number;
  drill: Step[];
  issueTab: "lyrics" | "data";
  /** La canción abierta en el panel. */
  song: string | null;
  /** Los modales de trivia. */
  triviaSong: string | null;
  triviaArtist: string | null;
};

export const HOME: AdminPlace = {
  view: "songs",
  filters: NO_FILTERS,
  page: 1,
  drill: [],
  issueTab: "lyrics",
  song: null,
  triviaSong: null,
  triviaArtist: null,
};

export function placeToUrl(p: AdminPlace): string {
  const q = new URLSearchParams();
  for (const k of Object.keys(PARAM) as (keyof Filters)[]) {
    const v = p.filters[k];
    // Lo que puso el camino va en «d», no repetido como filtro.
    if (v !== NO_FILTERS[k] && !p.drill.some((s) => k in s.set)) q.set(PARAM[k], v);
  }
  if (p.drill.length)
    q.set("d", JSON.stringify(p.drill.map((s) => [s.by, s.g.key, s.g.label, s.g.sub, s.g.cover, Object.entries(s.set).flat()])));
  if (p.issueTab === "data") q.set("pestana", "datos");
  if (p.page > 1) q.set("p", String(p.page));
  if (p.song) q.set("cancion", p.song);
  if (p.triviaSong) q.set("preguntas", p.triviaSong);
  if (p.triviaArtist) q.set("trivia-artista", p.triviaArtist);
  const s = q.toString();
  return `/admin/${SLUG[p.view]}${s ? `?${s}` : ""}`;
}

export function urlToPlace(pathname: string, search: string): AdminPlace {
  const seg = pathname.replace(/\/+$/, "").split("/")[2] ?? "";
  const view = (Object.keys(SLUG) as View[]).find((v) => SLUG[v] === seg) ?? "songs";
  const q = new URLSearchParams(search);
  const filters: Filters = { ...NO_FILTERS };
  for (const k of Object.keys(PARAM) as (keyof Filters)[]) {
    const v = q.get(PARAM[k]);
    if (v != null) (filters as Record<string, string>)[k] = v;
  }
  let drill: Step[] = [];
  try {
    const raw = JSON.parse(q.get("d") ?? "[]") as [string, string, string, string, string | null, string[]][];
    drill = raw.map(([by, key, label, sub, cover, set]) => {
      const s: Partial<Filters> = {};
      for (let i = 0; i + 1 < (set ?? []).length; i += 2) (s as Record<string, string>)[set[i]] = set[i + 1];
      return { by, g: { key, label, sub: sub ?? "", songs: 0, cover: cover ?? null, theme: null }, set: s };
    });
  } catch {
    drill = [];
  }
  for (const st of drill) Object.assign(filters, st.set);
  const page = Math.max(1, Number(q.get("p")) || 1);
  return {
    view,
    filters,
    page,
    drill,
    issueTab: q.get("pestana") === "datos" ? "data" : "lyrics",
    song: q.get("cancion"),
    triviaSong: q.get("preguntas"),
    triviaArtist: q.get("trivia-artista"),
  };
}
