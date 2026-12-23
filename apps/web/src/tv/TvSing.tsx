import type { LyricLine, Player, QueueItem, RefTrack, RoomView, Song, VoiceLive } from "@taki/protocol";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getJson } from "../lib/api";
import { useBeat } from "../lib/beat";
import { themeVars } from "../lib/genre";
import { log } from "../lib/logger";
import { fmtPoints } from "../lib/night";
import type { Taki } from "../lib/useTaki";
import { Avatar, GenreBackdrop } from "../ui/bits";
import { fmtTime } from "../ui/common";
import { REACTIONS, ReactionIcon } from "../ui/reactions";
import { roleName, whoSings, type Who } from "../lib/parts";
import { vowelAt } from "./dance3d";
import { ReactionFx } from "./ReactionFx";
import { CoverIntro } from "./CoverIntro";
import type { Vocal } from "./Stage3D";

const Stage3D = lazy(() => import("./Stage3D"));

/** Si el 3D falla (WebGL apagado, GPU vieja…), queda el fondo clásico y la noche sigue. */
class StageGuard extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: Error) {
    log("error", `El escenario 3D falló: ${e.message}`, {}, e.stack);
  }
  render() {
    return this.state.failed ? <GenreBackdrop genre="neon" /> : this.props.children;
  }
}

type SongData = {
  song: Song;
  lyrics: LyricLine[];
  audioUrl: string;
  instrumentalUrl: string | null;
  vocalsUrl?: string | null;
  /** Qué voz canta cada línea (si la canción tiene varias). */
  parts?: number[];
};

/** Para el escenario 3D (dos avatares): A, B o los dos. */
export type Part = "a" | "b" | "both";
export const toPart = (who: Who): Part => (who.length > 1 ? "both" : who[0] === 1 ? "b" : "a");

const EMPTY_TRACK: RefTrack = { stepMs: 100, notes: [] };

const HINT: Record<string, string> = { up: "Sube un poco", down: "Baja un poco", good: "¡Bien!", perfect: "¡Perfecto!" };

