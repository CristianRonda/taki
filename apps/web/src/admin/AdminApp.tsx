// /admin — La biblioteca: revisar, corregir, volver a analizar y borrar canciones,
// agrupadas como en una app de música, y los géneros que se reconocen solos.
// Solo funciona en la compu donde corre Taki (el servidor rechaza a los celulares).
import { useEffect, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { themeVars } from "../lib/genre";
import { log } from "../lib/logger";
import { fmtTime, Logo } from "../ui/common";
import { Icon } from "../ui/bits";
import { GenresManager } from "./GenresManager";
import { ImportPanel } from "./ImportPanel";
import { SharePanel } from "./SharePanel";
import { AiPanel } from "./AiPanel";
import { FactsReview } from "./FactsReview";
import { TriviaBank } from "./TriviaBank";
import { PeoplePanel } from "./PeoplePanel";
import { Cover } from "./Cover";
import { ActivityBubble } from "../ui/ActivityBubble";
import { ListSkeleton } from "../ui/Skeleton";
import { Segmented } from "../ui/Segmented";
import { ReviewRow, ReviewStatus } from "./LyricsReview";
import { LyricsTools } from "./LyricsTools";
import { LyricsEditorHost } from "./editorHost";
import { SongTable } from "./SongTable";
import { SongTriviaModal } from "./SongTrivia";
import { ArtistTriviaModal } from "./ArtistTrivia";
import { send } from "./ui";
import { TRIVIA_TABS, sumCost, useJobCost, NO_TRIVIA } from "../lib/aiQueue";
import { usd } from "../lib/ai";
import { VoicesEditor } from "./VoicesEditor";
import {
  decades,
  ISSUES,
  NO_FILTERS,
  songsUrl,
  type AdminSong,
  type Filters,
  type Group,
  type LibraryGenre,
  type PageInfo,
} from "./library";
import "./admin.css";
import { placeToUrl, urlToPlace, type AdminPlace, type Step, type View } from "./adminUrl";
import { Palette, type PaletteHit } from "./Palette";
import { SEARCH } from "./icons";
import { FeedbackButton } from "../ui/Feedback";
import { usePhone } from "./usePhone";
import { ask } from "../ui/Ask";

type Counts = { all: number; serious: number; lyrics: number; data: number };

/** Íconos del menú (trazos de 24×24): con el menú angosto solo se ven ellos. */
const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: "songs", label: "Canciones", icon: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" },
  { id: "issues", label: "Con problemas", icon: "M12 3 2 20h20L12 3zM12 10v4M12 17.5h.01" },
  { id: "artist", label: "Artistas", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
  { id: "album", label: "Discos", icon: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" },
  { id: "decade", label: "Décadas", icon: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5" },
  { id: "genre", label: "Por género", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { id: "genres", label: "Editar géneros", icon: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4" },
  { id: "import", label: "Agregar canciones", icon: "M12 5v14M5 12h14" },
  { id: "share", label: "Exportar e importar", icon: "M12 3v12M8 11l4 4 4-4M4 17v3h16v-3" },
  {
    id: "people",
    label: "Personas",
    icon: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7M18 14a6 6 0 0 1 4 7",
  },
  {
    id: "ai",
    label: "Trivia e IA",
    icon: "M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4zM18 15l.9 2.1 2.1.9-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z",
  },
  {
    id: "trivia",
    label: "Banco de preguntas",
    icon: "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V15M12 19h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
  },
  {
    id: "facts",
    label: "Datos curiosos",
    icon: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  },
];
/** El menú en grupos (acordeón). Un grupo de una sola vista sale como botón directo. */
const NAV_GROUPS: { id: string; label: string; icon: string; views: View[] }[] = [
  { id: "songs", label: "Canciones", icon: VIEWS[0].icon, views: ["songs", "issues", "artist", "album", "decade", "genre"] },
  { id: "add", label: "Organizar", icon: "M12 5v14M5 12h14", views: ["import", "share", "genres"] },
  { id: "trivia", label: "Trivia", icon: VIEWS.find((v) => v.id === "ai")!.icon, views: ["ai", "trivia", "facts"] },
  { id: "people", label: "Personas", icon: "", views: ["people"] },
];
/** En el menú, dentro de «Canciones», la vista de todas se llama así. */
const NAV_LABEL: Partial<Record<View, string>> = { songs: "Todas" };
/** Qué grupos están abiertos: se recuerda en esta compu. */
const GROUPS_KEY = "taki.admin.navOpen";
const CHEVRON = "M9 6l6 6-6 6";
const TV_ICON = "M3 5h18v12H3zM8 21h8M12 17v4";
const COLLAPSE_ICON = "M15 6l-6 6 6 6";
const MENU_ICON = "M4 7h16M4 12h16M4 17h16";
/** El menú de la izquierda, angosto o ancho: se recuerda en esta compu. */
const NAV_KEY = "taki.admin.navMini";

const SORTS: { id: Filters["sort"]; label: string }[] = [
  { id: "recent", label: "Recién agregadas" },
  { id: "title", label: "Nombre (A–Z)" },
  { id: "artist", label: "Artista (A–Z)" },
  { id: "year", label: "Año (nuevas primero)" },
  { id: "plays", label: "Más cantadas" },
  { id: "issues", label: "Con problemas primero" },
];

/** Pantallas de administrar (sin lista de canciones ni filtros). */
const MANAGE: View[] = ["genres", "import", "share", "people", "ai", "trivia", "facts"];

/** Qué filtro abre cada grupo al tocarlo. */
const GROUP_FILTER: Partial<Record<View, keyof Filters>> = { artist: "artist", album: "album", decade: "decade", genre: "genre" };

/**
 * Un paso al entrar en un grupo: Artistas → un artista (sus discos) → un disco
 * (sus canciones). `set`: los filtros que puso, para sacarlos al volver.
 */
/** El grupo especial «Todas sus canciones» dentro de un artista. */
const ALL_KEY = "\u0000all";

export function AdminApp() {
  // Dónde estabas: sale de la dirección (al recargar vuelves al mismo lugar).
  const [start] = useState(() => urlToPlace(location.pathname, location.search));
  const [view, setView] = useState<View>(start.view);
  const [filters, setFilters] = useState<Filters>(start.filters);
  const [page, setPage] = useState(start.page);
  const [songs, setSongs] = useState<AdminSong[] | null>(null);
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [counts, setCounts] = useState<Counts>({ all: 0, serious: 0, lyrics: 0, data: 0 });
  /** Datos curiosos por revisar (el número del menú). */
  const [factsPending, setFactsPending] = useState(0);
  /** «Ver el dato curioso»: abre «Datos curiosos» con solo ese. */
  const [factFocus, setFactFocus] = useState<number | null>(null);
  const [issueTab, setIssueTab] = useState<"lyrics" | "data">(start.issueTab);
  /** Las canciones elegidas (casillas), aunque estén en otra página. */
  const [picked, setPicked] = useState<Map<string, AdminSong>>(new Map());
  const [triviaCounts, setTriviaCounts] = useState<Record<string, number>>({});
  /** «Preguntas» de una canción y «Trivia del artista»: las ventanas. */
  const [triviaSong, setTriviaSong] = useState<string | null>(start.triviaSong);
  const [triviaArtist, setTriviaArtist] = useState<string | null>(start.triviaArtist);
  const [bulkMsg, setBulkMsg] = useState<{ text: string; err?: boolean; queue?: boolean } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const jobCost = useJobCost();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [drill, setDrill] = useState<Step[]>(start.drill);
  const [genres, setGenres] = useState<LibraryGenre[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<AdminSong | null>(null);
  /** La canción que dice la dirección, mientras se trae (para no borrarla de la dirección). */
  const [wantSong, setWantSong] = useState<string | null>(start.song);
  useEffect(() => {
    if (!wantSong) return;
    getJson<AdminSong>(`/api/admin/songs/${encodeURIComponent(wantSong)}`)
      .then((s) => setOpen(s))
      .catch(() => log("warn", "Admin: la canción de la dirección ya no está", { id: wantSong }))
      .finally(() => setWantSong(null));
  }, [wantSong]);

  // La dirección sigue a lo que se ve. Cambiar de sección es un paso más del
  // historial («Atrás» vuelve); filtros, página y paneles solo la reemplazan.
  const place: AdminPlace = { view, filters, page, drill, issueTab, song: open?.id ?? wantSong, triviaSong, triviaArtist };
  const url = placeToUrl(place);
  const urlView = useRef(view);
  useEffect(() => {
    if (url === location.pathname + location.search) return;
    if (urlView.current !== view) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    urlView.current = view;
  }, [url]);
  useEffect(() => {
    const onPop = () => {
      const p = urlToPlace(location.pathname, location.search);
      urlView.current = p.view;
      setView(p.view);
      setFilters(p.filters);
      setPage(p.page);
      setDrill(p.drill);
      setIssueTab(p.issueTab);
      setTriviaSong(p.triviaSong);
      setTriviaArtist(p.triviaArtist);
      if (p.song !== (openRef.current?.id ?? null)) {
        setOpen(null);
        setWantSong(p.song);
      }
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const openRef = useRef(open);
  openRef.current = open;

  // ⌘K / Ctrl+K: buscar en todo el admin (dentro del editor de letra busca en la letra).
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      if (document.querySelector("[data-testid='lyrics-editor']")) return;
      e.preventDefault();
      setPalette((v) => !v);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  const pickHit = (h: PaletteHit) => {
    setPalette(false);
    if (h.kind === "view") return go(h.id);
    if (h.kind === "song") return setOpen(h.song);
    // Artista o género: su sección con el grupo ya abierto.
    const by = h.kind === "artist" ? "artist" : "genre";
    const g: Group =
      h.kind === "artist"
        ? h.g
        : { key: h.genre.id, label: h.genre.name, sub: "", songs: h.genre.songs, cover: null, theme: h.genre.theme };
    const set: Partial<Filters> = { [by]: g.key };
    setView(by);
    setBulkMsg(null);
    setFactFocus(null);
    setFilters({ ...NO_FILTERS, ...set });
    setDrill([{ by, g, set }]);
    setPage(1);
  };
  /** El panel de la canción se va deslizando antes de desaparecer. */
  const [panelOut, setPanelOut] = useState(false);
  const closePanel = () => {
    setPanelOut(true);
    setTimeout(() => {
      setOpen(null);
      setPanelOut(false);
    }, 220);
  };
  // Esc cierra el panel de la canción (si no hay un editor o un diálogo encima).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".sheet-bg, [role='menu'], .tv-preview-back")) return;
      closePanel();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  const [miniPref, setMini] = useState(() => localStorage.getItem(NAV_KEY) === "1");
  // En el celular el menú angosto (solo íconos) no se usa: se abre completo encima.
  const phone = usePhone();
  const mini = miniPref && !phone;
  // En el celular el menú se abre encima, con el botón de la barra de arriba.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    if (!navOpen) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [navOpen]);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '["songs"]') as string[]);
    } catch {
      return new Set(["songs"]);
    }
  });
  const toggleGroup = (id: string) =>
    setOpenGroups((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      localStorage.setItem(GROUPS_KEY, JSON.stringify([...n]));
      return n;
    });
  // El desplegable abierto del menú angosto (un grupo a la vez).
  const [fly, setFly] = useState<string | null>(null);
  useEffect(() => {
    if (!fly) return;
    const out = (e: PointerEvent) => !(e.target as Element).closest?.(".mini-group.flying") && setFly(null);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setFly(null);
    };
    addEventListener("pointerdown", out, true);
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("pointerdown", out, true);
      removeEventListener("keydown", key, true);
    };
  }, [fly]);
  const toggleMini = () =>
    setMini((m) => {
      localStorage.setItem(NAV_KEY, m ? "0" : "1");
      return !m;
    });
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  // Tarjetas de «Letras» recién arregladas: se quedan unos segundos aunque la
  // lista ya no las traiga, en el lugar donde estaban.
  const [held, setHeld] = useState<Map<string, { song: AdminSong; at: number }>>(new Map());
  const hold = (song: AdminSong, at: number, on: boolean) =>
    setHeld((m) => {
      const next = new Map(m);
      if (on) next.set(song.id, { song, at: Math.max(0, at) });
      else next.delete(song.id);
      return next;
    });

  // Qué se agrupa ahora (o null: la lista de canciones). Dentro de un artista, sus discos.
  const groupBy: string | null = !GROUP_FILTER[view]
    ? null
    : drill.length === 0
      ? view
      : view === "artist" && drill.length === 1
        ? "album"
        : null;
  const isGroupView = groupBy != null;
  /** El disco abierto: va a la izquierda, con sus canciones a la derecha. */
  const album = drill.find((d) => d.by === "album")?.g ?? null;
  const groupLabel = drill.length ? drill[drill.length - 1].g.label : null;
  // Lo que se ve en la lista es de la última respuesta: la vista cambia junto
  // con sus datos (sin mezclar la lista vieja con la vista nueva). Si la nueva
  // tarda, un esqueleto; si llega rápido, entra con un fundido.
  const listKey = JSON.stringify([view, issueTab, filters, page, drill.map((d) => d.g.key)]);
  const [shown, setShown] = useState<{ key: string; view: View; tab: "lyrics" | "data"; group: boolean } | null>(null);
  const shownKey = useRef<string | null>(null);
  const lastQ = useRef("");
  const [slow, setSlow] = useState(false);
  const stale = shown?.key !== listKey;
  const onError = (e: Error) =>
    setError(
      e.message.includes("403") ? "La biblioteca solo se maneja desde la compu donde corre Taki." : "No se pudo leer la biblioteca.",
    );

  // Géneros: para el filtro, el formulario y los nombres.
  const loadGenres = () =>
    getJson<{ genres: LibraryGenre[] }>("/api/admin/genres")
      .then((r) => setGenres(r.genres))
      .catch(onError);
  useEffect(() => {
    loadGenres();
  }, [tick]);

  // Canciones o grupos de la página actual (con una pausa corta al escribir).
  useEffect(() => {
    if (MANAGE.includes(view)) {
      // Sin lista en estas pantallas, pero el menú igual dice cuántas hay.
      getJson<{ counts: Counts }>(songsUrl(NO_FILTERS, 1))
        .then((r) => setCounts(r.counts))
        .catch(() => {});
      getJson<{ counts: { pending: number } }>("/api/admin/trivia/facts?page=0")
        .then((r) => setFactsPending(r.counts.pending))
        .catch(() => {});
      return;
    }
    const key = listKey;
    const now = { key, view, tab: issueTab, group: isGroupView };
    const arrived = () => {
      shownKey.current = key;
      setShown(now);
      setSlow(false);
    };
    const slowT = shownKey.current !== key ? setTimeout(() => setSlow(true), 250) : undefined;
    // La pausa corta es solo al escribir en el buscador; cambiar de vista va directo.
    const typing = filters.q !== lastQ.current;
    lastQ.current = filters.q;
    const t = setTimeout(
      () => {
        if (isGroupView) {
          const p = new URLSearchParams({ by: groupBy, page: String(page), size: "24" });
          if (filters.q) p.set("q", filters.q);
          if (filters.artist) p.set("artist", filters.artist);
          getJson<{ groups: Group[]; page: PageInfo }>(`/api/admin/groups?${p}`)
            .then((r) => {
              setGroups(r.groups);
              setInfo(r.page);
              setError(null);
              arrived();
            })
            .catch(onError);
        } else {
          const f =
            view === "issues"
              ? {
                  ...filters,
                  issues: issueTab,
                  sort: filters.sort === "recent" ? ("issues" as const) : filters.sort,
                }
              : filters;
          getJson<{ songs: AdminSong[]; page: PageInfo; counts: Counts; trivia?: Record<string, number> }>(songsUrl(f, page))
            .then((r) => {
              setSongs(r.songs);
              setInfo(r.page);
              setCounts(r.counts);
              if (r.trivia) setTriviaCounts(r.trivia);
              // Lo elegido se actualiza con lo que llegó (los chips cambian).
              setPicked((m) => {
                if (!m.size || !r.songs.some((x) => m.has(x.id))) return m;
                const next = new Map(m);
                for (const x of r.songs) if (next.has(x.id)) next.set(x.id, x);
                return next;
              });
              setError(null);
              arrived();
            })
            .catch(onError);
        }
      },
      typing ? 150 : 0,
    );
    return () => {
      clearTimeout(t);
      clearTimeout(slowT);
    };
  }, [view, filters, page, groupBy, tick, issueTab]);

  // La IA separa voces en segundo plano: refrescar de vez en cuando.
  useEffect(() => {
    const id = setInterval(reload, 20_000);
    return () => clearInterval(id);
  }, []);

  const openFact = (id: number) => {
    setFactFocus(id);
    setView("facts");
  };
  // Lo que falta en lo elegido: cuántas consultas y cuánto costaría.
  const need = { facts: 0, emoji: 0, retold: 0 };
  for (const x of picked.values()) {
    const t = x.trivia ?? NO_TRIVIA;
    need.facts += +(t.facts === 0);
    need.emoji += +!t.emoji;
    need.retold += +(!t.retold && x.lyricLines > 4);
  }
  const asks = need.facts + need.emoji + need.retold;
  const select = (ids: string[], on: boolean) =>
    setPicked((m) => {
      const next = new Map(m);
      for (const id of ids) {
        const x = songs?.find((y) => y.id === id);
        if (on && x) next.set(id, x);
        else next.delete(id);
      }
      return next;
    });
  const runBulk = async (what: "ai" | "tpl") => {
    setBulkBusy(true);
    try {
      if (what === "ai") {
        const r = await send<{ added: number }>("/api/admin/ai/queue", "POST", { songs: [...picked.keys()] });
        setBulkMsg({
          text: r.added
            ? `${picked.size} ${picked.size === 1 ? "canción va" : "canciones van"} primero en la cola de la IA (${r.added} ${r.added === 1 ? "consulta" : "consultas"}).`
            : "Lo que les falta ya estaba en la cola.",
          queue: true,
        });
      } else {
        const r = await send<{ added?: number; renewed?: number }>("/api/admin/trivia/generate", "POST");
        const n = (r.added ?? 0) + (r.renewed ?? 0);
        setBulkMsg({ text: n ? `Listo: se armaron ${n} preguntas de plantilla.` : "Ya tenían todas las preguntas de plantilla." });
      }
      setPicked(new Map());
      reload();
    } catch (e) {
      setBulkMsg({ text: (e as Error).message, err: true });
    } finally {
      setBulkBusy(false);
    }
  };
  const go = (v: View) => {
    setNavOpen(false);
    setFly(null);
    setView(v);
    setBulkMsg(null);
    setFactFocus(null);
    setFilters((f) => ({ ...NO_FILTERS, q: f.q }));
    setDrill([]);
    setPage(1);
  };
  const setFilter = <K extends keyof Filters>(k: K, v: Filters[K]) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  const openGroup = (g: Group) => {
    if (!groupBy) return;
    let set: Partial<Filters> = {};
    if (g.key === ALL_KEY) set = {};
    else if (groupBy === "artist") set = { artist: g.key };
    else if (groupBy === "album") set = filters.artist ? { album: g.key } : { album: g.key, artist: g.sub };
    else set = { [GROUP_FILTER[groupBy as View]!]: g.key };
    setFilters((f) => ({ ...f, ...set }));
    setDrill((d) => [...d, { by: g.key === ALL_KEY ? "all" : groupBy, g, set }]);
    setPage(1);
  };
  /** Volver a un paso anterior (0: la lista de grupos de la vista). */
  const backTo = (n: number) => {
    const gone = drill.slice(n);
    setFilters((f) => {
      const next = { ...f };
      for (const st of gone) for (const k of Object.keys(st.set) as (keyof Filters)[]) (next as Record<string, unknown>)[k] = NO_FILTERS[k];
      return next;
    });
    setDrill(drill.slice(0, n));
    setPage(1);
  };
  /** Los filtros que puso el camino (no se quitan con «Quitar filtros»). */
  const drillKeys = new Set(drill.flatMap((d) => Object.keys(d.set)));
  const replace = (s: AdminSong) => {
    setSongs((all) => all?.map((x) => (x.id === s.id ? s : x)) ?? null);
    setOpen(s);
  };

  // «Volver a analizar todas»: de a una, para no saturar los catálogos.
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const analyzeAll = async () => {
    const all = await getJson<{ songs: AdminSong[] }>(songsUrl({ ...NO_FILTERS, issues: "any" }, 1, 100));
    const todo = all.songs.filter((s) => s.issues.some((i) => i !== "noAiSeparation"));
    setBulk({ done: 0, total: todo.length });
    for (const [i, s] of todo.entries()) {
      try {
        await getJson(`/api/admin/songs/${s.id}/reanalyze`, { method: "POST" });
      } catch {
        // Ya quedó en el log; sigue con la próxima.
      }
      setBulk({ done: i + 1, total: todo.length });
    }
    log("info", "Biblioteca: todas analizadas de nuevo", { songs: todo.length });
    reload();
    setTimeout(() => setBulk(null), 2500);
  };

  const title = groupLabel ?? VIEWS.find((v) => v.id === view)?.label;
  const genreName = (id: string | null) => genres.find((g) => g.id === id)?.name;

  /** El número al lado de cada vista del menú. */
  const badge = (id: View) =>
    (id === "issues" && counts.serious > 0 && <span className="count">{counts.serious}</span>) ||
    (id === "songs" && <span className="count soft">{counts.all}</span>) ||
    (id === "genres" && <span className="count soft">{genres.length}</span>) ||
    (id === "facts" && factsPending > 0 && <span className="count">{factsPending}</span>) ||
    null;

  return (
    <div className={`admin${mini ? " nav-mini" : ""}${navOpen ? " nav-open" : ""}`}>
      <header className="admin-mbar">
        <button
          type="button"
          className="mbar-btn"
          onClick={() => setNavOpen(true)}
          aria-label="Abrir el menú"
          aria-expanded={navOpen}
          data-testid="admin-menu"
        >
          <Icon d={MENU_ICON} size={22} />
        </button>
        <a href="/" aria-label="Inicio" className="mbar-logo">
          <Logo size={26} />
        </a>
        <div className="mbar-end">
          <FeedbackButton where={`admin-${view}`} className="mbar-btn" label="" testId="feedback-open-mbar" />
          <button type="button" className="mbar-btn" onClick={() => setPalette(true)} aria-label="Buscar">
            <Icon d={SEARCH} size={20} />
          </button>
        </div>
      </header>
      {navOpen && <div className="admin-nav-bg" onClick={() => setNavOpen(false)} aria-hidden="true" />}
      <ActivityBubble place="admin" />
      {/* Fuera de la lista: recargarla (p. ej. al sincronizar) no cierra el editor. */}
      <LyricsEditorHost />
      {palette && <Palette views={VIEWS} genres={genres} onPick={pickHit} onClose={() => setPalette(false)} />}
      <aside className="admin-nav">
        <div className="nav-top">
          <a href="/" aria-label="Inicio" className="nav-logo">
            <Logo size={30} />
          </a>
          <button
            type="button"
            className="nav-collapse"
            onClick={toggleMini}
            aria-label={mini ? "Mostrar el menú completo" : "Dejar solo los íconos"}
            aria-expanded={!mini}
            data-tip={mini ? "Mostrar el menú" : "Solo íconos"}
          >
            <Icon d={COLLAPSE_ICON} size={18} />
          </button>
        </div>
        <button
          type="button"
          className="nav-search"
          onClick={() => setPalette(true)}
          aria-label="Buscar (⌘K)"
          data-tip={mini ? "Buscar (⌘K)" : undefined}
          data-testid="admin-search"
        >
          <Icon d={SEARCH} size={18} />
          <span className="nav-label grow">Buscar</span>
          <kbd className="nav-label">⌘K</kbd>
        </button>
        <nav className="nav-groups" aria-label="Secciones">
          {NAV_GROUPS.map((g) => {
            const items = g.views.map((id) => VIEWS.find((v) => v.id === id)!);
            // `inFly`: dentro del desplegable del menú angosto, con su nombre a la vista (sin tooltip).
            const item = (v: (typeof VIEWS)[number], sub: boolean, inFly = false) => {
              const label = sub ? (NAV_LABEL[v.id] ?? v.label) : v.label;
              return (
                <button
                  key={v.id}
                  type="button"
                  className={`${view === v.id ? "on" : ""}${sub ? " nav-sub" : ""}`}
                  onClick={() => go(v.id)}
                  aria-label={label}
                  aria-current={view === v.id ? "page" : undefined}
                  role={inFly ? "menuitem" : undefined}
                  data-tip={mini && !inFly ? label : undefined}
                >
                  <Icon d={v.icon} size={sub ? 17 : 19} />
                  <span className="nav-label">{label}</span>
                  {badge(v.id)}
                </button>
              );
            };
            if (items.length === 1)
              return (
                <div key={g.id} className="nav-group single">
                  {item(items[0], false)}
                </div>
              );
            const alerts = g.views.reduce((n, id) => n + (id === "issues" ? counts.serious : id === "facts" ? factsPending : 0), 0);
            // Angosto: un ícono por grupo, que abre sus vistas en un desplegable al lado
            // (antes salían todos los íconos de todos los grupos, sin forma de saber cuál era cuál).
            if (mini)
              return (
                <div key={g.id} className={`nav-group mini-group${fly === g.id ? " flying" : ""}`}>
                  <button
                    type="button"
                    className={`nav-ghead${g.views.includes(view) ? " on" : ""}`}
                    aria-label={g.label}
                    aria-haspopup="menu"
                    aria-expanded={fly === g.id}
                    onClick={() => setFly((f) => (f === g.id ? null : g.id))}
                    data-tip={fly === g.id ? undefined : g.label}
                    data-testid={`nav-group-${g.id}`}
                  >
                    <Icon d={g.icon} size={19} />
                    {alerts > 0 && <span className="count">{alerts}</span>}
                  </button>
                  {fly === g.id && (
                    <div className="nav-fly" role="menu" aria-label={g.label} data-testid={`nav-fly-${g.id}`}>
                      <span className="nav-fly-head">{g.label}</span>
                      {items.map((v) => item(v, true, true))}
                    </div>
                  )}
                </div>
              );
            // Abierto si se abrió a mano o si ahí está lo que estás viendo.
            const open = openGroups.has(g.id) || g.views.includes(view);
            return (
              <div key={g.id} className={`nav-group${open ? " open" : ""}`}>
                <button
                  type="button"
                  className="nav-ghead"
                  aria-expanded={open}
                  aria-controls={`nav-${g.id}`}
                  onClick={() => toggleGroup(g.id)}
                  data-testid={`nav-group-${g.id}`}
                >
                  <Icon d={g.icon} size={19} />
                  <span className="nav-label">{g.label}</span>
                  {!open && alerts > 0 && <span className="count">{alerts}</span>}
                  <span className="nav-chev" aria-hidden="true">
                    <Icon d={CHEVRON} size={14} width={2.4} />
                  </span>
                </button>
                <div id={`nav-${g.id}`} className="nav-items" role="group" aria-label={g.label} hidden={!open}>
                  {items.map((v) => item(v, true))}
                </div>
              </div>
            );
          })}
        </nav>
        <a className="btn btn-ghost btn-sm nav-tv" href="/tv" aria-label="Volver a la TV" data-tip={mini ? "Volver a la TV" : undefined}>
          <Icon d={TV_ICON} size={18} />
          <span className="nav-label">Volver a la TV</span>
        </a>
      </aside>

      <main className="admin-main">
        <header className="admin-top">
          <FeedbackButton where={`admin-${view}`} className="btn btn-sm btn-ghost admin-feedback" label="Feedback" />
          <h1>
            {drill.length > 0 && (
              <nav className="crumbs" aria-label="Dónde estás">
                <button type="button" className="back" onClick={() => backTo(0)}>
                  ← {VIEWS.find((v) => v.id === view)?.label}
                </button>
                {drill.slice(0, -1).map((d, i) => (
                  <button key={d.g.key} type="button" className="back" onClick={() => backTo(i + 1)}>
                    › {d.g.label}
                  </button>
                ))}
              </nav>
            )}
            {title}
          </h1>
          {view === "artist" && drill.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => setTriviaArtist(drill[0].g.label)} data-testid="artist-trivia-open">
              Trivia de {drill[0].g.label}
            </button>
          )}
          {!MANAGE.includes(view) && (
            <input
              className="field"
              type="search"
              placeholder="Busca por canción, artista o disco"
              value={filters.q}
              onChange={(e) => setFilter("q", e.target.value)}
              aria-label="Buscar en la biblioteca"
            />
          )}
        </header>

        {!MANAGE.includes(view) && !isGroupView && !album && (
          <div className="filters" role="group" aria-label="Filtros">
            <label>
              Ordenar
              <select className="field" value={filters.sort} onChange={(e) => setFilter("sort", e.target.value as Filters["sort"])}>
                {SORTS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {view !== "genre" && (
              <label>
                Género
                <select className="field" value={filters.genre} onChange={(e) => setFilter("genre", e.target.value)}>
                  <option value="">Todos</option>
                  <option value="none">Sin género</option>
                  {genres
                    .filter((g) => g.songs > 0 || g.id === filters.genre)
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.songs})
                      </option>
                    ))}
                </select>
              </label>
            )}
            {view !== "decade" && (
              <label>
                Década
                <select className="field" value={filters.decade} onChange={(e) => setFilter("decade", e.target.value)}>
                  <option value="">Todas</option>
                  {decades().map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                  <option value="0">Sin año</option>
                </select>
              </label>
            )}
            <label>
              Año
              <input
                className="field"
                inputMode="numeric"
                placeholder="Ej. 1994"
                value={filters.year}
                onChange={(e) => setFilter("year", e.target.value.replace(/\D/g, "").slice(0, 4))}
                style={{ width: 110 }}
              />
            </label>
            {view !== "issues" && (
              <label>
                Estado
                <select className="field" value={filters.issues} onChange={(e) => setFilter("issues", e.target.value as Filters["issues"])}>
                  <option value="">Todas</option>
                  <option value="serious">Con problemas graves</option>
                  <option value="any">Con algo por completar</option>
                </select>
              </label>
            )}
            <div className="trivia-filter">
              <span>Trivia</span>
              <div className="tv-preview-tabs" role="group" aria-label="Trivia" data-testid="trivia-filter">
                {TRIVIA_TABS.map((t) => (
                  <button key={t.id} type="button" aria-pressed={filters.trivia === t.id} onClick={() => setFilter("trivia", t.id)}>
                    {t.label} <span style={{ opacity: 0.7 }}>{(triviaCounts[t.id || "all"] ?? 0).toLocaleString("es-EC")}</span>
                  </button>
                ))}
              </div>
            </div>
            {(Object.keys(NO_FILTERS) as (keyof Filters)[]).some((k) => k !== "q" && filters[k] !== NO_FILTERS[k] && !drillKeys.has(k)) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setFilters((f) => ({
                    ...NO_FILTERS,
                    q: f.q,
                    ...Object.fromEntries([...drillKeys].map((k) => [k, f[k as keyof Filters]])),
                  }));
                  setPage(1);
                }}
              >
                Quitar filtros
              </button>
            )}
          </div>
        )}

        {view === "issues" && (
          <div className="issue-tabs">
            <Segmented
              label="Qué revisar"
              value={issueTab}
              onChange={(id) => {
                setIssueTab(id);
                setPage(1);
              }}
              options={[
                { id: "lyrics", label: "Letras", badge: counts.lyrics },
                { id: "data", label: "Datos", badge: counts.data },
              ]}
            />
            <span className="muted">
              {issueTab === "lyrics"
                ? "Lo que se nota al cantar: letra equivocada, a medias o corrida"
                : "Título, género, año, disco y portada"}
            </span>
          </div>
        )}

        {view === "issues" && issueTab === "lyrics" && <ReviewStatus onProgress={reload} />}

        {view === "issues" && issueTab === "data" && (
          <div className="row bulk">
            <button type="button" className="btn btn-primary btn-sm" onClick={analyzeAll} disabled={!!bulk} data-testid="reanalyze-all">
              {bulk ? `Analizando ${bulk.done} de ${bulk.total}…` : "Volver a analizar todas"}
            </button>
            <span className="muted" style={{ fontSize: 14 }}>
              Busca letra, disco, año, género y portada de las que les falta algo.
            </span>
          </div>
        )}

        {error && <div className="card err-card">{error}</div>}

        {MANAGE.includes(view) && (
          <div key={view} className="view-in">
            {view === "genres" && <GenresManager genres={genres} onChange={reload} />}
            {view === "import" && <ImportPanel onChange={reload} />}
            {view === "share" && <SharePanel genres={genres} onChange={reload} />}
            {view === "people" && <PeoplePanel />}
            {view === "ai" && <AiPanel onOpenFact={openFact} />}
            {view === "trivia" && <TriviaBank onOpenFact={openFact} />}
            {view === "facts" && <FactsReview focus={factFocus} onFocusDone={() => setFactFocus(null)} onCount={setFactsPending} />}
          </div>
        )}

        {!MANAGE.includes(view) &&
          (stale && slow ? (
            <ListSkeleton kind={view === "issues" && issueTab === "lyrics" ? "rows" : isGroupView ? "tiles" : "rows"} />
          ) : (
            shown && (
              <div key={shown.view + shown.tab} className={`view-in${stale ? " stale" : ""}`}>
                {(() => {
                  const { view: sv, tab: st, group: sg } = shown;
                  return (
                    <>
                      {sv === "issues" && st === "lyrics" && songs && (
                        <ul className="review-list" data-testid="review-list">
                          {songs.length > 0 && (
                            <li className="review-head" aria-hidden="true">
                              <span>#</span>
                              <span />
                              <span>Canción</span>
                              <span>Qué tiene</span>
                              <span className="right">Arreglar</span>
                            </li>
                          )}
                          {withHeld(songs, held).map(({ song: s, resolved }, i) => (
                            <ReviewRow
                              key={s.id}
                              s={s}
                              n={i + 1}
                              resolved={resolved}
                              onOpen={() => setOpen(s)}
                              onChange={reload}
                              onHold={(on) => hold(s, songs.indexOf(s), on)}
                            />
                          ))}
                          {songs.length === 0 && held.size === 0 && <li className="muted">Ninguna letra con problemas por ahora.</li>}
                        </ul>
                      )}

                      {!sg && !(sv === "issues" && st === "lyrics") && songs && picked.size > 0 && (
                        <div className="bulk-bar" role="region" aria-label="Canciones elegidas" data-testid="bulk-bar">
                          <b style={{ fontSize: 15 }}>
                            {picked.size} {picked.size === 1 ? "elegida" : "elegidas"}
                          </b>
                          <span className="note">
                            {asks
                              ? `Con IA: lo que les falta (datos curiosos, emojis, letra contada) · ${asks} ${asks === 1 ? "consulta" : "consultas"} · ~${usd(sumCost(jobCost, need))} · van primero en la cola.`
                              : "Ya tienen todo lo de la IA."}{" "}
                            Las plantillas son gratis y no usan IA.
                          </span>
                          <button type="button" className="btn btn-sm" onClick={() => setPicked(new Map())}>
                            Quitar selección
                          </button>
                          <button type="button" className="btn btn-sm" disabled={bulkBusy} onClick={() => runBulk("tpl")}>
                            Armar preguntas de plantilla
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={bulkBusy || !asks}
                            onClick={() => runBulk("ai")}
                            data-testid="bulk-ai"
                          >
                            Generar con IA ({picked.size})
                          </button>
                        </div>
                      )}
                      {!sg && bulkMsg && (
                        <div className={bulkMsg.err ? "card err-card" : "card"} role="status" style={{ padding: "10px 14px" }}>
                          {bulkMsg.text}{" "}
                          {bulkMsg.queue && (
                            <button type="button" className="link-btn" onClick={() => go("ai")}>
                              Ver la cola
                            </button>
                          )}
                        </div>
                      )}

                      {!sg && !(sv === "issues" && st === "lyrics") && songs && (
                        <div className={album ? "album-split" : undefined}>
                          {album && <AlbumSide g={album} songs={info?.total ?? songs.length} />}
                          <SongTable
                            songs={songs}
                            first={info ? (info.page - 1) * info.size + 1 : 1}
                            genreName={genreName}
                            showAlbum={!album}
                            onOpen={setOpen}
                            onChanged={reload}
                            trivia={{ selected: new Set(picked.keys()), onSelect: select, onOpen: (x) => setTriviaSong(x.id) }}
                            empty={
                              counts.all === 0
                                ? "Todavía no hay canciones. Agrega una desde el celular y aparece aquí."
                                : sv === "issues"
                                  ? "Todo en orden: ninguna canción tiene problemas."
                                  : "Nada con esos filtros."
                            }
                          />
                        </div>
                      )}

                      {sg && (
                        <div className="group-grid">
                          {groupBy === "album" && view === "artist" && groups && groups.length > 0 && (
                            <button
                              type="button"
                              className="group-tile all-songs"
                              onClick={() =>
                                openGroup({ key: ALL_KEY, label: "Todas sus canciones", sub: "", songs: 0, cover: null, theme: null })
                              }
                            >
                              <span className="cover all-cover" aria-hidden="true">
                                ♪
                              </span>
                              <b className="ellipsis">Todas sus canciones</b>
                              <span className="muted ellipsis">
                                {(() => {
                                  const n = groups.reduce((a, g) => a + g.songs, 0);
                                  return `${n} ${n === 1 ? "canción" : "canciones"}`;
                                })()}
                              </span>
                            </button>
                          )}
                          {groups?.map((g) => (
                            <button
                              key={g.key || g.label}
                              type="button"
                              className="group-tile"
                              onClick={() => openGroup(g)}
                              style={sv === "genre" ? themeVars(g.theme === "neon" ? null : g.theme) : undefined}
                            >
                              <Cover
                                src={g.cover}
                                label={g.label}
                                theme={g.theme === "neon" ? null : g.theme}
                                round={groupBy === "artist"}
                                genre={sv === "genre"}
                              />
                              <b className="ellipsis">{g.label}</b>
                              <span className="muted ellipsis">
                                {g.sub ? `${g.sub} · ` : ""}
                                {g.songs} {g.songs === 1 ? "canción" : "canciones"}
                              </span>
                            </button>
                          ))}
                          {groups && groups.length === 0 && <div className="muted">Nada con esa búsqueda.</div>}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )
          ))}

        {!MANAGE.includes(view) && info && info.pages > 1 && <Pager info={info} onPage={setPage} />}
      </main>

      {triviaArtist && (
        <ArtistTriviaModal name={triviaArtist} onClose={() => setTriviaArtist(null)} onSong={setTriviaSong} onChanged={reload} />
      )}
      {triviaSong && (
        <SongTriviaModal
          id={triviaSong}
          onClose={() => setTriviaSong(null)}
          onArtist={triviaArtist ? undefined : (a) => setTriviaArtist(a)}
          onChanged={reload}
        />
      )}
      {open && (
        <SongPanel
          key={open.id}
          s={open}
          leaving={panelOut}
          genres={genres}
          onClose={closePanel}
          onChange={replace}
          onDeleted={() => {
            setOpen(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

/** «‹ Anterior · Página 2 de 5 · Siguiente ›». */
function Pager({ info, onPage }: { info: PageInfo; onPage: (p: number) => void }) {
  const from = (info.page - 1) * info.size + 1;
  const to = Math.min(info.total, info.page * info.size);
  return (
    <nav className="pager" aria-label="Páginas" data-testid="pager">
      <button type="button" className="btn btn-sm" disabled={info.page <= 1} onClick={() => onPage(info.page - 1)}>
        ‹ Anterior
      </button>
      <span className="muted">
        {from}–{to} de {info.total} · página {info.page} de {info.pages}
      </span>
      <button type="button" className="btn btn-sm" disabled={info.page >= info.pages} onClick={() => onPage(info.page + 1)}>
        Siguiente ›
      </button>
    </nav>
  );
}

function SongPanel({
  s,
  leaving,
  genres,
  onClose,
  onChange,
  onDeleted,
}: {
  s: AdminSong;
  leaving?: boolean;
  genres: LibraryGenre[];
  onClose: () => void;
  onChange: (s: AdminSong) => void;
  onDeleted: () => void;
}) {
  const [form, setForm] = useState({
    title: s.title,
    artist: s.artist,
    album: s.album ?? "",
    year: s.year ? String(s.year) : "",
    style: s.style ?? "",
  });
  const [busy, setBusy] = useState<null | "save" | "analyze" | "delete">(null);
  const [notes, setNotes] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  // Cambia cada vez que se toca la letra: las voces se vuelven a cargar (cuántas líneas hay).
  const [lyricsRev, setLyricsRev] = useState(0);
  const dirty =
    form.title !== s.title ||
    form.artist !== s.artist ||
    form.album !== (s.album ?? "") ||
    form.year !== (s.year ? String(s.year) : "") ||
    form.style !== (s.style ?? "");

  useEffect(() => {
    getJson<{ audioUrl: string }>(`/api/songs/${s.id}`)
      .then((d) => setAudioUrl(d.audioUrl))
      .catch(() => setAudioUrl(null));
  }, [s.id]);

  const call = async <T,>(url: string, method: string, body?: unknown) => {
    const r = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
    return data as T;
  };

  const save = async () => {
    const year = form.year.trim() ? Number(form.year) : null;
    if (year != null && (!Number.isInteger(year) || year < 1900 || year > 2100))
      return setMsg({ text: "El año tiene que ser como 1994", err: true });
    setBusy("save");
    try {
      const updated = await call<AdminSong>(`/api/admin/songs/${s.id}`, "PATCH", {
        title: form.title,
        artist: form.artist,
        album: form.album || null,
        year,
        style: form.style || null,
        genre: form.style ? null : s.genre,
      });
      onChange(updated);
      setMsg({ text: "Guardado ✓" });
      log("info", "Biblioteca: canción corregida", { id: s.id });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };

  const analyze = async () => {
    setBusy("analyze");
    setNotes(null);
    setMsg(null);
    try {
      const r = await call<{ song: AdminSong | null; notes: string[] }>(`/api/admin/songs/${s.id}/reanalyze`, "POST");
      if (r.song) {
        onChange(r.song);
        setForm({
          title: r.song.title,
          artist: r.song.artist,
          album: r.song.album ?? "",
          year: r.song.year ? String(r.song.year) : "",
          style: r.song.style ?? "",
        });
      }
      setNotes(r.notes);
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!(await ask(`¿Borrar «${s.title}» de la biblioteca?`, { detail: "Se borran también sus archivos.", ok: "Borrar", danger: true })))
      return;
    setBusy("delete");
    try {
      await call(`/api/admin/songs/${s.id}`, "DELETE");
      log("info", "Biblioteca: canción borrada", { id: s.id });
      onDeleted();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
      setBusy(null);
    }
  };

  return (
    <aside className={`song-panel${leaving ? " leaving" : ""}`} aria-label={`Detalle de ${s.title}`} data-testid="song-panel">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="eyebrow">Canción</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
          ✕
        </button>
      </div>
      <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
        <Cover src={s.cover} label={s.title} theme={s.genre} size={112} />
        <div className="col" style={{ gap: 2, minWidth: 0 }}>
          <b style={{ fontSize: 20 }}>{s.title}</b>
          <span className="muted">{s.artist}</span>
          <span className="faint" style={{ fontSize: 13 }}>
            {fmtTime(s.durationS)} · cantada {s.plays} {s.plays === 1 ? "vez" : "veces"}
            {s.bestScore != null && ` · récord ${s.bestScore.toLocaleString("es")}${s.bestBy ? ` (${s.bestBy})` : ""}`}
          </span>
        </div>
      </div>
      {audioUrl && <audio controls preload="none" src={audioUrl} style={{ width: "100%" }} />}

      {s.issues.length > 0 && (
        <ul className="issues" aria-label="Por revisar">
          {s.issues.map((i) => (
            <li key={i} className={ISSUES[i].serious ? "bad" : ""}>
              <b>{ISSUES[i].label}</b> <span className="muted">{ISSUES[i].hint}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="col" style={{ gap: 6 }}>
        <button type="button" className="btn btn-primary" onClick={analyze} disabled={!!busy} data-testid="reanalyze">
          {busy === "analyze" ? "Analizando… (puede tardar un poco)" : "Volver a analizar"}
        </button>
        <span className="faint" style={{ fontSize: 13 }}>
          Limpia el título y vuelve a buscar la letra, el género, el año, el disco y la portada. No borra lo que ya está bien.
        </span>
        {notes && (
          <ul className="notes" data-testid="reanalyze-notes">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>

      <form
        className="col edit"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          Título
          <input className="field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
        </label>
        <label>
          Artista
          <input className="field" value={form.artist} onChange={(e) => setForm({ ...form, artist: e.target.value })} required />
        </label>
        <div className="row" style={{ gap: 10 }}>
          <label className="grow">
            Disco
            <input className="field" value={form.album} onChange={(e) => setForm({ ...form, album: e.target.value })} placeholder="—" />
          </label>
          <label style={{ width: 110 }}>
            Año
            <input
              className="field"
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
              inputMode="numeric"
              placeholder="—"
            />
          </label>
        </div>
        <label>
          Género
          <select className="field" value={form.style} onChange={(e) => setForm({ ...form, style: e.target.value })}>
            <option value="">Sin género</option>
            {genres.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn" disabled={!dirty || !!busy}>
          {busy === "save" ? "Guardando…" : "Guardar cambios"}
        </button>
      </form>
      {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}

      {s.lyricLines > 0 && <VoicesEditor key={lyricsRev} songId={s.id} onChange={() => onChange({ ...s })} />}

      <section className="col" style={{ gap: 4 }}>
        <span className="eyebrow">Letra</span>
        <span className="muted" style={{ fontSize: 14 }}>
          {s.lyricLines === 0 ? "Sin letra" : `${s.lyricLines} líneas ${s.syncedLyrics ? "con tiempos" : "sin tiempos"}`}
          {s.lyricsOffsetMs ? ` · corrida ${(s.lyricsOffsetMs / 1000).toLocaleString("es")} s` : ""}
        </span>
        {s.lyricsPreview.map((l, i) => (
          <span key={i} className="faint" style={{ fontSize: 14 }}>
            {l}
          </span>
        ))}
        <LyricsTools
          songId={s.id}
          title={s.title}
          hasLyrics={s.lyricLines > 0}
          durationS={s.durationS}
          onChange={() => {
            setLyricsRev((r) => r + 1);
            // La fila nueva (cuántas líneas, problemas): la letra cambió en el servidor.
            getJson<AdminSong>(`/api/admin/songs/${s.id}`)
              .then(onChange)
              .catch(() => onChange({ ...s }));
          }}
        />
      </section>

      <section className="col" style={{ gap: 4 }}>
        <span className="eyebrow">Archivos</span>
        <span className="muted" style={{ fontSize: 14 }}>
          {s.audioMissing ? "Falta el audio: se bajará de nuevo la próxima vez" : "Audio guardado"} ·{" "}
          {s.aiSeparated ? "voz quitada con IA" : s.hasInstrumental ? "voz quitada con el filtro rápido" : "sin pista sin voz"}
        </span>
        <span className="faint" style={{ fontSize: 13 }}>
          YouTube: {s.id}
        </span>
      </section>

      <button type="button" className="btn btn-ghost danger" onClick={remove} disabled={!!busy || s.inQueue} data-testid="delete-song">
        {s.inQueue ? "Está en la cola: quítala primero para borrarla" : busy === "delete" ? "Borrando…" : "Borrar de la biblioteca"}
      </button>
    </aside>
  );
}

/** La lista de «Letras» más las tarjetas que se están yendo, donde estaban. */
function withHeld(songs: AdminSong[], held: Map<string, { song: AdminSong; at: number }>) {
  const out = songs.map((song) => ({ song, resolved: false }));
  const ids = new Set(songs.map((s) => s.id));
  const gone = [...held.values()].filter((h) => !ids.has(h.song.id)).sort((a, b) => a.at - b.at);
  for (const h of gone) out.splice(Math.min(h.at, out.length), 0, { song: h.song, resolved: true });
  return out;
}

/** El disco abierto, a la izquierda de sus canciones. */
function AlbumSide({ g, songs }: { g: Group; songs: number }) {
  return (
    <aside className="album-side" aria-label={`Disco ${g.label}`}>
      <Cover src={g.cover} label={g.label} theme={g.theme === "neon" ? null : g.theme} />
      <span className="eyebrow">Disco</span>
      <b className="album-title">{g.label}</b>
      {g.sub && <span className="muted">{g.sub}</span>}
      <span className="faint">
        {songs} {songs === 1 ? "canción" : "canciones"}
      </span>
    </aside>
  );
}
