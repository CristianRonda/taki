// Agregar canciones: link de YouTube (solo o a dúo), buscar en la biblioteca
// por artista, canción o género, y la hoja de «¡Esta ya la tenemos!».
import type { RoomView, ServerInfo, Song } from "@taki/protocol";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { getJson } from "../lib/api";
import { togglePreview, usePreview } from "../lib/preview";
import { THEMES, themeOf } from "../lib/genre";
import { fmtPoints } from "../lib/night";
import type { Duplicate } from "../lib/useTaki";
import { fmtTime } from "../ui/common";
import type { Send } from "./PhoneApp";

type Listed = Song & { plays: number; bestScore: number | null; bestBy: string | null };
type GenreCount = { genre: string | null; label: string | null; songs: number };
type Filter = "all" | "artists" | "songs" | "genres";

export function AddSong({ room, meId, send, info }: { room: RoomView; meId: string; send: Send; info: ServerInfo | null }) {
  const [url, setUrl] = useState("");
  const [partner, setPartner] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [artist, setArtist] = useState<string | null>(null);
  const [genre, setGenre] = useState<string | null | undefined>(undefined);
  const [songs, setSongs] = useState<Listed[]>([]);
  const [genres, setGenres] = useState<GenreCount[]>([]);
  const others = room.players.filter((p) => p.id !== meId && p.connected);
  const partnerName = others.find((p) => p.id === partner)?.name;

  // De a 30: «Ver más» pide la página siguiente.
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const listUrl = (p: number) =>
    genre !== undefined
      ? `/api/library/genre?g=${encodeURIComponent(genre ?? "")}&page=${p}`
      : `/api/library/search?q=${encodeURIComponent(artist ?? q)}&page=${p}`;
  useEffect(() => {
    const t = setTimeout(() => {
      getJson<{ songs: Listed[]; more: boolean }>(listUrl(1))
        .then((r) => {
          setSongs(r.songs);
          setMore(r.more);
          setPage(1);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [q, artist, genre]);
  const loadMore = () =>
    getJson<{ songs: Listed[]; more: boolean }>(listUrl(page + 1))
      .then((r) => {
        setSongs((s) => [...s, ...r.songs]);
        setMore(r.more);
        setPage(page + 1);
      })
      .catch(() => {});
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
  const total = info?.librarySongs ?? 0;
  const add = (s: Song) => send({ type: "addFromLibrary", songId: s.id, partner: partner ?? undefined });

  return (
    <div className="col">
      <form
        className="card col"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) {
            send({ type: "addSong", url: url.trim(), partner: partner ?? undefined });
            setUrl("");
          }
        }}
      >
        <label htmlFor="yt">
          <b>Agrega una canción</b>
        </label>
        <input
          id="yt"
          className="field"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://youtu.be/…"
          inputMode="url"
          name="url"
          autoComplete="off"
        />
        {others.length > 0 && (
          <div className="col" style={{ gap: 6 }}>
            <div className="seg" role="group" aria-label="Cómo quieres cantarla">
              <button type="button" aria-selected={!partner} onClick={() => setPartner(null)}>
                Solo
              </button>
              <button type="button" aria-selected={!!partner} onClick={() => setPartner(partner ?? others[0].id)}>
                {room.settings.mode === "battle" ? "Batalla" : "Dúo"}
                {partnerName ? ` con ${partnerName}` : ""}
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
        )}
        <button className="btn btn-primary" disabled={!url.trim()}>
          Agregar a la cola
        </button>
        <span className="muted" style={{ fontSize: 13 }}>
          En YouTube toca «Compartir» → «Copiar enlace» y pégalo aquí.
        </span>
      </form>

      <div className="card col">
        <b>Ya cantadas en esta compu</b>
        <span className="muted" style={{ fontSize: 14 }}>
          {total ? `O busca en las ${total} canciones que ya están listas` : "Aquí aparecen las canciones que ya se bajaron."}
        </span>
        <input
          className="field"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setArtist(null);
            setGenre(undefined);
          }}
          placeholder="Busca por canción o artista"
          name="search"
          aria-label="Buscar canción o artista"
        />
        <div className="seg four" role="tablist" aria-label="Filtrar">
          {(
            [
              ["all", "Todo"],
              ["artists", "Artistas"],
              ["songs", "Canciones"],
              ["genres", "Géneros"],
            ] as [Filter, string][]
          ).map(([id, l]) => (
            <button
              key={id}
              type="button"
              role="tab"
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
        </div>

        {(filter === "all" || filter === "artists") && artists.length > 0 && !artist && genre === undefined && (
          <section aria-label="Artistas" className="col" style={{ gap: 6 }}>
            <span className="eyebrow muted">Artistas</span>
            <div className="artist-grid">
              {artists.map(([a, n]) => (
                <button key={a} type="button" className="artist" onClick={() => setArtist(a)}>
                  <span className="ini">{a.slice(0, 2).toUpperCase()}</span>
                  <span className="col" style={{ gap: 0, minWidth: 0, textAlign: "left" }}>
                    <b className="ellipsis">{a}</b>
                    <span className="muted" style={{ fontSize: 13 }}>
                      {n} {n === 1 ? "canción" : "canciones"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {filter === "genres" && genre === undefined && (
          <div className="artist-grid">
            {genres.map((g) => {
              const th = themeOf(g.genre);
              return (
                <button key={g.genre ?? "none"} type="button" className="artist" onClick={() => setGenre(g.genre)}>
                  <span className="ini" style={{ background: `var(--genre-${th.token}-1)` }} />
                  <span className="col" style={{ gap: 0, textAlign: "left" }}>
                    <b>{g.genre ? th.name : "Sin tema"}</b>
                    <span className="muted" style={{ fontSize: 13 }}>
                      {g.songs} {g.songs === 1 ? "canción" : "canciones"}
                    </span>
                  </span>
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

        {(filter !== "artists" || artist) && (filter !== "genres" || genre !== undefined) && (
          <ul className="song-list" aria-label="Canciones">
            {songs.length === 0 && <li className="muted">{q ? "No hay resultados." : "Todavía no hay canciones bajadas."}</li>}
            {songs.map((s) => (
              <li className="row" key={s.id}>
                <PreviewButton s={s} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="ellipsis">
                    <b>{s.title}</b>
                  </div>
                  <div className="muted ellipsis" style={{ fontSize: 13 }}>
                    {s.artist}
                    {s.genre && ` · ${themeOf(s.genre).name}`}
                    {" · "}
                    {s.bestScore && s.bestBy
                      ? `récord ${fmtPoints(s.bestScore)} (${s.bestBy})`
                      : s.plays
                        ? `cantada ${s.plays} ${s.plays === 1 ? "vez" : "veces"}`
                        : "nunca cantada"}
                    {s.syncedLyrics ? "" : " · sin letra sincronizada"}
                  </div>
                </div>
                <span className="muted" style={{ fontSize: 13 }}>
                  {fmtTime(s.durationS)}
                </span>
                <button className="btn btn-sm" aria-label="Agregar" onClick={() => add(s)}>
                  +
                </button>
              </li>
            ))}
            {more && (
              <li>
                <button type="button" className="btn btn-ghost btn-sm grow" onClick={loadMore}>
                  Ver más canciones
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      <p className="muted" style={{ fontSize: 13, margin: 0, textAlign: "center" }}>
        ¿No está la que buscas? Pégala desde YouTube arriba y la preparamos.
      </p>
    </div>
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

/** Botón del color del género: escucha 15 s de la canción (y se vuelve a tocar para parar). */
function PreviewButton({ s }: { s: Song }) {
  const p = usePreview(s.id);
  const on = p.id === s.id;
  const C = 2 * Math.PI * 16;
  return (
    <button
      type="button"
      className={`preview-btn ${on ? "on" : ""}`}
      style={{ "--g": `var(--genre-${themeOf(s.genre).token}-1)` } as CSSProperties}
      onClick={() => togglePreview(s.id, s.durationS)}
      aria-label={on ? `Parar la muestra de ${s.title}` : `Escuchar 15 segundos de ${s.title}`}
      aria-pressed={on}
    >
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="16" className="ring" strokeDasharray={C} strokeDashoffset={C * (1 - (on ? p.progress : 0))} />
        {on ? <rect x="13" y="13" width="10" height="10" rx="2" /> : <path d="M14.5 11.5v13l10.5-6.5z" />}
      </svg>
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
