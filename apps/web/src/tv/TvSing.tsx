import type { LyricLine, RoomView, Song } from "@taki/protocol";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import type { Taki } from "../lib/useTaki";
import { fmtTime } from "../ui/common";
import { REACTIONS, ReactionIcon } from "../ui/reactions";
import { ReactionFx } from "./ReactionFx";

type SongData = { song: Song; lyrics: LyricLine[]; audioUrl: string; instrumentalUrl: string | null };

/** Vista «Clásica»: letra sincronizada, colores de quien canta y reacciones. */
export function TvSing({ room, itemId, paused, taki }: { room: RoomView; itemId: string; paused: boolean; taki: Taki }) {
  const item = room.queue.find((q) => q.id === itemId);
  const [data, setData] = useState<SongData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const ended = useRef(false);
  const singers = useMemo(
    () => (item?.singers ?? []).map((id) => room.players.find((p) => p.id === id)).filter((p) => !!p),
    [item, room.players],
  );

  useEffect(() => {
    if (!item) return;
    getJson<SongData>(`/api/songs/${item.song.id}`)
      .then((d) => {
        setData(d);
        log("info", "TV: canción cargada", { song: d.song.title, lines: d.lyrics.length, instrumental: !!d.instrumentalUrl });
      })
      .catch((e) => setLoadErr(String(e)));
  }, [item?.song.id]);

  // Pausa / sigue según la sala (la pausa la puede pedir el celular).
  useEffect(() => {
    const a = audio.current;
    if (!a || !data) return;
    if (paused) a.pause();
    else
      a.play().catch((e) => {
        log("warn", "El navegador no dejó reproducir el audio", { error: String(e) });
        setLoadErr("Toca la pantalla para que suene la música");
      });
  }, [paused, data]);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      if (audio.current) setT(audio.current.currentTime * 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const finish = () => {
    if (ended.current) return;
    ended.current = true;
    taki.client.send({ type: "songEnded", itemId });
  };

  const lines = data?.lyrics ?? [];
  const synced = !!data?.song.syncedLyrics;
  const idx = synced ? lines.findLastIndex((l) => l.tMs <= t) : -1;
  const cur = lines[idx];
  const nextT = lines[idx + 1]?.tMs ?? (cur ? cur.tMs + 4000 : 0);
  const p = cur ? Math.min(1, (t - cur.tMs) / Math.max(400, nextT - cur.tMs)) : 0;
  const lineColor = (i: number) => singers[singers.length > 1 ? i % singers.length : 0]?.color ?? "var(--brand)";
  const dur = (audio.current?.duration || data?.song.durationS || 0) * 1000;
  const style = { "--c1": singers[0]?.color ?? "#FF4FA3", "--c2": singers[1]?.color ?? "#3FD8FF" } as CSSProperties;
  const [flicker, setFlicker] = useState(false);
  const flickTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onBoo = useCallback(() => {
    setFlicker(true);
    clearTimeout(flickTimer.current);
    flickTimer.current = setTimeout(() => setFlicker(false), 1900);
  }, []);

  return (
    <main
      className={`sing ${flicker ? "flicker" : ""}`}
      style={style}
      onClick={() =>
        paused ||
        audio.current
          ?.play()
          .then(() => setLoadErr(null))
          .catch(() => {})
      }
    >
      {data && (
        <audio
          ref={audio}
          src={data.instrumentalUrl ?? data.audioUrl}
          preload="auto"
          onEnded={finish}
          onError={() => {
            const err = audio.current?.error;
            log("error", "No se pudo reproducir el audio", { code: err?.code, message: err?.message, src: data.audioUrl });
            setLoadErr("No se pudo reproducir esta canción. Saltando…");
            setTimeout(finish, 3000);
          }}
        />
      )}
      <header className="tv-top">
        <div className="col" style={{ gap: 8, minWidth: 0 }}>
          <div className="singers" data-testid="singers">
            {singers.map((s) => (
              <span key={s.id} className="singer" data-singer={s.id} style={{ color: s.color }}>
                <i className="dot" style={{ color: s.color }} />
                {s.name}
              </span>
            ))}
          </div>
          <div className="soft ellipsis" style={{ fontSize: 22 }}>
            <b>{item?.song.title}</b> · {item?.song.artist}
          </div>
        </div>
        <div className="counters" aria-label="Reacciones">
          {REACTIONS.map((r) => (
            <span key={r.kind} className="counter" style={{ color: r.color }} data-testid={`count-${r.kind}`}>
              <ReactionIcon kind={r.kind} size={26} />
              {room.reactions[r.kind]}
            </span>
          ))}
        </div>
      </header>

      <section className="lyrics" data-testid="lyrics">
        {!data && !loadErr && <div className="ly next">Cargando…</div>}
        {data && lines.length === 0 && <div className="ly next">Esta canción no tiene letra todavía. ¡A improvisar!</div>}
        {data && lines.length > 0 && !synced && <PlainLyrics lines={lines} frac={dur ? t / dur : 0} />}
        {synced && (
          <>
            <div className="ly prev">{lines[idx - 1]?.text ?? " "}</div>
            <div
              className={`ly cur ${singers.length > 1 ? "who" : ""}`}
              data-testid="lyric-current"
              data-who={singers[singers.length > 1 ? Math.max(idx, 0) % singers.length : 0]?.name}
              style={{ "--lc": lineColor(Math.max(idx, 0)), "--p": `${(p * 100).toFixed(1)}%` } as CSSProperties}
            >
              {idx < 0 ? "♪ ♪ ♪" : cur?.text || "♪"}
            </div>
            <div className="ly next">{lines[idx + 1]?.text ?? " "}</div>
            <div className="ly next" style={{ opacity: 0.5 }}>
              {lines[idx + 2]?.text ?? " "}
            </div>
          </>
        )}
      </section>

      <footer className="progress">
        <span>{fmtTime(t / 1000)}</span>
        <div className="bar">
          <i style={{ width: `${dur ? (t / dur) * 100 : 0}%`, background: singers[0]?.color }} />
        </div>
        <span>{fmtTime(dur / 1000)}</span>
        {data && !data.instrumentalUrl && <span className="chip">Con voz original</span>}
      </footer>

      <ReactionFx events={taki.reactions} onBoo={onBoo} />
      {paused && <div className="paused-overlay">En pausa</div>}
      {loadErr && <div className="toast err">{loadErr}</div>}
    </main>
  );
}

function PlainLyrics({ lines, frac }: { lines: LyricLine[]; frac: number }) {
  // Sin tiempos: avanza parejo según el porcentaje de la canción.
  const i = Math.min(lines.length - 1, Math.floor(frac * lines.length));
  return (
    <>
      <div className="ly prev">{lines[i - 1]?.text}</div>
      <div className="ly cur" style={{ "--lc": "var(--ink)", "--p": "100%" } as CSSProperties}>
        {lines[i]?.text}
      </div>
      <div className="ly next">{lines[i + 1]?.text}</div>
      <span className="muted">Letra sin tiempos: avanza aproximado</span>
    </>
  );
}
