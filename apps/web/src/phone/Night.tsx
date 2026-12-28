// Celular durante la noche: votar, ver tus calificaciones, cantar con el
// micrófono y votar en Los Premios.
import { ShareResult } from "../ui/ShareResult";
import { songSpec } from "./MyNight";
import { VoteStars } from "./WaitBits";
import type { LyricLine, Phase, QueueItem, RefTrack, RoomView } from "@taki/protocol";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { AWARD_LABEL, fmtPoints, fmtStars, nameOf, namesOf, playerOf } from "../lib/night";
import { loadCalib } from "../lib/calib";
import { currentRound, relayTeamAt } from "../lib/teams";
import { useMic } from "../lib/pitch";
import { useNow, type Taki } from "../lib/useTaki";
import { Avatar, Star, Stars } from "../ui/bits";
import { PitchLane, Wipe, lineProgress, useSungTrail } from "../tv/TvSing";
import { roleName, whoSings, type Who } from "../lib/parts";
import type { Send } from "./PhoneApp";
import { buzz } from "../lib/haptics";
import { SongControls } from "./SongControls";
import { ask } from "../ui/Ask";

const CAPTIONS = ["", "Uy… ¿seguro?", "Le faltó", "Ahí vamos", "¡Bien cantado!", "¡Estrella total!"];

/** Voto secreto de 1 a 5 estrellas para cada quien canta. */
export function VoteCard({
  room,
  singers,
  meId,
  send,
  live,
}: {
  room: RoomView;
  singers: string[];
  meId: string;
  send: Send;
  live?: boolean;
}) {
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [sent, setSent] = useState(false);
  const voted = room.voted.includes(meId);
  const targets = singers.filter((s) => s !== meId);
  const ready = targets.every((s) => picked[s]);
  return (
    <section className="card col vote" data-testid="vote">
      <span className="eyebrow muted">Voto secreto… por ahora</span>
      {targets.map((s) => {
        const p = playerOf(room, s);
        const n = picked[s] ?? 0;
        return (
          <div key={s} className="col" style={{ gap: 6, alignItems: "center" }}>
            <div className="row" style={{ alignSelf: "stretch" }}>
              <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={40} />
              <div className="col" style={{ gap: 0 }}>
                <b style={{ fontSize: 20 }}>Califica a {p?.name}</b>
                {live && (
                  <span className="muted" style={{ fontSize: 13 }}>
                    está cantando
                  </span>
                )}
              </div>
            </div>
            <div className="star-pick" role="radiogroup" aria-label={`Estrellas para ${p?.name}`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={n === i}
                  aria-label={`${i} ${i === 1 ? "estrella" : "estrellas"}`}
                  onClick={() => {
                    setPicked((x) => ({ ...x, [s]: i }));
                    setSent(false);
                  }}
                >
                  <Star on={i <= n} size={44} />
                </button>
              ))}
            </div>
            <span className="soft" style={{ minHeight: 22 }}>
              {CAPTIONS[n]}
            </span>
          </div>
        );
      })}
      <span className="muted" style={{ fontSize: 13, textAlign: "center" }}>
        Puedes cambiar tu voto hasta 10 segundos después de que termine la canción.
      </span>
      <button
        className="btn btn-primary"
        disabled={!ready}
        onClick={() => {
          for (const s of targets) send({ type: "vote", singer: s, stars: picked[s] });
          setSent(true);
          buzz();
        }}
      >
        {sent || voted ? "Cambiar voto" : "Enviar voto"}
      </button>
      {(sent || voted) && (
        <span className="muted" style={{ textAlign: "center" }} role="status">
          Voto enviado ✓ Nadie ve tu voto… a menos que {namesOf(room, targets)} decida revelarlo
        </span>
      )}
    </section>
  );
}