export function TvSing({ room, itemId, paused, taki }: { room: RoomView; itemId: string; paused: boolean; taki: Taki }) {
  const item = room.queue.find((q) => q.id === itemId);
  const [data, setData] = useState<SongData | null>(null);
  const [track, setTrack] = useState<RefTrack | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const guide = useRef<HTMLAudioElement>(null);
  const vocal = useRef<Vocal>({ on: false, onset: false, vowel: null });
  const ended = useRef(false);
  const singers = useMemo(
    () => (item?.singers ?? []).map((id) => room.players.find((p) => p.id === id)).filter((p): p is Player => !!p),
    [item, room.players],
  );
  const battle = !!item?.battle;

  useEffect(() => {
    if (!item) return;
    getJson<SongData>(`/api/songs/${item.song.id}`)
      .then((d) => {
        setData(d);
        log("info", "TV: canción cargada", { song: d.song.title, lines: d.lyrics.length, instrumental: !!d.instrumentalUrl });
      })
      .catch((e) => setLoadErr(String(e)));
    getJson<RefTrack>(`/api/songs/${item.song.id}/melody`)
      .then(setTrack)
      .catch(() => log("info", "Sin melodía de referencia: la guía de tono no se muestra"));
  }, [item?.song.id]);

  // Alguien movió la letra: se pide de nuevo (el audio sigue igual).
  const shift = taki.lyricsShift?.songId === item?.song.id ? taki.lyricsShift : null;
  const [shiftNote, setShiftNote] = useState<string | null>(null);
  useEffect(() => {
    if (!shift || !item) return;
    getJson<SongData>(`/api/songs/${item.song.id}`)
      .then((d) => setData((cur) => (cur ? { ...cur, lyrics: d.lyrics } : d)))
      .catch(() => {});
    const s = shift.offsetMs / 1000;
    setShiftNote(`Letra corrida ${s > 0 ? "+" : ""}${s.toLocaleString("es", { maximumFractionDigits: 2 })} s · ← →`);
    const id = setTimeout(() => setShiftNote(null), 2500);
    return () => clearTimeout(id);
  }, [shift?.at]);

  // Pausa / sigue según la sala (la pausa la puede pedir el celular).
  useEffect(() => {
    const a = audio.current;
    if (!a || !data) return;
    if (paused) {
      a.pause();
      guide.current?.pause();
    } else
      a.play().catch((e) => {
        log("warn", "El navegador no dejó reproducir el audio", { error: String(e) });
        setLoadErr("Toca la pantalla para que suene la música");
      });
  }, [paused, data]);

  // Voz guía: la original suena bajito (o fuerte) junto a la instrumental.
  const guideVol = room.guide === "high" ? 0.55 : room.guide === "low" ? 0.18 : 0;
  useEffect(() => {
    const g = guide.current;
    if (!g) return;
    g.volume = guideVol;
    if (guideVol === 0 || paused) g.pause();
    else if (audio.current && !audio.current.paused) {
      g.currentTime = audio.current.currentTime;
      g.play().catch(() => {});
    }
  }, [guideVol, paused, data]);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const a = audio.current;
      if (a) {
        setT(a.currentTime * 1000);
        const g = guide.current;
        if (g && !g.paused && Math.abs(g.currentTime - a.currentTime) > 0.15) g.currentTime = a.currentTime;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // La posición del audio para que el micrófono del celular sepa en qué parte va.
  useEffect(() => {
    const id = setInterval(() => {
      const a = audio.current;
      if (a && !a.paused) taki.client.send({ type: "position", itemId, posMs: Math.round(a.currentTime * 1000) });
    }, 1500);
    return () => clearInterval(id);
  }, [itemId, taki.client]);

  // Lo que cantó cada uno, para dibujar su línea en la guía.
  const sung = useSungTrail(taki.voice, singers, t);

  // Alguien tocó «Reiniciar»: a 0:00, sin la línea de voz vieja.
  useEffect(() => {
    if (taki.restart?.itemId !== itemId || !audio.current) return;
    audio.current.currentTime = 0;
    if (guide.current) guide.current.currentTime = 0;
    for (const k of Object.keys(sung.current)) delete sung.current[k];
    ended.current = false;
    log("info", "TV: canción reiniciada");
  }, [taki.restart?.at]);

  const finish = () => {
    if (ended.current) return;
    ended.current = true;
    taki.client.send({ type: "songEnded", itemId });
  };

  const lines = data?.lyrics ?? [];
  const synced = !!data?.song.syncedLyrics;
  const idx = synced ? lines.findLastIndex((l) => l.tMs <= t) : -1;
  const cur = lines[idx];
  const p = lineProgress(lines, idx, t, data?.vocalsUrl ? track : null);
  // Para la boca de los personajes: ¿hay voz en la pista de referencia y qué vocal suena?
  {
    const notes = track?.notes ?? [];
    const i = track ? Math.floor(t / track.stepMs) : -1;
    const note = notes[i];
    const prev = notes[i - 1];
    vocal.current = {
      on: notes.length ? note != null : !!cur?.text,
      onset: note != null && (prev == null || Math.abs(note - prev) >= 1),
      vowel: vowelAt(cur?.text, p),
    };
  }
  const dur = (audio.current?.duration || data?.song.durationS || 0) * 1000;
  const whoAt = (i: number): Who => (item ? whoSings(item, data?.parts, i) : [0]);
  const colorOf = (who: Who) => singers[who[0] ?? 0]?.color ?? "var(--brand)";
  const style = {
    ...themeVars(item?.song.genre),
    "--c1": singers[0]?.color ?? "var(--brand)",
    "--c2": singers[1]?.color ?? singers[0]?.color ?? "var(--brand-2)",
  } as CSSProperties;
  const [flicker, setFlicker] = useState(false);
  const flickTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onBoo = useCallback(() => {
    setFlicker(true);
    clearTimeout(flickTimer.current);
    flickTimer.current = setTimeout(() => setFlicker(false), 1900);
  }, []);
  const stage = room.stage === "stage3d";
  // La entrada con la carátula, solo al empezar (no si la TV se recarga a media canción).
  const [intro] = useState(() => !room.position || room.position.posMs < 3000);
  const beat = useBeat(audio, stage && !!data);
  const best = singers
    .map((s) => taki.voice[s.id])
    .filter((v): v is VoiceLive & { at: number } => !!v && Date.now() - v.at < 1500)
    .sort((a, b) => b.at - a.at)[0];

  const lyricsBlock = (
    <section className={`lyrics ${stage ? "on-stage" : ""}`} data-testid="lyrics">
      {!data && !loadErr && <div className="ly next">Cargando…</div>}
      {data && lines.length === 0 && <div className="ly next">Esta canción no tiene letra todavía. ¡A improvisar!</div>}
      {data && lines.length > 0 && !synced && <PlainLyrics lines={lines} frac={dur ? t / dur : 0} />}
      {synced && (
        <>
          {!stage && <div className="ly prev">{lines[idx - 1]?.text ?? " "}</div>}
          <LyricRow text={idx < 0 ? "♪ ♪ ♪" : cur?.text || "♪"} who={whoAt(idx)} item={item} singers={singers} progress={p} current />
          <LyricRow
            text={lines[idx + 1]?.text ?? " "}
            who={whoAt(idx + 1)}
            item={item}
            singers={singers}
            progress={0}
            countdown={lines[idx + 1] ? Math.ceil((lines[idx + 1].tMs - t) / 1000) : null}
          />
          {!stage && (
            <div className="ly next" style={{ opacity: 0.5 }}>
              {lines[idx + 2]?.text ?? " "}
            </div>
          )}
        </>
      )}
    </section>
  );

  return (
    <main
      className={`sing ${flicker ? "flicker" : ""} ${stage ? "stage" : ""}`}
      style={style}
      onClick={() =>
        paused ||
        audio.current
          ?.play()
          .then(() => setLoadErr(null))
          .catch(() => {})
      }
    >
      {!stage && <GenreBackdrop genre={item?.song.genre} paused={paused} />}
      {stage && (
        <StageGuard>
          <Suspense fallback={null}>
            <Stage3D
              singers={singers}
              battle={battle}
              camera={room.camera}
              activePart={toPart(whoAt(idx))}
              singing={!paused && idx >= 0 && !!cur?.text}
              reactions={taki.reactions}
              voice={taki.voice}
              genre={item?.song.genre}
              beat={beat}
              vocal={vocal}
            />
          </Suspense>
        </StageGuard>
      )}
      {data && (
        <>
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
            onPlay={() => {
              const g = guide.current;
              if (g && guideVol > 0) {
                g.currentTime = audio.current!.currentTime;
                g.play().catch(() => {});
              }
            }}
          />
          {data.instrumentalUrl && <audio ref={guide} src={data.vocalsUrl ?? data.audioUrl} preload="auto" />}
        </>
      )}
      <header className="sing-top" data-testid="singers">
        <SingerChip p={singers[0]} live={singers[0] && taki.voice[singers[0].id]} />
        <div className="col sing-title">
          <div className="sing-title-row">
            {item?.song.cover && <img className="sing-cover" src={item.song.cover} alt="" data-testid="sing-cover" />}
            <div className="col" style={{ gap: 2, minWidth: 0, alignItems: item?.song.cover ? "flex-start" : "center" }}>
              <b className="ellipsis">{item?.song.title}</b>
              <span className="muted ellipsis">
                {item?.song.artist} · {battle ? "Batalla" : singers.length > 1 ? "Dúo" : "Solo"}
              </span>
            </div>
          </div>
          <span className="view-toggle" aria-label="Vista de la pantalla de canto">
            <button type="button" className={stage ? "" : "on"} onClick={() => taki.client.send({ type: "setStage", view: "classic" })}>
              Clásica
            </button>
            <button type="button" className={stage ? "on" : ""} onClick={() => taki.client.send({ type: "setStage", view: "stage3d" })}>
              Escenario 3D · V
            </button>
          </span>
        </div>
        {singers[1] ? <SingerChip p={singers[1]} live={taki.voice[singers[1].id]} right /> : <div className="chip-spacer" />}
      </header>
      {battle && stage && <div className="vs">VS</div>}

      {(track || singers.some((p) => taki.voice[p.id])) && (
        <section className={`pitch ${stage ? "on-stage" : ""}`} aria-label="Guía de tono">
          <PitchLane
            track={track ?? EMPTY_TRACK}
            t={t}
            lines={lines}
            singers={singers}
            whoAt={whoAt}
            sung={sung.current}
            colorOf={colorOf}
          />
          {best && best.hint !== "silent" && (
            <span className={`hint-bubble ${best.hint}`}>
              {HINT[best.hint]}
              {best.gained > 0 && ` +${best.gained}`}
              {best.combo > 1 && ` · Combo ×${best.combo}`}
            </span>
          )}
          {singers.length > 1 && (
            <div className="lane-legend">
              {singers.map((p, i) => {
                const role = item ? roleName(item, i) : null;
                return (
                  <span key={p.id}>
                    <i style={{ background: p.color }} />
                    {p.name}
                    {role ? ` · ${role}` : ""}
                  </span>
                );
              })}
              {!battle && (
                <span>
                  <i style={{ background: `linear-gradient(90deg, ${singers.map((p) => p.color).join(", ")})` }} />
                  {singers.length > 2 ? "Todos" : "Juntos"}
                </span>
              )}
            </div>
          )}
        </section>
      )}

      {lyricsBlock}

      <footer className="progress">
        <span>{fmtTime(t / 1000)}</span>
        <div className="bar">
          <i style={{ width: `${dur ? (t / dur) * 100 : 0}%`, background: `linear-gradient(90deg, var(--c1), var(--c2))` }} />
        </div>
        <span>{fmtTime(dur / 1000)}</span>
        {data && !data.instrumentalUrl && <span className="chip">Con voz original</span>}
        {guideVol > 0 && data?.instrumentalUrl && <span className="chip">Voz guía {room.guide === "high" ? "alta" : "baja"}</span>}
        <div className="counters" aria-label="Reacciones">
          {REACTIONS.map((r) => (
            <span key={r.kind} className="counter" style={{ color: r.color }} data-testid={`count-${r.kind}`}>
              <ReactionIcon kind={r.kind} size={22} />
              {room.reactions[r.kind]}
            </span>
          ))}
        </div>
      </footer>

      <UpNext room={room} itemId={itemId} />
      {!stage && <ReactionFx events={taki.reactions} onBoo={onBoo} />}
      {paused && <div className="paused-overlay">En pausa</div>}
      {intro && item && (
        <CoverIntro
          song={item.song}
          label={battle ? "Batalla" : singers.length > 1 ? "Dúo" : "Solo"}
          who={singers.map((p) => p.name).join(" y ")}
          target={stage ? undefined : '[data-testid="sing-cover"]'}
        />
      )}
      {loadErr && <div className="toast err">{loadErr}</div>}
      {shiftNote && !loadErr && <div className="toast">{shiftNote}</div>}
    </main>
  );
}

/**
 * Quién sigue (lo importante) y con qué canción, con brillitos del color de
 * quien canta: así nadie pregunta «¿a quién le toca?».
 */
function UpNext({ room, itemId }: { room: RoomView; itemId: string }) {
  const at = room.queue.findIndex((q) => q.id === itemId);
  const next = room.queue.find((q, i) => i > at && q.status.state !== "failed");
  if (!next) return null;
  const who = next.singers.map((id) => room.players.find((p) => p.id === id)).filter((p): p is Player => !!p);
  if (!who.length) return null;
  const color = who[0].color;
  return (
    <aside
      key={next.id}
      className="up-next-card"
      style={{ "--who": color } as CSSProperties}
      aria-label="Quién canta después"
      data-testid="tv-up-next"
    >
      <span className="sparkles" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <i key={i} style={{ "--i": i } as CSSProperties} />
        ))}
      </span>
      <div className="avatars">
        {who.map((p) => (
          <Avatar key={p.id} name={p.name} color={p.color} character={p.character} size={44} glow />
        ))}
      </div>
      <div className="col" style={{ gap: 0, minWidth: 0 }}>
        <span className="eyebrow">Después canta</span>
        <b className="who ellipsis">{who.map((p) => p.name).join(" y ")}</b>
        <span className="song ellipsis">
          {next.song.title}
          {next.status.state === "preparing" ? " · preparándose" : ""}
        </span>
      </div>
    </aside>
  );
}

