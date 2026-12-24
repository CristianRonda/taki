// Agregar canciones: link de YouTube (solo o a dúo), buscar en la biblioteca
// por artista, canción o género, y la hoja de «¡Esta ya la tenemos!».
import type { RoomView, ServerInfo, Song } from "@taki/protocol";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { getJson } from "../lib/api";
import { ListSkeleton, SkeletonItems } from "../ui/Skeleton";
import { useYoutubeSearch, YoutubeResults, type YtResult } from "../ui/YoutubeResults";
import "../ui/songlist.css";
import { togglePreview, usePreview } from "../lib/preview";
import { THEMES, themeOf } from "../lib/genre";
import { fmtPoints } from "../lib/night";
import type { Duplicate } from "../lib/useTaki";
import { fmtTime } from "../ui/common";
import type { Send } from "./PhoneApp";

type Listed = Song & { plays: number; bestScore: number | null; bestBy: string | null };
type GenreCount = { genre: string | null; label: string | null; songs: number };
type Filter = "all" | "artists" | "songs" | "genres";

/** Canciones por página en el buscador: pocas, para no hacer scroll. */
const PAGE_SIZE = 8;

// La última lista que se vio: al volver a abrir la hoja sale al toque, sin esqueleto ni salto.
let lastList: { url: string; songs: Listed[]; more: boolean } | null = null;