/** Después de la canción: votar (público) o ver tus calificaciones y decidir si revelar (quien cantó). */
export function MyResults({
  t,
  room,
  meId,
  playedId,
  votesClose,
}: {
  t: Taki;
  room: RoomView;
  meId: string;
  playedId: string;
  votesClose: number;
}) {
  const now = useNow(250) + t.clockOffset;
  const send = t.client.send.bind(t.client);
  const h = room.history.find((x) => x.id === playedId);
  const [nope, setNope] = useState(false);
  if (!h) return null;
  const singer = h.singers.includes(meId);
  const voting = now < votesClose;
  if (!singer) {
    if (voting && room.settings.scoring !== "voice")
      return (
        <div className="col">
          <VoteCard room={room} singers={h.singers} meId={meId} send={send} />
          <SkipBreak send={send} />
        </div>
      );
    return (
      <div className="col">
        <div className="card col" style={{ textAlign: "center" }}>
          <b style={{ fontSize: 22 }}>¡Mira la TV!</b>
          <span className="soft">Resultados de «{h.song.title}»</span>
        </div>
        <SkipBreak send={send} />
      </div>
    );
  }
  const mine = h.scores.find((s) => s.player === meId);
  const myVotes = t.myVotes && t.myVotes.title === h.song.title ? t.myVotes : null;
  return (
    <div className="col" data-testid="my-results">
      <span className="eyebrow muted">Terminaste · {h.song.title}</span>
      <h1 style={{ margin: 0 }}>{voting ? "Esperando los votos…" : "Tus dos calificaciones"}</h1>
      {voting ? (
        <div className="card col" style={{ alignItems: "center" }}>
          <VoteStars voted={room.voted.length} total={room.players.filter((p) => p.connected && !h.singers.includes(p.id)).length} />
          <b style={{ fontSize: 48 }}>{Math.ceil((votesClose - now) / 1000)}</b>
          <span className="soft">El público está votando en secreto</span>
        </div>
      ) : (
        <div className="two-scores">
          <div className="card col">
            <span className="eyebrow muted">Tu voz</span>
            <b className="big-num">{mine?.voice ? fmtPoints(mine.voice.points) : "—"}</b>
            <span className="muted" style={{ fontSize: 13 }}>
              {mine?.voice ? `Afinación ${mine.voice.tuning}% · ritmo ${mine.voice.rhythm}%` : "Sin micrófono esta vez"}
            </span>
          </div>
          <div className="card col">
            <span className="eyebrow muted">Público</span>
            <b className="big-num">{mine?.public != null ? `${fmtStars(mine.public)}★` : "—"}</b>
            <span className="muted" style={{ fontSize: 13 }}>
              {mine?.votes ? `${mine.votes} ${mine.votes === 1 ? "voto secreto" : "votos secretos"}` : "Nadie votó"}
            </span>
          </div>
        </div>
      )}
      {mine?.bestMoment && <span className="chip">Mejor momento: {mine.bestMoment}</span>}
      {!voting && songSpec(room, h, meId) && <ShareResult spec={songSpec(room, h, meId)!} />}
      {myVotes && (
        <section className="card col">
          <b>Quién votó por ti</b>
          {myVotes.votes.map((v) => (
            <div className="row" key={v.voter}>
              <Avatar name={nameOf(room, v.voter)} color={playerOf(room, v.voter)?.color} size={30} />
              <span className="grow">{nameOf(room, v.voter)}</span>
              <Stars n={v.stars} size={18} />
            </div>
          ))}
        </section>
      )}
      {!voting && !!mine?.votes && !nope && !myVotes && (
        <section className="card col">
          <h2 style={{ margin: 0 }}>¿Quieres saber quién votó por ti?</h2>
          <button className="btn btn-primary" onClick={() => send({ type: "reveal", mode: "tv" })} data-testid="reveal-tv">
            Revelar en la TV
          </button>
          <button className="btn" onClick={() => send({ type: "reveal", mode: "me" })}>
            Ver solo yo
          </button>
          <button className="btn btn-ghost" onClick={() => setNope(true)}>
            Mejor no saber
          </button>
        </section>
      )}
      <SkipBreak send={send} />
    </div>
  );
}