/** La nota cantada en la octava más cercana a la que toca (la voz de cada quien es distinta). */
function fold(cents: number, target: number) {
  return cents + Math.round((target - cents) / 1200) * 1200;
}

function SingerChip({ p, live, right }: { p?: Player; live?: VoiceLive & { at: number }; right?: boolean }) {
  if (!p) return <div className="chip-spacer" />;
  const on = live && Date.now() - live.at < 1500 && live.hint !== "silent";
  const vol = on ? (live.hint === "perfect" ? 6 : live.hint === "good" ? 5 : 3) : 0;
  return (
    <div className={`singer-chip ${right ? "right" : ""}`} data-singer={p.id}>
      <Avatar name={p.name} color={p.color} character={p.character} size={52} glow />
      <div className="col" style={{ gap: 0 }}>
        <span className="muted" style={{ fontSize: 14 }}>
          {p.name}
        </span>
        <b className="singer-score" style={{ color: p.color }} data-testid={`voice-${p.name}`}>
          {live ? fmtPoints(live.points) : "—"}
        </b>
      </div>
      <span className="vol" aria-label={`Volumen de ${p.name}`}>
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <i key={i} style={{ height: 6 + i * 5, background: i <= vol ? p.color : undefined }} />
        ))}
      </span>
    </div>
  );
}