export function AddSong({ room, meId, send, info }: { room: RoomView; meId: string; send: Send; info: ServerInfo | null }) {
  const [partner, setPartner] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [artist, setArtist] = useState<string | null>(null);
  const [genre, setGenre] = useState<string | null | undefined>(undefined);
  const [songs, setSongs] = useState<Listed[]>(() => lastList?.songs ?? []);
  const [genres, setGenres] = useState<GenreCount[] | null>(null);
  const others = room.players.filter((p) => p.id !== meId && p.connected);
  // En Batalla a dúo lo normal es retar a alguien: arranca con la primera persona
  // elegida (si tocas «Solo», se respeta).
  const picked = useRef(false);
  const rival = room.settings.mode === "battle" ? others[0]?.id : undefined;
  useEffect(() => {
    if (rival && !picked.current && partner == null) setPartner(rival);
  }, [rival]);
  const choosePartner = (p: string | null) => {
    picked.current = true;
    setPartner(p);
  };

  // De a PAGE_SIZE, con «Anterior / Siguiente» (antes «Ver más» alargaba la lista sin fin).
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(() => lastList?.more ?? false);
  // Mientras llega la lista: la de antes se atenúa; si tarda, un esqueleto.
  const [loading, setLoading] = useState(() => !lastList);
  const [slow, setSlow] = useState(false);
  const [loadN, setLoadN] = useState(0);
  const slowT = useRef<number | undefined>(undefined);
  const busy = () => {
    setLoading(true);
    clearTimeout(slowT.current);
    slowT.current = window.setTimeout(() => setSlow(true), 250);
  };
  /** `changed`: la lista es otra (se anima); si es la misma, no se vuelve a dibujar. */
  const ready = (changed = true) => {
    clearTimeout(slowT.current);
    setLoading(false);
    setSlow(false);
    if (changed) setLoadN((n) => n + 1);
  };
  const listUrl = (p: number) =>
    genre !== undefined
      ? `/api/library/genre?g=${encodeURIComponent(genre ?? "")}&page=${p}&size=${PAGE_SIZE}`
      : `/api/library/search?q=${encodeURIComponent(artist ?? q)}&page=${p}&size=${PAGE_SIZE}`;
  const load = (p: number) => {
    const url = listUrl(p);
    const cached = lastList?.url === url ? lastList : null;
    // Con la misma lista en pantalla no hay atenuado ni esqueleto: se refresca callada.
    if (!cached) busy();
    let changed = true;
    return getJson<{ songs: Listed[]; more: boolean }>(url)
      .then((r) => {
        changed = !cached || JSON.stringify(cached.songs) !== JSON.stringify(r.songs);
        lastList = { url, songs: r.songs, more: r.more };
        setSongs(r.songs);
        setMore(r.more);
        setPage(p);
      })
      .catch(() => {})
      .finally(() => ready(changed));
  };
  const lastQ = useRef(q);
  useEffect(() => {
    // La pausa corta es solo al escribir; tocar un artista o un género va directo.
    const typing = q !== lastQ.current;
    lastQ.current = q;
    if (lastList?.url !== listUrl(1)) busy();
    const t = setTimeout(() => void load(1), typing ? 200 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, artist, genre]);
  useEffect(() => {
    if (filter === "genres")
      getJson<{ genres: GenreCount[] }>("/api/library/genres")
        .then((r) => setGenres(r.genres))
        .catch(() => {});
  }, [filter]);

  const artists = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of songs) m.set(s.artist, (m.get(s.artist) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [songs]);
  const queued = useMemo(() => new Set(room.queue.map((i) => i.song.id)), [room.queue]);
  const total = info?.librarySongs ?? 0;
  const add = (s: Song) => send({ type: "addFromLibrary", songId: s.id, partner: partner ?? undefined });
  // YouTube: solo al buscar por nombre (no al mirar un artista o un género).
  const yt = useYoutubeSearch(
    (filter === "all" || filter === "songs") && !artist && genre === undefined && !/youtu\.?be/i.test(q) ? q : "",
  );
  /** La de YouTube; si ya la tienes, la de la biblioteca (no se vuelve a bajar). */
  const pickYt = (r: YtResult) => {
    if (r.inLibrary) send({ type: "addFromLibrary", songId: r.inLibrary.songId, partner: partner ?? undefined });
    else send({ type: "addSong", url: `https://www.youtube.com/watch?v=${r.id}`, partner: partner ?? undefined });
  };
  // Si pegan un link de YouTube en el buscador, se agrega directo (sin la hoja aparte).
  const link = /^(https?:\/\/)?([a-z0-9-]+\.)?(youtube\.com|youtu\.be)\//i.test(q.trim());
  const showSongs = !link && (filter !== "artists" || artist) && (filter !== "genres" || genre !== undefined);

  return (
    <div className="col finder">
      <div className="row search-row">
        <div className="search-pill grow" role="search">
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          >
            <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />
          </svg>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setArtist(null);
              setGenre(undefined);
            }}
            placeholder="Canción, artista o link"
            name="search"
            aria-label="Buscar canción o artista"
            enterKeyHint="search"
          />
          {q && (
            <button type="button" className="clear" aria-label="Borrar búsqueda" onClick={() => setQ("")}>
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </div>
        <button
          type="button"
          className="link-btn"
          onClick={() => setLinkOpen(true)}
          aria-label="Pegar link de YouTube"
          title="Pegar link de YouTube"
          data-testid="add-link"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          >
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
          </svg>
        </button>
      </div>

      {link && (
        <section className="card col link-hit" aria-label="Agregar este link">
          <b>Agregar este link</b>
          <span className="muted ellipsis" style={{ fontSize: 13 }}>
            {q.trim()}
          </span>
          {others.length > 0 && <SoloDuo room={room} others={others} partner={partner} setPartner={choosePartner} />}
          <button
            className="btn btn-primary"
            onClick={() => {
              send({ type: "addSong", url: q.trim(), partner: partner ?? undefined });
              setQ("");
            }}
          >
            Agregar a la cola
          </button>
        </section>
      )}

      {!link && (
        <div className="row filter-chips" role="tablist" aria-label="Filtrar">
          {(
            [
              ["all", "Todo"],
              ["songs", "Canciones"],
              ["artists", "Artistas"],
              ["genres", "Géneros"],
            ] as [Filter, string][]
          ).map(([id, l]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="fchip"
              aria-selected={filter === id}
              onClick={() => {
                setFilter(id);
                if (id !== "genres") setGenre(undefined);
                if (id !== "artists" && id !== "all") setArtist(null);
              }}
            >
              {l}
            </button>
          ))}
          {total > 0 && <span className="muted count">{total} canciones</span>}
        </div>
      )}

      {!link && (filter === "all" || filter === "artists") && artists.length > 0 && !artist && genre === undefined && (
        <section aria-label="Artistas" className="col" style={{ gap: 8 }}>
          <h2 className="eyebrow muted find-h">Artistas</h2>
          <div className="artist-strip">
            {artists.map(([a, n]) => (
              <button key={a} type="button" className="artist" onClick={() => setArtist(a)}>
                <span className="ini">{a.slice(0, 2).toUpperCase()}</span>
                <span className="col" style={{ gap: 0, minWidth: 0, textAlign: "left" }}>
                  <b className="ellipsis">{a}</b>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {n} {n === 1 ? "canción" : "canciones"}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {filter === "genres" && genre === undefined && !genres && <ListSkeleton kind="tiles" n={6} />}
      {filter === "genres" && genre === undefined && genres && (
        <div className="genre-tiles view-in">
          {genres.map((g) => {
            const th = themeOf(g.genre);
            return (
              <button
                key={g.genre ?? "none"}
                type="button"
                className="genre-tile"
                style={{ "--t1": `var(--genre-${th.token}-1)`, "--t2": `var(--genre-${th.token}-2)` } as CSSProperties}
                onClick={() => setGenre(g.genre)}
              >
                <span className="kicker">
                  {g.songs} {g.songs === 1 ? "canción" : "canciones"}
                </span>
                <b>{g.genre ? th.name : "Sin tema"}</b>
              </button>
            );
          })}
        </div>
      )}

      {(artist || genre !== undefined) && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          style={{ alignSelf: "flex-start" }}
          onClick={() => {
            setArtist(null);
            setGenre(undefined);
          }}
        >
          ← {artist ? `Canciones de ${artist}` : genre ? themeOf(genre).name : "Sin tema"}
        </button>
      )}

      {showSongs && (
        <section className="col" style={{ gap: 8 }} aria-label="Resultados">
          <div className="row" style={{ alignItems: "center" }}>
            <h2 className="eyebrow muted find-h grow">Canciones</h2>
            {others.length > 0 && <SoloDuo room={room} others={others} partner={partner} setPartner={choosePartner} compact />}
          </div>
          <ul key={loading && slow ? "sk" : loadN} className={`song-list glass view-in${loading ? " stale" : ""}`} aria-label="Canciones">
            {loading && slow && <SkeletonItems n={Math.min(Math.max(songs.length, 4), PAGE_SIZE)} />}
            {!loading && songs.length === 0 && (
              <li className="muted empty">{q ? "No hay resultados." : "Todavía no hay canciones bajadas."}</li>
            )}
            {!(loading && slow) &&
              songs.map((s) => (
                <li className="row" key={s.id}>
                  <PreviewButton s={s} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="ellipsis t">
                      <Hit text={s.title} q={q} />
                    </div>
                    <div className="muted ellipsis" style={{ fontSize: 13 }}>
                      {s.artist} · {fmtTime(s.durationS)}
                      {queued.has(s.id)
                        ? " · en la cola"
                        : s.bestScore && s.bestBy
                          ? ` · récord ${fmtPoints(s.bestScore)} (${s.bestBy})`
                          : s.plays
                            ? ` · cantada ${s.plays} ${s.plays === 1 ? "vez" : "veces"}`
                            : ""}
                      {s.syncedLyrics ? "" : " · sin letra sincronizada"}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`add-round ${queued.has(s.id) ? "done" : ""}`}
                    aria-label={`Agregar ${s.title} a la cola`}
                    onClick={() => add(s)}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      {/* Ya en la cola: un ✓ (se puede volver a tocar para cantarla a dúo). */}
                      <path d={queued.has(s.id) ? "M5 12.5l4.5 4.5L19 7.5" : "M12 5v14M5 12h14"} />
                    </svg>
                  </button>
                </li>
              ))}
          </ul>
          {(page > 1 || more) && (
            <nav className="pager" aria-label="Páginas">
              <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => void load(page - 1)}>
                ‹ Anterior
              </button>
              <span className="muted">Página {page}</span>
              <button type="button" className="btn btn-sm" disabled={!more} onClick={() => void load(page + 1)}>
                Siguiente ›
              </button>
            </nav>
          )}
        </section>
      )}
      <YoutubeResults
        search={yt}
        action={(r) => (
          <button
            type="button"
            className="add-round"
            aria-label={r.inLibrary ? `Agregar ${r.title} a la cola (ya la tienes, no se vuelve a bajar)` : `Agregar ${r.title} a la cola`}
            onClick={() => pickYt(r)}
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}
      />
      <p className="muted" style={{ fontSize: 13, margin: 0, textAlign: "center" }}>
        {yt.active
          ? "¿Tampoco está en YouTube así? Pega el link del video en el buscador."
          : "¿No está la que buscas? Escribe el nombre y te muestro lo que hay en YouTube, o pega el link del video."}
      </p>

      {linkOpen && (
        <LinkSheet
          room={room}
          others={others}
          partner={partner}
          setPartner={choosePartner}
          send={send}
          onClose={() => setLinkOpen(false)}
        />
      )}
    </div>
  );
}

/** El título con lo buscado resaltado (sin importar tildes ni mayúsculas). */
function Hit({ text, q }: { text: string; q: string }) {
  const norm = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const needle = norm(q.trim());
  const at = needle ? norm(text).indexOf(needle) : -1;
  if (at < 0) return <b>{text}</b>;
  return (
    <b>
      {text.slice(0, at)}
      <span className="hit">{text.slice(at, at + needle.length)}</span>
      {text.slice(at + needle.length)}
    </b>
  );
}

/** Solo o a dúo (o batalla) con quién. */
function SoloDuo({
  room,
  others,
  partner,
  setPartner,
  compact,
}: {
  room: RoomView;
  others: RoomView["players"];
  partner: string | null;
  setPartner: (p: string | null) => void;
  compact?: boolean;
}) {
  const partnerName = others.find((p) => p.id === partner)?.name;
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className={`seg ${compact ? "seg-sm" : ""}`} role="group" aria-label="Cómo quieres cantarla">
        <button type="button" aria-selected={!partner} onClick={() => setPartner(null)}>
          Solo
        </button>
        <button type="button" aria-selected={!!partner} onClick={() => setPartner(partner ?? others[0].id)}>
          {room.settings.mode === "battle" ? "Batalla" : "Dúo"}
          {partnerName && !compact ? ` con ${partnerName}` : ""}
        </button>
      </div>
      {partner && others.length > 1 && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {others.map((p) => (
            <button
              type="button"
              key={p.id}
              className="pill"
              aria-pressed={partner === p.id}
              style={{ "--accent": p.color } as CSSProperties}
              onClick={() => setPartner(p.id)}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** La hoja del botón de link junto al buscador: pegar el link de YouTube (el formulario de siempre). */
function LinkSheet({
  room,
  others,
  partner,
  setPartner,
  send,
  onClose,
}: {
  room: RoomView;
  others: RoomView["players"];
  partner: string | null;
  setPartner: (p: string | null) => void;
  send: Send;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="sheet-bg" onClick={onClose}>
      <form
        className="sheet"
        role="dialog"
        aria-label="Pega el link de YouTube"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!url.trim()) return;
          send({ type: "addSong", url: url.trim(), partner: partner ?? undefined });
          onClose();
        }}
      >
        <div className="row" style={{ alignItems: "center" }}>
          <label htmlFor="yt" className="grow">
            <b style={{ fontSize: 20 }}>Pega el link de YouTube</b>
          </label>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <input
          id="yt"
          className="field"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://youtu.be/…"
          inputMode="url"
          name="url"
          autoComplete="off"
          autoFocus
        />
        {others.length > 0 && <SoloDuo room={room} others={others} partner={partner} setPartner={setPartner} />}
        <button className="btn btn-primary" disabled={!url.trim()}>
          Agregar a la cola
        </button>
        <span className="muted" style={{ fontSize: 13 }}>
          En YouTube toca «Compartir» → «Copiar enlace» y pégalo aquí.
        </span>
      </form>
    </div>,
    document.body,
  );
}

/** «¡Esta ya la tenemos!»: misma canción en la cola o ya lista en la biblioteca. */
export function DuplicateSheet({
  dup,
  room,
  send,
  onClose,
  onDone,
}: {
  dup: Duplicate;
  room: RoomView;
  send: Send;
  onClose: () => void;
  onDone: () => void;
}) {
  const item = dup.itemId ? room.queue.find((q) => q.id === dup.itemId) : null;
  const who = dup.singers.join(" y ");
  const lib = dup.library;
  const done = () => {
    onClose();
    onDone();
  };
  const later = () => {
    if (lib) send({ type: "addFromLibrary", songId: lib.songId, force: true });
    else if (dup.url) send({ type: "addSong", url: dup.url, force: true });
    else if (item) send({ type: "addFromLibrary", songId: item.song.id, force: true });
    done();
  };
  return (
    <div className="sheet-bg" onClick={onClose}>
      <section className="sheet" role="dialog" aria-label="Esta canción ya está" onClick={(e) => e.stopPropagation()}>
        <span className="eyebrow" style={{ color: "var(--gold)" }}>
          Antes de descargar
        </span>
        <h2 style={{ margin: 0 }}>¡Esta ya la tenemos!</h2>
        {lib && (
          <>
            <p className="soft" style={{ margin: 0 }}>
              Tu link es otro video, pero parece la misma canción que ya está lista.
            </p>
            <div className="dup-pair">
              <div className="col" style={{ gap: 2 }}>
                <span className="eyebrow muted">Tu link</span>
                <b className="ellipsis">{dup.title}</b>
                <span className="muted ellipsis" style={{ fontSize: 13 }}>
                  {dup.artist}
                </span>
              </div>
              <div className="col ready" style={{ gap: 2 }}>
                <span className="eyebrow" style={{ color: "var(--lime)" }}>
                  Ya lista
                </span>
                <b className="ellipsis">{lib.title}</b>
                <span className="muted" style={{ fontSize: 13 }}>
                  {lib.artist}
                  {lib.plays ? ` · cantada ${lib.plays} ${lib.plays === 1 ? "vez" : "veces"}` : ""}
                  {lib.record ? ` · récord ${fmtPoints(lib.record[0])} (${lib.record[1]})` : ""}
                </span>
              </div>
            </div>
          </>
        )}
        {dup.itemId && (
          <p className="soft" style={{ margin: 0 }}>
            <b style={{ color: "var(--ink)" }}>
              {who} ya la {dup.singers.length > 1 ? "tienen" : "tiene"} en la cola
            </b>
            {dup.position ? ` (puesto ${dup.position})` : ""}. ¿Te unes y la cantan a dúo?
          </p>
        )}
        {dup.itemId && (dup.singers.length < 2 || item?.battle) && (
          <button
            className="btn btn-primary"
            onClick={() => {
              send({ type: "joinDuo", itemId: dup.itemId! });
              done();
            }}
          >
            Unirme a {who} como dúo
          </button>
        )}
        <button className={`btn ${dup.itemId ? "" : "btn-primary"}`} onClick={later}>
          {lib && !dup.itemId ? "Usar la que ya está lista" : "Cantarla yo después"}
        </button>
        {dup.url && (lib || !dup.itemId) && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              send({ type: "addSong", url: dup.url!, force: true });
              done();
            }}
          >
            No es la misma, prepararla de nuevo
          </button>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
      </section>
    </div>
  );
}

/** La portada de la canción (o el degradado de su ritmo si no tiene): tocarla
 *  suena 15 s, y se vuelve a tocar para parar. */
function PreviewButton({ s }: { s: Song }) {
  const p = usePreview(s.id);
  const on = p.id === s.id;
  const t = themeOf(s.genre).token;
  const art = {
    "--g": `var(--genre-${t}-1)`,
    background: `linear-gradient(135deg, var(--genre-${t}-1), var(--genre-${t}-2) 55%, var(--genre-${t}-bg))`,
  } as CSSProperties;
  return (
    <button
      type="button"
      className={`preview-art ${on ? "on" : ""}`}
      style={art}
      onClick={() => togglePreview(s.id, s.durationS)}
      aria-label={on ? `Parar la muestra de ${s.title}` : `Escuchar 15 segundos de ${s.title}`}
      aria-pressed={on}
    >
      {s.cover && <img src={s.cover} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />}
      <span className="play" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          {on ? <rect x="6" y="6" width="12" height="12" rx="2" /> : <path d="M8 5v14l11-7z" />}
        </svg>
      </span>
      {on && <span className="prog" aria-hidden="true" style={{ width: `${p.progress * 100}%` }} />}
    </button>
  );
}

export const GENRE_OPTIONS = THEMES.filter((t) => t.id !== "neon");

/** Para corregir el género (el tema de colores) de una canción de la cola. */
export function GenrePicker({ song, send, onDone }: { song: Song; send: Send; onDone: () => void }) {
  const pick = (genre: string | null) => {
    send({ type: "setGenre", songId: song.id, genre });
    onDone();
  };
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }} role="group" aria-label={`Género de ${song.title}`}>
      {GENRE_OPTIONS.map((g) => (
        <button key={g.id} type="button" className="pill" aria-pressed={song.genre === g.id} onClick={() => pick(g.id)}>
          {g.name}
        </button>
      ))}
      <button type="button" className="pill" aria-pressed={!song.genre} onClick={() => pick(null)}>
        Neón Taki
      </button>
    </div>
  );
}
