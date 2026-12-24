// ⌘K en el admin: buscar de una canciones, artistas, géneros o secciones y saltar ahí.
import { useEffect, useMemo, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { Icon } from "../ui/bits";
import { Cover } from "./Cover";
import { SEARCH } from "./icons";
import { NO_FILTERS, songsUrl, type AdminSong, type Group, type LibraryGenre } from "./library";
import type { View } from "./adminUrl";

export type PaletteHit =
  | { kind: "view"; id: View; label: string; icon: string }
  | { kind: "song"; song: AdminSong }
  | { kind: "artist"; g: Group }
  | { kind: "genre"; genre: LibraryGenre };

const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function Palette({
  views,
  genres,
  onPick,
  onClose,
}: {
  views: { id: View; label: string; icon: string }[];
  genres: LibraryGenre[];
  onPick: (h: PaletteHit) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [songs, setSongs] = useState<AdminSong[]>([]);
  const [artists, setArtists] = useState<Group[]>([]);
  const list = useRef<HTMLOListElement>(null);

  // Canciones y artistas del servidor (con una pausa corta al escribir).
  useEffect(() => {
    const text = q.trim();
    if (!text) {
      setSongs([]);
      setArtists([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      const g = new URLSearchParams({ by: "artist", q: text, page: "1", size: "4" });
      Promise.all([
        getJson<{ songs: AdminSong[] }>(songsUrl({ ...NO_FILTERS, q: text }, 1, 6)),
        getJson<{ groups: Group[] }>(`/api/admin/groups?${g}`),
      ])
        .then(([s, a]) => {
          if (!live) return;
          setSongs(s.songs);
          setArtists(a.groups.filter((x) => fold(x.label).includes(fold(text))));
        })
        .catch((e) => log("warn", "Admin: la búsqueda rápida falló", { error: String(e) }));
    }, 140);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const hits = useMemo<PaletteHit[]>(() => {
    const f = fold(q.trim());
    const vs = views.filter((v) => !f || fold(v.label).includes(f)).map((v) => ({ kind: "view" as const, ...v }));
    if (!f) return vs;
    const gs = genres
      .filter((g) => g.songs > 0 && fold(g.name).includes(f))
      .slice(0, 4)
      .map((genre) => ({ kind: "genre" as const, genre }));
    return [
      ...songs.map((song) => ({ kind: "song" as const, song })),
      ...artists.map((g) => ({ kind: "artist" as const, g })),
      ...gs,
      ...vs,
    ];
  }, [q, songs, artists, genres, views]);

  useEffect(() => setAt(0), [hits.length, q]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  /** El título de cada grupo, antes de su primer resultado. */
  const HEAD: Record<PaletteHit["kind"], string> = { song: "Canciones", artist: "Artistas", genre: "Géneros", view: "Secciones" };
  return (
    <div className="find-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="find-box" role="dialog" aria-label="Buscar en el admin" data-testid="admin-palette">
        <div className="find-input">
          <Icon d={SEARCH} size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Busca una canción, un artista, un género o una sección…"
            aria-label="Buscar en el admin"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((v) => Math.min(hits.length - 1, v + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((v) => Math.max(0, v - 1));
              } else if (e.key === "Enter" && hits[at]) {
                e.preventDefault();
                onPick(hits[at]);
              }
            }}
          />
        </div>
        <ol ref={list} className="find-list">
          {hits.map((h, i) => (
            <li key={`${h.kind}:${key(h)}`}>
              {(i === 0 || hits[i - 1].kind !== h.kind) && <span className="find-head eyebrow">{HEAD[h.kind]}</span>}
              <button type="button" data-i={i} aria-selected={i === at} onPointerEnter={() => setAt(i)} onClick={() => onPick(h)}>
                {h.kind === "song" ? (
                  <>
                    <Cover src={h.song.cover} label={h.song.title} theme={h.song.genre} size={32} />
                    <span className="col" style={{ minWidth: 0 }}>
                      <b className="ellipsis">{h.song.title}</b>
                      <span className="faint ellipsis" style={{ fontSize: 13 }}>
                        {h.song.artist}
                      </span>
                    </span>
                  </>
                ) : h.kind === "artist" ? (
                  <>
                    <span className="find-ico">{h.g.label.charAt(0).toUpperCase()}</span>
                    <span className="col" style={{ minWidth: 0 }}>
                      <b className="ellipsis">{h.g.label}</b>
                      <span className="faint" style={{ fontSize: 13 }}>
                        {h.g.songs} {h.g.songs === 1 ? "canción" : "canciones"}
                      </span>
                    </span>
                  </>
                ) : h.kind === "genre" ? (
                  <>
                    <span className="find-ico">♫</span>
                    <span className="col" style={{ minWidth: 0 }}>
                      <b className="ellipsis">{h.genre.name}</b>
                      <span className="faint" style={{ fontSize: 13 }}>
                        {h.genre.songs} {h.genre.songs === 1 ? "canción" : "canciones"}
                      </span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="find-ico">
                      <Icon d={h.icon} size={16} />
                    </span>
                    <b>{h.label}</b>
                  </>
                )}
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="faint find-none">Nada con «{q.trim()}».</li>}
        </ol>
        <span className="faint find-help">
          <kbd>↑</kbd> <kbd>↓</kbd> elegir · <kbd>Enter</kbd> ir · <kbd>Esc</kbd> cerrar
        </span>
      </div>
    </div>
  );
}

function key(h: PaletteHit) {
  return h.kind === "song" ? h.song.id : h.kind === "artist" ? h.g.key : h.kind === "genre" ? h.genre.id : h.id;
}