function LyricRow({
  text,
  singers,
  progress,
  current,
  countdown,
  who,
  item,
}: {
  text: string;
  who: Who;
  item?: QueueItem;
  singers: Player[];
  progress: number;
  current?: boolean;
  countdown?: number | null;
}) {
  const duo = singers.length > 1;
  const all = duo && who.length === singers.length;
  const ps = who.map((i) => singers[i]).filter(Boolean);
  const c = ps[0]?.color;
  // Quién canta, y con qué voz si la canción tiene voces («ANA · ROMEO»).
  const role = !all && item && who.length === 1 ? roleName(item, who[0]) : null;
  const label = all
    ? singers.length > 2
      ? "TODOS"
      : "JUNTOS"
    : ps.map((p) => p.name.toUpperCase()).join(" Y ") + (role ? ` · ${role.toUpperCase()}` : "");
  const bg = ps.length > 1 ? `linear-gradient(90deg, ${ps.map((p) => p.color).join(", ")})` : c;
  return (
    <div className={`ly-row ${current ? "cur" : "nxt"}`}>
      {duo && (
        <span className="part" style={{ background: bg }}>
          {label}
        </span>
      )}
      <div
        className={`ly ${current ? "cur words" : "next"}`}
        data-testid={current ? "lyric-current" : undefined}
        data-who={label}
        style={{ "--lc": c } as CSSProperties}
      >
        {current ? <Wipe text={text} progress={progress} /> : text}
      </div>
      {!current && countdown != null && countdown > 0 && countdown <= 3 && (
        <span className="enter-dots" aria-label={`Entra en ${countdown}`}>
          {[1, 2, 3].map((i) => (
            <i key={i} style={{ background: c, opacity: i <= 4 - countdown ? 1 : 0.3 }} />
          ))}
        </span>
      )}
    </div>
  );
}

