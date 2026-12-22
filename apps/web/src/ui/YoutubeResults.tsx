// Resultados de YouTube para buscar una canción por nombre (celular y admin).
// Solo música (el servidor filtra y ordena); cada una con ▶ para escuchar 15 s
// antes de elegirla y el aviso «Ya la tienes» si está en la biblioteca: esas
// no se vuelven a bajar.
import type { LibraryMatch } from "@taki/protocol";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { togglePreview, usePreview } from "../lib/preview";
import { fmtTime } from "./common";
import { SkeletonItems } from "./Skeleton";
import "./songlist.css";
import "./youtube.css";

export type YtResult = {
  id: string;
  videoTitle: string;
  artist: string;
  title: string;
  channel: string;
  durationS: number;
  views: number | null;
  thumb: string;
  official: boolean;
  inLibrary: LibraryMatch | null;
};

/** Busca mientras escribes (pausa corta, mínimo 3 letras; la anterior se descarta). */
export function useYoutubeSearch(q: string) {
  const [results, setResults] = useState<YtResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const seq = useRef(0);
  const query = q.trim();
  useEffect(() => {
    const n = ++seq.current;
    if (query.length < 3) {
      setResults(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const slowT = window.setTimeout(() => n === seq.current && setSlow(true), 250);
    const t = window.setTimeout(() => {
      getJson<{ results: YtResult[]; error?: string }>(`/api/youtube/search?q=${encodeURIComponent(query)}`)
        .then((r) => {
          if (n !== seq.current) return;
          setResults(r.results);
          setError(r.error ?? null);
        })
        .catch((e) => {
          if (n !== seq.current) return;
          log("warn", "No se pudo buscar en YouTube", { error: String(e) });
          setResults([]);
          setError("No pude buscar en YouTube. ¿Taki sigue abierto?");
        })
        .finally(() => {
          if (n !== seq.current) return;
          clearTimeout(slowT);
          setLoading(false);
          setSlow(false);
        });
    }, 400);
    return () => {
      clearTimeout(t);
      clearTimeout(slowT);
    };
  }, [query]);
  return { results, error, loading, slow, active: query.length >= 3 };
}

export function YoutubeResults({
  search,
  action,
  hideInLibrary = false,
}: {
  search: ReturnType<typeof useYoutubeSearch>;
  /** El botón de cada resultado (agregar a la cola, a la biblioteca…). */
  action: (r: YtResult) => ReactNode;
  hideInLibrary?: boolean;
}) {
  const { results, error, loading, slow, active } = search;
  if (!active) return null;
  const list = (results ?? []).filter((r) => !hideInLibrary || !r.inLibrary);
  return (
    <section className="col yt" style={{ gap: 8 }} aria-label="De YouTube" data-testid="yt-results">
      <h2 className="eyebrow muted find-h yt-h">
        <YoutubeMark /> De YouTube
      </h2>
      <ul className={`song-list glass yt-list view-in${loading ? " stale" : ""}`} key={loading && slow ? "sk" : (results?.length ?? -1)}>
        {loading && (slow || !results) && <SkeletonItems n={4} />}
        {!(loading && (slow || !results)) &&
          list.map((r) => (
            <li key={r.id} className={`row yt-row${r.inLibrary ? " have" : ""}`} data-yt={r.id}>
              <YtPreview r={r} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="ellipsis t">{r.title}</div>
                <div className="muted ellipsis" style={{ fontSize: 13 }}>
                  {r.artist} · {fmtTime(r.durationS)}
                  {r.official ? " · oficial" : r.channel && r.channel !== r.artist ? ` · ${r.channel}` : ""}
                </div>
                {r.inLibrary && (
                  <div className="yt-have">
                    Ya la tienes: «{r.inLibrary.title}» de {r.inLibrary.artist}
                    {r.inLibrary.plays ? ` · cantada ${r.inLibrary.plays} ${r.inLibrary.plays === 1 ? "vez" : "veces"}` : ""}
                  </div>
                )}
              </div>
              {action(r)}
            </li>
          ))}
        {!loading && !error && results && list.length === 0 && <li className="muted empty">En YouTube no encontré esa canción.</li>}
        {!loading && error && <li className="muted empty">{error}</li>}
      </ul>
    </section>
  );
}

function YtPreview({ r }: { r: YtResult }) {
  const p = usePreview(`yt:${r.id}`);
  const on = p.id === `yt:${r.id}`;
  return (
    <button
      type="button"
      className={`preview-art yt-art ${on ? "on" : ""}`}
      onClick={() => togglePreview(`yt:${r.id}`, r.durationS, `/api/youtube/preview/${r.id}`)}
      aria-label={on ? `Parar la muestra de ${r.title}` : `Escuchar 15 segundos de ${r.title}`}
      aria-pressed={on}
    >
      {r.thumb && <img src={r.thumb} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />}
      <span className="play" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          {on ? <rect x="6" y="6" width="12" height="12" rx="2" /> : <path d="M8 5v14l11-7z" />}
        </svg>
      </span>
      {on && <span className="prog" aria-hidden="true" style={{ width: `${p.progress * 100}%` }} />}
    </button>
  );
}

function YoutubeMark() {
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true" className="yt-mark">
      <rect width="16" height="12" rx="3" fill="currentColor" />
      <path d="M6.5 3.5v5l4-2.5z" fill="var(--surface-0)" />
    </svg>
  );
}