/** «Omitir»: cualquiera de la sala salta los resultados (o la revelación) y
 *  sigue la próxima canción. Los votos que ya llegaron cuentan igual. */
export function SkipBreak({ send }: { send: Send }) {
  return (
    <button type="button" className="btn skip-break" data-testid="skip-break" onClick={() => send({ type: "skip" })}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <path d="M5 5v14l9-7zM14 5v14l9-7z" />
      </svg>
      Omitir y seguir
    </button>
  );
}

const HINTS: Record<string, string> = {
  silent: "Te escucho",
  up: "Sube un poco",
  down: "Baja un poco",
  good: "¡Bien!",
  perfect: "¡Perfecto!",
};

/** Corrige a mano el desfase de la letra de lo que suena (queda guardado para esa canción). */
export function LyricsNudge({ t, songId }: { t: Taki; songId: string }) {
  const shift = t.lyricsShift?.songId === songId ? t.lyricsShift.offsetMs : null;
  const nudge = (deltaMs: number) => t.client.send({ type: "nudgeLyrics", deltaMs });
  return (
    <div className="col" style={{ gap: 6 }} data-testid="lyrics-nudge">
      <span className="muted" style={{ fontSize: 13 }}>
        ¿La letra no va con la música?
        {shift != null && ` · corrida ${shift > 0 ? "+" : ""}${(shift / 1000).toLocaleString("es", { maximumFractionDigits: 2 })} s`}
      </span>
      <div className="row">
        <button className="btn btn-sm grow" onClick={() => nudge(-250)}>
          La letra va tarde
        </button>
        <button className="btn btn-sm grow" onClick={() => nudge(250)}>
          La letra va antes
        </button>
      </div>
    </div>
  );
}