/**
 * Barrido palabra por palabra en orden de lectura. Si la línea no entra y se parte
 * en dos renglones, primero se pinta el de arriba y recién después el de abajo
 * (un degradado sobre todo el bloque pintaría los dos a la vez).
 */
export function Wipe({ text, progress }: { text: string; progress: number }) {
  const words = text.split(/(\s+)/);
  const total = text.length || 1;
  const filled = progress * total;
  let at = 0;
  return (
    <>
      {words.map((w, i) => {
        const start = at;
        at += w.length;
        if (!w.trim()) return w;
        const wp = Math.min(1, Math.max(0, (filled - start) / w.length));
        return (
          <span key={i} className="w" style={{ "--p": `${(wp * 100).toFixed(1)}%` } as CSSProperties}>
            {w}
          </span>
        );
      })}
    </>
  );
}

/** Guía de tono: barras de la melodía que pasan por la línea de «ahora» y la voz de cada quien encima. */
export function PitchLane({
  track,
  t,
  lines,
  singers,
  whoAt,
  sung,
  colorOf,
  win = 7000,
  className = "lane",
}: {
  win?: number;
  className?: string;
  track: RefTrack;
  t: number;
  lines: LyricLine[];
  singers: Player[];
  /** Quién canta la línea `i` (índices en `singers`). */
  whoAt: (i: number) => Who;
  sung: Record<string, { t: number; cents: number | null }[]>;
  colorOf: (who: Who) => string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Notas agrupadas en barras (misma nota seguida = una barra).
  const bars = useMemo(() => {
    const out: { t: number; d: number; c: number }[] = [];
    track.notes.forEach((n, i) => {
      const at = i * track.stepMs;
      const last = out[out.length - 1];
      if (n == null) return;
      if (last && Math.abs(last.c - n) < 60 && last.t + last.d >= at - track.stepMs) last.d = at + track.stepMs - last.t;
      else out.push({ t: at, d: track.stepMs, c: n });
    });
    return out;
  }, [track]);
  const [lo, hi] = useMemo(() => {
    const cs = bars.map((b) => b.c).sort((a, b) => a - b);
    if (!cs.length) return [5500, 7500];
    return [cs[Math.floor(cs.length * 0.03)] - 200, cs[Math.floor(cs.length * 0.97)] + 200];
  }, [bars]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    if (cv.width !== Math.round(W * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const head = W * 0.25;
    const px = W / win;
    const y = (cents: number) => H * 0.1 + (1 - (cents - lo) / Math.max(1, hi - lo)) * H * 0.8;
    c.strokeStyle = "rgba(255,255,255,.06)";
    for (let i = 1; i < 5; i++) {
      c.beginPath();
      c.moveTo(0, (H * i) / 5);
      c.lineTo(W, (H * i) / 5);
      c.stroke();
    }
    const nh = Math.max(8, H * 0.065);
    const lineAt = (ms: number) => lines.findLastIndex((l) => l.tMs <= ms);
    for (const b of bars) {
      const x = head + (b.t - t) * px;
      const w = b.d * px;
      if (x > W || x + w < 0) continue;
      const who = whoAt(lineAt(b.t));
      const cols = who.map((i) => singers[i]?.color).filter(Boolean);
      const col =
        cols.length > 1
          ? (() => {
              const g = c.createLinearGradient(x, 0, x + w, 0);
              cols.forEach((cl, k) => g.addColorStop(k / (cols.length - 1), cl));
              return g;
            })()
          : colorOf(who);
      c.beginPath();
      c.roundRect(x, y(b.c) - nh / 2, w, nh, nh / 2);
      if (b.t + b.d < t) {
        c.globalAlpha = 0.9;
        c.fillStyle = col;
        c.fill();
        c.globalAlpha = 1;
      } else {
        c.strokeStyle = col;
        c.lineWidth = 2;
        c.stroke();
      }
    }
    // Lo que cantó cada uno (los últimos segundos).
    for (const s of singers) {
      const arr = sung[s.id] ?? [];
      // Tramos seguidos de voz, dibujados como curva (por los puntos medios).
      c.beginPath();
      let seg: [number, number][] = [];
      const flush = () => {
        if (seg.length === 1) {
          c.moveTo(seg[0][0] - 2, seg[0][1]);
          c.lineTo(seg[0][0], seg[0][1]);
        } else if (seg.length > 1) {
          c.moveTo(seg[0][0], seg[0][1]);
          for (let i = 1; i < seg.length - 1; i++) {
            const [mx, my] = [(seg[i][0] + seg[i + 1][0]) / 2, (seg[i][1] + seg[i + 1][1]) / 2];
            c.quadraticCurveTo(seg[i][0], seg[i][1], mx, my);
          }
          const last = seg[seg.length - 1];
          c.lineTo(last[0], last[1]);
        }
        seg = [];
      };
      let prevT = -Infinity;
      for (const f of arr) {
        if (f.cents == null || f.t < t - 3000 || f.t - prevT > 600) flush();
        prevT = f.t;
        if (f.cents == null || f.t < t - 3000) continue;
        seg.push([head + (f.t - t) * px, y(Math.min(hi, Math.max(lo, f.cents)))]);
      }
      flush();
      c.strokeStyle = s.color;
      c.lineWidth = 4;
      c.lineJoin = "round";
      c.lineCap = "round";
      c.shadowColor = s.color;
      c.shadowBlur = 8;
      c.stroke();
      c.shadowBlur = 0;
    }
    c.strokeStyle = "rgba(255,255,255,.55)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(head, 0);
    c.lineTo(head, H);
    c.stroke();
  });

  return <canvas ref={ref} className={className} />;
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

type Trail = Record<string, { t: number; cents: number | null }[]>;

/** Lo que cantó cada quien (para dibujar su línea en la guía de tono). */
export function useSungTrail(voice: Taki["voice"], singers: Player[], t: number) {
  const sung = useRef<Trail>({});
  useEffect(() => {
    for (const s of singers) {
      const v = voice[s.id];
      if (!v) continue;
      const arr = (sung.current[s.id] ??= []);
      if (arr.length && arr[arr.length - 1].t >= t - 50) continue;
      const raw = v.cents == null || v.target == null ? v.cents : fold(v.cents, v.target);
      // Suavizado: la voz tiembla y el micrófono oye la TV; un promedio que sigue
      // rápido los cambios grandes (otra nota) y calma los temblores chicos.
      const prev = arr[arr.length - 1];
      const near = prev && prev.cents != null && raw != null && t - prev.t < 500;
      const k = near && Math.abs(raw - prev.cents!) > 150 ? 0.75 : 0.45;
      arr.push({ t, cents: near ? prev.cents! + k * (raw! - prev.cents!) : raw });
      if (arr.length > 120) arr.shift();
    }
  }, [voice]);
  return sung;
}

/**
 * Cuánto de la línea `idx` ya se cantó (0–1). Con la melodía de la voz separada,
 * el barrido termina cuando la voz deja de cantar la línea (no al empezar la
 * siguiente): así va al ritmo de quien canta.
 */
export function lineProgress(lines: LyricLine[], idx: number, t: number, vocals: RefTrack | null) {
  const cur = lines[idx];
  if (!cur) return 0;
  const nextT = lines[idx + 1]?.tMs ?? cur.tMs + 4000;
  let end = nextT;
  if (vocals?.notes.length) {
    const step = vocals.stepMs;
    for (let i = Math.floor(nextT / step) - 1; i * step > cur.tMs; i--)
      if (vocals.notes[i] != null) {
        end = (i + 1) * step;
        break;
      }
  }
  return Math.min(1, Math.max(0, (t - cur.tMs) / Math.max(400, end - cur.tMs)));
}
