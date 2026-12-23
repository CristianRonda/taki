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
import { TriviaBank } from "./TriviaBank";
import { Cover } from "./Cover";
import { ActivityBubble } from "../ui/ActivityBubble";
import { ListSkeleton } from "../ui/Skeleton";
import { Segmented } from "../ui/Segmented";
import { ReviewRow, ReviewStatus } from "./LyricsReview";
import { LyricsTools } from "./LyricsTools";
import { LyricsEditorHost } from "./editorHost";
import { SongTable } from "./SongTable";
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

type Counts = { all: number; serious: number; lyrics: number; data: number };

type View = "songs" | "issues" | "artist" | "album" | "decade" | "genre" | "genres" | "import" | "share" | "trivia";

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
    id: "trivia",
    label: "Banco de preguntas",
    icon: "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V15M12 19h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
  },
];
const TV_ICON = "M3 5h18v12H3zM8 21h8M12 17v4";
const COLLAPSE_ICON = "M15 6l-6 6 6 6";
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
const MANAGE: View[] = ["genres", "import", "share", "trivia"];

/** Qué filtro abre cada grupo al tocarlo. */
const GROUP_FILTER: Partial<Record<View, keyof Filters>> = { artist: "artist", album: "album", decade: "decade", genre: "genre" };

/**
 * Un paso al entrar en un grupo: Artistas → un artista (sus discos) → un disco
 * (sus canciones). `set`: los filtros que puso, para sacarlos al volver.
 */
type Step = { by: string; g: Group; set: Partial<Filters> };
/** El grupo especial «Todas sus canciones» dentro de un artista. */
const ALL_KEY = "\u0000all";

export function AdminApp() {
  const [view, setView] = useState<View>("songs");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [songs, setSongs] = useState<AdminSong[] | null>(null);
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [counts, setCounts] = useState<Counts>({ all: 0, serious: 0, lyrics: 0, data: 0 });
  const [issueTab, setIssueTab] = useState<"lyrics" | "data">("lyrics");
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [drill, setDrill] = useState<Step[]>([]);
  const [genres, setGenres] = useState<LibraryGenre[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<AdminSong | null>(null);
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
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".sheet-bg, [role='menu']")) return;
      closePanel();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  const [mini, setMini] = useState(() => localStorage.getItem(NAV_KEY) === "1");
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
          getJson<{ songs: AdminSong[]; page: PageInfo; counts: Counts }>(songsUrl(f, page))
            .then((r) => {
              setSongs(r.songs);
              setInfo(r.page);
              setCounts(r.counts);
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

  const go = (v: View) => {
    setView(v);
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

  return (
    <div className={`admin${mini ? " nav-mini" : ""}`}>
      <ActivityBubble place="admin" />
      {/* Fuera de la lista: recargarla (p. ej. al sincronizar) no cierra el editor. */}
      <LyricsEditorHost />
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
        <span className="eyebrow">Biblioteca</span>
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            className={view === v.id ? "on" : ""}
            onClick={() => go(v.id)}
            aria-label={v.label}
            data-tip={mini ? v.label : undefined}
          >
            <Icon d={v.icon} size={19} />
            <span className="nav-label">{v.label}</span>
            {v.id === "issues" && counts.serious > 0 && <span className="count">{counts.serious}</span>}
            {v.id === "songs" && <span className="count soft">{counts.all}</span>}
            {v.id === "genres" && <span className="count soft">{genres.length}</span>}
          </button>
        ))}
        <a className="btn btn-ghost btn-sm nav-tv" href="/tv" aria-label="Volver a la TV" data-tip={mini ? "Volver a la TV" : undefined}>
          <Icon d={TV_ICON} size={18} />
          <span className="nav-label">Volver a la TV</span>
        </a>
      </aside>

      <main className="admin-main">
        <header className="admin-top">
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
            {view === "trivia" && <TriviaBank />}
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
    if (!confirm(`¿Borrar «${s.title}» de la biblioteca? Se borran también sus archivos.`)) return;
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