/** Cantando con el micrófono del celular: puntaje, combo, guía de tono y la letra al ritmo. */
export function MicScreen({ t, room, item, meId, paused }: { t: Taki; room: RoomView; item: QueueItem; meId: string; paused: boolean }) {
  const send = t.client.send.bind(t.client);
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [vocals, setVocals] = useState(false);
  const [parts, setParts] = useState<number[]>([]);
  const [track, setTrack] = useState<RefTrack | null>(null);
  useNow(50);
  useEffect(() => {
    getJson<{ lyrics: LyricLine[]; vocalsUrl?: string | null; parts?: number[] }>(`/api/songs/${item.song.id}`)
      .then((d) => {
        setLines(d.lyrics);
        setVocals(!!d.vocalsUrl);
        setParts(d.parts ?? []);
      })
      .catch(() => {});
  }, [item.song.id, t.lyricsShift?.songId === item.song.id && t.lyricsShift.at]);
  useEffect(() => {
    getJson<RefTrack>(`/api/songs/${item.song.id}/melody`)
      .then(setTrack)
      .catch(() => {});
  }, [item.song.id]);
  const pos = room.position;
  const songMs = () => (pos ? pos.posMs + (paused ? 0 : Date.now() + t.clockOffset - pos.at) : null);
  const scoring = room.settings.scoring !== "public";
  // En equipos se canta con el celular en la boca: la calibración filtra la voz de al lado.
  const calib = useMemo(() => (room.teams ? loadCalib() : null), [!!room.teams]);
  // Dúo en modo libre: solo cuenta tu voz en tus líneas (y en las de los dos).
  // En la batalla cantan los dos todo; en equipos manda el relevo.
  const byTurns = !room.teams && !item.battle && item.singers.length > 1;
  const mic = useMic(
    scoring && !paused,
    songMs,
    (frames) => {
      const mine = byTurns ? frames.filter((f) => isMineAt(f.tMs)) : frames;
      if (mine.length) send({ type: "voice", frames: mine });
    },
    calib,
  );
  const live = t.voice[meId];
  const ms = songMs() ?? 0;
  const me = room.players.find((p) => p.id === meId);
  const meList = useMemo(() => (me ? [me] : []), [me]);
  const sung = useSungTrail(t.voice, meList, ms);
  const synced = lines.length > 0 && lines.some((l) => l.tMs > 0);
  const idx = synced ? lines.findLastIndex((l) => l.tMs <= ms) : -1;
  const n = item.singers.length;
  const myIdx = item.singers.indexOf(meId);
  // En equipos por relevo, cada frase es de un equipo (el coro final, de todos).
  const round = room.teams ? currentRound(room.teams) : null;
  const relay = !!round?.relay && round.itemId === item.id;
  const whoAt = (i: number): Who => {
    if (!relay) return whoSings(item, parts, i);
    const k = relayTeamAt(round, i);
    const s = k >= 0 ? round!.singers[k] : null;
    return s ? [item.singers.indexOf(s)] : item.singers.map((_, j) => j);
  };
  const who = whoAt(idx);
  const nextWho = whoAt(idx + 1);
  const mineNow = n < 2 || who.includes(myIdx);
  /** ¿La línea que suena en `tMs` es tuya? (Antes de la primera línea, de nadie.) */
  function isMineAt(tMs: number) {
    const i = lines.findLastIndex((l) => l.tMs <= tMs);
    return i >= 0 && whoAt(i).includes(myIdx);
  }
  // Tu próxima línea, para la cuenta de «Espera tu turno».
  const myNext = useMemo(() => {
    for (let j = idx + 1; j < lines.length; j++) if (whoAt(j).includes(myIdx)) return j;
    return -1;
  }, [idx, lines, myIdx, parts, item]);
  const waitS = myNext >= 0 ? Math.max(0, Math.ceil((lines[myNext].tMs - ms) / 1000)) : null;
  const myRole = roleName(item, myIdx);
  const secure = t.info?.secureJoinUrl && t.me ? `${t.info.secureJoinUrl}&t=${encodeURIComponent(t.me.token)}` : null;
  const lineFor = useMemo(() => {
    if (n < 2) return null;
    const names = (w: Who) =>
      w.length === n ? (n > 2 ? "todos" : "juntos") : w.map((i) => (i === myIdx ? "tú" : nameOf(room, item.singers[i]))).join(" y ");
    return `Ahora: ${names(who)} · después ${names(nextWho)}`;
  }, [n, who.join(), nextWho.join(), myIdx, room, item.singers]);
  const hearing = mic.state === "on" && mic.level > 0.08;
  // La línea se pinta del color de quien la canta (en dúo puede ser la otra persona).
  const colorOfIdx = (i: number) => room.players.find((p) => p.id === item.singers[i])?.color;
  const partColor = mineNow ? "var(--me)" : (colorOfIdx(who[0] ?? 0) ?? "var(--ink-soft)");
  const hint = live && Date.now() - live.at < 1500 ? live.hint : "silent";
  const [fixLyrics, setFixLyrics] = useState(false);
  // Volumen en barras (diseño v2): se encienden de izquierda a derecha.
  const bars = 16;
  const lit = Math.round(Math.min(1, mic.level) * bars);
  const volLabel = mic.level < 0.08 ? "Muy bajo" : mic.level > 0.85 ? "Muy alto" : "Bien";
  return (
    <div className="col mic" data-testid="mic">
      <header className="mic-bar">
        <span className="live-pill">
          <i aria-hidden="true" />
          {paused ? "En pausa" : "Estás cantando"}
        </span>
        <span className="muted ellipsis" style={{ fontSize: 14 }}>
          {item.song.title} · {fmtClock(ms)}
        </span>
      </header>
      <SongControls room={room} songId={item.song.id} paused={paused} send={send} onLyrics={() => setFixLyrics(true)} />
      {myRole && (
        <span className="muted" style={{ fontSize: 13, textAlign: "center" }}>
          Tu voz: {myRole}
        </span>
      )}

      {scoring && (
        <div className="mic-score">
          <b className="big-num" data-testid="my-voice">
            {live ? fmtPoints(live.points) : "0"}
          </b>
          {live && live.combo > 1 && (
            <span className="combo">
              <span className="x">×{live.combo}</span>
              <small>combo</small>
            </span>
          )}
        </div>
      )}

      {!scoring && (
        // Sin esto, con «Solo público» la pantalla queda sin micrófono ni puntaje y
        // parece que algo se dañó (pasó en una noche: se eligió sin querer).
        <div className="card col mic-off" role="status" data-testid="mic-off">
          <b>Esta noche cuenta solo el público</b>
          <span className="soft">El micrófono está apagado: canta tranquilo y que la sala vote.</span>
          {room.hostId === meId && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => send({ type: "configure", settings: { ...room.settings, scoring: "voicePublic" } })}
              data-testid="mic-turn-on"
            >
              Contar también la voz
            </button>
          )}
        </div>
      )}
      {scoring && mic.state === "on" && mic.far && (
        <div className="card" role="status" data-testid="mic-far" style={{ textAlign: "center", fontWeight: 700 }}>
          Acerca el celular a tu boca, como un micrófono
        </div>
      )}
      {scoring && mic.state === "on" && (
        <>
          <div className={`mic-orb ${hearing ? "on" : ""}`}>
            <span className="ring2" aria-hidden="true" />
            <span className="ring" aria-hidden="true" />
            <span className="core">
              <svg
                width="42"
                height="42"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
              </svg>
            </span>
          </div>
          <div className="mic-status" aria-live="polite">
            {hearing ? "Te escucho" : "Canta…"}
          </div>

          <section className="mic-guide glass" aria-label="Tu guía de tono">
            <div className="grow" style={{ minWidth: 0 }}>
              {track && (
                <PitchLane
                  track={track}
                  t={ms}
                  lines={lines}
                  singers={meList}
                  whoAt={(i) => (whoAt(i).includes(myIdx) ? [0] : [])}
                  sung={sung.current}
                  colorOf={(w) => (w.length ? (me?.color ?? "") : (colorOfIdx(who.find((i) => i !== myIdx) ?? 0) ?? ""))}
                  win={4000}
                  className="mic-lane"
                />
              )}
            </div>
            <div className={`mic-hint ${hint}`} aria-live="polite">
              <HintIcon hint={hint} />
              <span>
                {hint === "silent" ? "Tu tono" : HINTS[hint]}
                {hint !== "silent" && live && live.gained > 0 && ` +${live.gained}`}
              </span>
            </div>
          </section>

          <section className="mic-volume glass" aria-label="Volumen">
            <span className="muted" style={{ fontSize: 13, width: 62 }}>
              Volumen
            </span>
            <div className="vol-bars grow" aria-hidden="true">
              {Array.from({ length: bars }, (_, k) => (
                <i key={k} className={k < lit ? "on" : ""} style={{ height: `${6 + Math.sin((k / (bars - 1)) * Math.PI) * 20}px` }} />
              ))}
            </div>
            <b className={`vol-label ${volLabel === "Bien" ? "ok" : ""}`}>{volLabel}</b>
          </section>
        </>
      )}
      {scoring && mic.state === "asking" && <div className="card muted">Dale permiso al micrófono para que cuente tu voz…</div>}
      {scoring && mic.state === "denied" && (
        <div className="card col">
          <b>No hay permiso para el micrófono</b>
          <span className="soft">
            Puedes cantar igual: solo cuenta el voto del público. Para el puntaje de voz, permite el micrófono en el navegador.
          </span>
        </div>
      )}
      {scoring && mic.state === "insecure" && (
        <div className="card col">
          <b>Para el puntaje de voz, abre el modo micrófono</b>
          <span className="soft">
            El navegador solo deja usar el micrófono en una conexión segura. Si dice «La conexión no es privada», toca «Avanzado» →
            «Continuar».
          </span>
          {secure ? (
            <a className="btn btn-primary" href={secure} onClick={() => log("info", "Abriendo el modo micrófono (HTTPS)")}>
              Abrir con micrófono
            </a>
          ) : (
            <span className="muted">Esta compu no pudo abrir la conexión segura: mira el Doctor en la TV.</span>
          )}
        </div>
      )}
      {byTurns && synced && !mineNow ? (
        // Dúo libre: si la línea no es tuya, no se muestra la letra sino cuánto falta.
        <section className="mic-lyrics glass mic-wait" aria-label="Letra" data-testid="mic-wait-turn">
          <p className="now">Espera tu turno</p>
          {waitS != null ? (
            <>
              <b className="mic-wait-n" style={{ color: "var(--me)" }} data-testid="mic-wait-seconds">
                {waitS}
              </b>
              <p className="next">{waitS <= 3 ? lines[myNext]?.text : `Ahora canta ${nameOf(room, item.singers[who[0] ?? 0])}`}</p>
            </>
          ) : (
            <p className="next">Ya cantaste tus líneas</p>
          )}
        </section>
      ) : relay && idx >= 0 && !mineNow ? (
        // Relevo por frases: si no es tu frase, no se muestra la letra (confunde) sino de quién es.
        <section className="mic-lyrics glass" aria-label="Letra" data-testid="mic-not-your-turn">
          <p className="now" style={{ color: partColor }}>
            Ahora canta {nameOf(room, item.singers[who[0] ?? 0])}
          </p>
          <p className="next">{nextWho.includes(myIdx) ? `Sigues tú: ${lines[idx + 1]?.text ?? ""}` : "Espera tu frase"}</p>
        </section>
      ) : (
        <section className={`mic-lyrics glass ${mineNow ? "mine" : ""}`} aria-label="Letra">
          <p className="now" data-testid="mic-lyric" style={{ "--lc": partColor } as CSSProperties}>
            {idx < 0 ? (
              "♪ ♪ ♪"
            ) : lines[idx]?.text ? (
              <Wipe text={lines[idx].text} progress={lineProgress(lines, idx, ms, vocals ? track : null)} />
            ) : (
              "♪"
            )}
          </p>
          <p className="next">{lines[idx + 1]?.text ?? ""}</p>
          {lineFor && (
            <span className="muted" style={{ fontSize: 13 }}>
              {lineFor}
            </span>
          )}
        </section>
      )}

      <div className="grow" />
      {fixLyrics && (
        <div className="sheet-bg" onClick={() => setFixLyrics(false)}>
          <section className="sheet" role="dialog" aria-label="Ajustar la letra" onClick={(e) => e.stopPropagation()}>
            <b style={{ fontSize: 20 }}>Ajustar la letra</b>
            <LyricsNudge t={t} songId={item.song.id} />
            <button className="btn" onClick={() => setFixLyrics(false)}>
              Listo
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

/** «1:12» desde milisegundos. */
const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** La flecha (o el visto) de la guía de tono. */
function HintIcon({ hint }: { hint: string }) {
  const d =
    hint === "up"
      ? "M12 19V5M6 11l6-6 6 6"
      : hint === "down"
        ? "M12 5v14M6 13l6 6 6-6"
        : hint === "good" || hint === "perfect"
          ? "M5 12l5 5 9-10"
          : "M3 12h3l3-7 4 14 3-7h5";
  return (
    <svg
      aria-hidden="true"
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

type AwardsPhase = Extract<Phase, { phase: "awards" }>;

/** Los Premios en el celular: votar por la categoría y, si ganaste, revelar quién votó. */
export function AwardsScreen({
  room,
  phase,
  meId,
  send,
  isHost,
}: {
  room: RoomView;
  phase: AwardsPhase;
  meId: string;
  send: Send;
  isHost: boolean;
}) {
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => setPick(null), [phase.category]);
  const voted = room.voted.includes(meId);
  const winner = phase.stage === "winner" ? phase.given[phase.given.length - 1]?.winner : null;
  const iWon = !!winner?.players.includes(meId);
  return (
    <div className="col" data-testid="awards-vote" style={{ "--accent": "var(--gold)" } as CSSProperties}>
      <span className="eyebrow">
        Los premios de la noche · {phase.index} de {phase.total}
      </span>
      <h1 style={{ margin: 0 }}>{AWARD_LABEL[phase.category]}</h1>
      {phase.stage === "voting" ? (
        <>
          <span className="soft">
            {voted ? "Ya votaste. Puedes cambiarlo mientras dure la votación." : "¿Quién se lo merece? Toca para votar."}
          </span>
          <div className="col" style={{ gap: 8 }}>
            {phase.nominees.map((n) => {
              const me = n.players.includes(meId);
              return (
                <button
                  key={n.key}
                  type="button"
                  className={`nominee-btn ${pick === n.key ? "on" : ""}`}
                  disabled={me}
                  onClick={() => {
                    setPick(n.key);
                    buzz();
                    send({ type: "awardVote", nominee: n.key });
                  }}
                >
                  <span className="row" style={{ gap: 0 }}>
                    {n.players.map((id, i) => (
                      <span key={id} style={{ marginLeft: i ? -10 : 0 }}>
                        <Avatar name={nameOf(room, id)} color={playerOf(room, id)?.color} size={40} />
                      </span>
                    ))}
                  </span>
                  <b className="grow" style={{ textAlign: "left" }}>
                    {namesOf(room, n.players)}
                  </b>
                  {me ? <span className="muted">tú</span> : pick === n.key ? <span style={{ color: "var(--gold)" }}>✓ Tu voto</span> : null}
                </button>
              );
            })}
            {phase.nominees.length === 0 && <span className="muted">No hay nominados en esta categoría.</span>}
          </div>
          <button
            type="button"
            className={`btn btn-ghost ${pick === "" ? "on" : ""}`}
            onClick={() => {
              setPick("");
              buzz();
              send({ type: "awardSkip" });
            }}
            data-testid="award-skip"
          >
            {pick === "" ? "✓ No votaste en esta" : "No votar"}
          </button>
        </>
      ) : iWon ? (
        <section className="card col" style={{ alignItems: "center", textAlign: "center" }}>
          <b style={{ fontSize: 26, color: "var(--gold)" }}>¡Ganaste!</b>
          <span className="soft">¿Quieres saber quién votó por ti?</span>
          <button className="btn btn-primary" onClick={() => send({ type: "reveal", mode: "tv" })}>
            Revelar en la TV
          </button>
          <button className="btn" onClick={() => send({ type: "reveal", mode: "me" })}>
            Ver solo yo
          </button>
        </section>
      ) : (
        <div className="card col" style={{ textAlign: "center" }}>
          <b style={{ fontSize: 20 }}>{winner ? `Ganó ${namesOf(room, winner.players)}` : "Nadie votó en esta categoría"}</b>
          <span className="soft">¡Mira la TV!</span>
        </div>
      )}
      {isHost && (
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {phase.stage === "voting" && (
            <button className="btn btn-ghost" onClick={() => send({ type: "skipAward" })} data-testid="skip-award">
              Saltar votación
            </button>
          )}
          <button
            className="btn btn-ghost"
            onClick={async () =>
              (await ask("¿Terminar la noche?", { detail: "Se vacía la cola y salen los resultados.", ok: "Terminar", danger: true })) &&
              send({ type: "endNight" })
            }
            data-testid="end-night"
          >
            Terminar la noche
          </button>
        </div>
      )}
    </div>
  );
}
