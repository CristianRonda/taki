// 7 · La ronda (canvas «TV-Ronda»): entra la carátula grande con el fondo
// borroso, sube al lugar de la canción y queda la letra, el podio en vivo con
// la guía de tono chiquita y los turnos. Suena la canción (o el pedazo de 1:30).
// Mientras se canta, el podio suma solo la voz; el público se suma después.
import type { LyricLine, Player, RefTrack, RoomView, Round, Song, TeamGame, VoiceLive } from "@taki/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import { getJson } from "../../lib/api";
import { log } from "../../lib/logger";
import { initial, lengthOf, relayTeamAt, teamColor } from "../../lib/teams";
import type { Taki } from "../../lib/useTaki";
import { fmtTime } from "../../ui/common";
import { ReactionFx } from "../ReactionFx";
import { lineProgress, useSungTrail } from "../TvSing";
import { INK, MUTED, ON, PINK, SOFT, ca, easing, soundKit, sx, wa } from "./anim";
import { Board } from "./Board";

type SongData = { song: Song; lyrics: LyricLine[]; audioUrl: string; instrumentalUrl: string | null; vocalsUrl?: string | null };
type Phase = "upNext" | "playing" | "results";

/** La entrada se queda en la carátula grande hasta que alguien dice «¡Estoy listo!». */
const HOLD = 1.6;
const INTRO = 3;

type TeamLive = { k: number; name: string; color: string; singer: Player | null; base: number; live: VoiceLive | null; round: number };

/** Puestos con desempate por el puesto anterior, para que nadie parpadee al empatar. */
function useRanks(scores: number[], now: number) {
  const st = useRef<{ rank: number[]; hist: { t: number; rank: number }[][] } | null>(null);
  if (!st.current || st.current.rank.length !== scores.length) {
    const o = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
    const rank: number[] = [];
    o.forEach((i, p) => (rank[i] = p));
    st.current = { rank, hist: rank.map((r) => [{ t: -1, rank: r }]) };
  }
  const prev = st.current.rank;
  const o = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || prev[a] - prev[b]);
  const rk: number[] = [];
  o.forEach((i, p) => (rk[i] = p));
  const climbed: number[] = [];
  rk.forEach((r, i) => {
    if (r !== prev[i]) {
      st.current!.hist[i].push({ t: now, rank: r });
      if (r < prev[i]) climbed.push(r);
    }
  });
  st.current.rank = rk;
  return { hist: st.current.hist, climbed };
}

export function TvRound({
  t: taki,
  room,
  game,
  round,
  itemId,
  phase,
  paused,
}: {
  t: Taki;
  room: RoomView;
  game: TeamGame;
  round: Round;
  itemId: string;
  phase: Phase;
  paused: boolean;
}) {
  const [data, setData] = useState<SongData | null>(null);
  const [track, setTrack] = useState<RefTrack | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const guide = useRef<HTMLAudioElement>(null);
  const ended = useRef(false);
  const song = round.song;

  useEffect(() => {
    getJson<SongData>(`/api/songs/${song.id}`)
      .then(setData)
      .catch((e) => {
        log("error", "TV equipos: no se pudo cargar la canción", { error: String(e) });
        setErr("No se pudo cargar esta canción");
      });
    getJson<RefTrack>(`/api/songs/${song.id}/melody`)
      .then(setTrack)
      .catch(() => log("info", "Sin melodía de referencia: la guía de tono no se muestra"));
  }, [song.id]);

  // ---------- reloj de la animación ----------
  const mounted = useRef(performance.now());
  const playStart = useRef<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setNow(performance.now());
      const a = audio.current;
      if (a) setPos(a.currentTime * 1000);
      const g = guide.current;
      if (a && g && !g.paused && Math.abs(g.currentTime - a.currentTime) > 0.15) g.currentTime = a.currentTime;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (phase !== "upNext" && playStart.current == null) playStart.current = performance.now();
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t = reduced
    ? phase === "upNext"
      ? HOLD
      : INTRO + 1
    : playStart.current == null
      ? Math.min(HOLD, (now - mounted.current) / 1000)
      : Math.max(HOLD, Math.min((playStart.current - mounted.current) / 1000, HOLD)) + (now - playStart.current) / 1000;

  // Sonidos de la entrada: golpe al aparecer la carátula y «plac» al llegar arriba.
  const ac = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (reduced) return;
    const AC = window.AudioContext;
    if (!AC) return;
    try {
      const ctx = (ac.current = new AC());
      const k = soundKit(ctx, ctx.currentTime + 0.05);
      k.riser(0, 0.2, 0.3);
      k.kick(0.2, 1.1);
      k.clap(0.2, 0.8);
      k.boom(0.2, 0.5);
      k.stab(0.2, 164.8, 0.3, 0.9);
      k.kick(0.7, 0.4);
      k.kick(1.2, 0.4);
      k.hat(0.95);
      k.hat(1.45);
    } catch {
      ac.current = null;
    }
    return () => {
      const c = ac.current;
      if (c) setTimeout(() => void c.close(), 2500);
    };
  }, []);
  const flew = useRef(false);
  useEffect(() => {
    if (phase === "upNext" || flew.current || reduced) return;
    flew.current = true;
    const ctx = ac.current;
    if (!ctx) return;
    const k = soundKit(ctx, ctx.currentTime + 0.05 - (HOLD + 0.25));
    k.whoosh(1.85, 0.4, 0.45);
    k.kick(2.3, 0.9);
    k.clap(2.3, 0.6);
    k.tick(2.32, 2200, 0.3);
    k.bell(2.4);
  }, [phase]);

  // ---------- audio de la canción ----------
  const clip = round.clip;
  const startMs = clip?.[0] ?? 0;
  const endMs = clip?.[1] ?? (data ? data.song.durationS * 1000 : 0);
  const playing = phase === "playing" && t >= INTRO - 0.6;
  useEffect(() => {
    const a = audio.current;
    if (!a || !data) return;
    if (playing && !paused) {
      if (a.currentTime * 1000 < startMs - 500) a.currentTime = startMs / 1000;
      a.play().catch((e) => {
        log("warn", "El navegador no dejó reproducir el audio", { error: String(e) });
        setErr("Toca la pantalla para que suene la música");
      });
    } else a.pause();
  }, [playing, paused, data, startMs]);
  const guideVol = room.guide === "high" ? 0.55 : room.guide === "low" ? 0.18 : 0;
  useEffect(() => {
    const g = guide.current;
    if (!g) return;
    g.volume = guideVol;
    if (guideVol === 0 || paused || !playing) g.pause();
    else if (audio.current && !audio.current.paused) {
      g.currentTime = audio.current.currentTime;
      g.play().catch(() => {});
    }
  }, [guideVol, paused, playing, data]);
  useEffect(() => {
    const id = setInterval(() => {
      const a = audio.current;
      if (a && !a.paused) taki.client.send({ type: "position", itemId, posMs: Math.round(a.currentTime * 1000) });
    }, 1500);
    return () => clearInterval(id);
  }, [itemId]);
  const finish = () => {
    if (ended.current) return;
    ended.current = true;
    taki.client.send({ type: "songEnded", itemId });
  };
  // El pedazo de 1:30: la TV también avisa al llegar al final (el servidor corta igual).
  useEffect(() => {
    if (clip && phase === "playing" && pos >= clip[1]) {
      audio.current?.pause();
      finish();
    }
  }, [pos >= (clip?.[1] ?? Infinity)]);
  useEffect(() => {
    if (phase === "results") {
      audio.current?.pause();
      guide.current?.pause();
    }
  }, [phase]);

  // ---------- equipos y puntajes ----------
  const teams: TeamLive[] = game.teams
    .map((tm, k) => {
      const sid = round.singers[k];
      const singer = sid ? (room.players.find((p) => p.id === sid) ?? null) : null;
      const base = game.rounds
        .filter((r, i) => i !== game.current && !r.tiebreak)
        .reduce((a, r) => a + (r.scores.find((s) => s.team === k)?.points ?? 0), 0);
      const live = sid ? (taki.voice[sid] ?? null) : null;
      const done = round.scores.find((s) => s.team === k);
      const roundPts = done ? done.points : Math.round(((live?.score ?? 0) / 10000) * (round.tiebreak ? 100 : 70));
      return { k, name: tm.name, color: teamColor(k), singer, base, live, round: roundPts };
    })
    .filter((x) => !!x.singer);
  const N = teams.length;
  const sc = teams.map((x) => (round.tiebreak ? x.round : x.base + x.round));
  const { hist, climbed } = useRanks(sc, t);
  // Alguien sube de puesto: dos notas hacia arriba; si llega al primero, un «plac» chiquito.
  useEffect(() => {
    const ctx = ac.current;
    if (!ctx || !climbed.length || t < INTRO) return;
    const k = soundKit(ctx, ctx.currentTime + 0.02);
    k.tick(0, 660, 0.3);
    k.tick(0.08, 990, 0.3);
    if (climbed.includes(0)) {
      k.kick(0, 0.6);
      k.clap(0, 0.5);
      k.stab(0, 196, 0.18, 0.5);
    }
  }, [climbed.join(",")]);

  // ---------- letra ----------
  const lines = data?.lyrics ?? [];
  const synced = !!data?.song.syncedLyrics;
  const idx = synced ? lines.findLastIndex((l) => l.tMs <= pos) : -1;
  const cur = lines[idx];
  const next = lines[idx + 1];
  const prog = lineProgress(lines, idx, pos, data?.vocalsUrl ? track : null);
  const lineTeam = relayTeamAt(round, idx);
  const over = phase === "results";
  const recent = (v: (VoiceLive & { at?: number }) | null) =>
    !!v && Date.now() - ((v as { at?: number }).at ?? 0) < 1200 && v.hint !== "silent";
  const singingK = (k: number) => (over || t < INTRO ? false : round.relay ? lineTeam === k || lineTeam === -1 : true);

  const { eo, lerp, sp, pr } = easing(t);
  const ORDER = ({ 1: [1], 2: [1, 2], 3: [2, 1, 3], 4: [2, 1, 3, 4] } as Record<number, number[]>)[Math.max(1, N)];
  const HS = [150, 112, 82, 60];
  const W = 104,
    GAP = 10,
    x0 = (380 - (N * W + (N - 1) * GAP)) / 2,
    bottom = 522;
  const slotX = (rank: number) => x0 + ORDER.indexOf(rank + 1) * (W + GAP);

  const tokens = teams.map((tm, i) => {
    const hs = hist[i];
    let c = 0;
    for (let k = 0; k < hs.length; k++) if (hs[k].t <= t) c = k;
    const a = c > 0 ? hs[c - 1].rank : hs[c].rank,
      b = hs[c].rank,
      p = c > 0 && !reduced ? Math.min(1, (t - hs[c].t) / 0.55) : 1;
    const x = lerp(slotX(a), slotX(b), eo(p)),
      y = lerp(bottom - HS[a], bottom - HS[b], eo(p)) - Math.sin(Math.PI * p) * 46 - 132;
    const singing = singingK(tm.k);
    const bump = c > 0 && b === 0 ? 1 + 0.12 * Math.exp(-6 * (t - hs[c].t)) : 1;
    const pulse = singing && recent(tm.live) && !reduced ? 1 + 0.06 * Math.sin(t * Math.PI * 2) : 1;
    const done = round.scores.find((s) => s.team === tm.k);
    const avg = done?.tuning ?? tm.live?.tuning ?? null;
    return {
      key: tm.k,
      sid: tm.singer!.id,
      acc: avg == null ? "por cantar" : avg + "%",
      accStyle: `font-size:${avg == null ? 11 : 13}px;font-weight:700;font-variant-numeric:tabular-nums;color:${avg == null ? MUTED : INK}`,
      ring:
        `width:54px;height:54px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:conic-gradient(${tm.color} ${avg ?? 0}%,${wa(0.14)} 0)` +
        (singing ? `;box-shadow:0 0 0 3px var(--atmo-deep),0 0 0 5px ${INK}` : ""),
      pts: sc[i],
      color: tm.color,
      i: initial(tm.singer!.name),
      name: singing ? tm.name + " · canta" : tm.name,
      box: `position:absolute;left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${W}px;display:flex;flex-direction:column;align-items:center;gap:4px;transform:scale(${bump.toFixed(3)})`,
      av: `width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:17px;color:${ON};background:${tm.color};box-shadow:0 0 0 3px var(--atmo-plum-mid);transform:scale(${pulse.toFixed(3)})`,
    };
  });
  const steps = ORDER.map((place, s) => ({
    n: place,
    style: `position:absolute;box-sizing:border-box;left:${x0 + s * (W + GAP)}px;top:${bottom - HS[place - 1]}px;width:${W}px;height:${HS[place - 1]}px;border-radius:16px 16px 6px 6px;display:flex;align-items:flex-start;justify-content:center;padding-top:8px`,
  }));

  // Arriba de la letra: quién canta ahora.
  const relayTeam = teams.find((x) => x.k === lineTeam);
  const pillAv = (bg: string) =>
    `width:44px;height:44px;border-radius:50%;background:${bg};color:${ON};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px`;
  const pillBase = "height:60px;border-radius:999px;padding:0 24px 0 8px;display:flex;align-items:center;gap:12px";
  const pill = over
    ? {
        text: "Fin de la ronda · ahora vota el",
        team: round.tiebreak ? "" : "público",
        color: PINK,
        i: "✓",
        av: pillAv(PINK),
        style: pillBase,
      }
    : round.relay && relayTeam
      ? {
          text: relayTeam.singer!.name + " canta por",
          team: relayTeam.name,
          color: relayTeam.color,
          i: initial(relayTeam.singer!.name),
          av: pillAv(relayTeam.color),
          style: pillBase + `;box-shadow:inset 0 1px 0 var(--glass-hi),inset 0 0 0 2px ${relayTeam.color}`,
        }
      : {
          text: round.relay ? "¡Todos juntos!" : "Cantan todos a la vez",
          team: "",
          color: PINK,
          i: "♪",
          av: pillAv(PINK),
          style: pillBase,
        };
  if (over && round.tiebreak) pill.text = "Fin del desempate · cuenta solo la voz";

  // Entrada: la carátula grande al centro con el fondo borroso; luego se achica y sube al lugar de la canción.
  const upP = (a: number) => (1 - Math.min(sp(a), 1.05)) * 100;
  const fly = eo(pr(1.85, 2.3)),
    g = Math.min(sp(0.2), 1.08),
    land = 2.3;
  const size = lerp(340 * (0.55 + 0.45 * g), 32, fly),
    bcx = lerp(640, 46 + 16, fly),
    bcy = lerp(300, 38 + 16, fly);
  const big = `position:absolute;z-index:15;left:${(bcx - size / 2).toFixed(1)}px;top:${(bcy - size / 2).toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;border-radius:${lerp(26, 9, fly).toFixed(0)}px;overflow:hidden;box-shadow:0 30px 70px var(--shade);opacity:${t < 0.2 || t >= land ? 0 : 1}`;
  const outT = eo(pr(1.6, 1.85)) * 110;
  const bigT = (a: number, c: string) => `display:inline-block;color:${c};transform:translateY(${(upP(a) - outT).toFixed(1)}%)`;
  const bgO = t < 0.2 ? 0 : t < 2.3 ? 0.6 + 0.25 * Math.exp(-8 * (t - 0.2)) : 0.6 - 0.45 * pr(2.3, 2.8);
  const enter = (a: number) => Math.min(sp(a), 1.05);
  const chip = `position:absolute;left:40px;top:32px;height:44px;border-radius:999px;padding:0 18px 0 6px;display:flex;align-items:center;gap:10px;font-size:14px;color:${SOFT};overflow:hidden;opacity:${pr(2.2, 2.4).toFixed(2)};transform:scale(${(1 + 0.15 * Math.exp(-9 * Math.max(0, t - land)) * (t >= land ? 1 : 0)).toFixed(3)})`;
  const chipImg = `width:32px;height:32px;border-radius:9px;object-fit:cover;opacity:${t >= land ? 1 : 0}`;
  const chipText = `display:inline-block;white-space:nowrap;clip-path:inset(0 ${((1 - eo(pr(land, land + 0.4))) * 100).toFixed(1)}% 0 0)`;
  const lyricsSt = `position:absolute;left:40px;width:780px;top:150px;display:flex;flex-direction:column;align-items:center;gap:26px;text-align:center;opacity:${pr(2.35, 2.6).toFixed(2)};transform:translateY(${((1 - enter(2.35)) * 60).toFixed(1)}px)`;
  const podium = `position:absolute;left:860px;top:32px;width:380px;height:542px;box-sizing:border-box;border-radius:28px;transform:translateX(${((1 - enter(2.45)) * 460).toFixed(1)}px)`;
  const panel = `position:absolute;left:40px;right:40px;bottom:28px;border-radius:28px;padding:16px 22px;display:flex;flex-direction:column;gap:14px;transform:translateY(${((1 - enter(2.55)) * 200).toFixed(1)}px)`;

  const n = game.rounds.filter((r) => !r.tiebreak).length;
  const roundLabel = round.tiebreak ? "Desempate" : `Ronda ${(game.current ?? 0) + 1} de ${n}`;
  const total = Math.max(1, endMs - startMs);
  const u = over ? 1 : Math.max(0, Math.min(1, (pos - startMs) / total));
  const lineColor = lineTeam >= 0 ? teamColor(lineTeam) : PINK;
  const curText = idx < 0 ? "♪ ♪ ♪" : cur?.text || "♪";
  const cut = Math.round(curText.length * prog);

  const sungPlayers = useMemo(() => teams.map((x) => x.singer!), [teams.map((x) => x.singer!.id).join()]);
  const sung = useSungTrail(taki.voice, sungPlayers, pos);

  return (
    <div
      onClick={() =>
        audio.current
          ?.play()
          .then(() => setErr(null))
          .catch(() => {})
      }
    >
      <Board testId="tv-teams-round" orbLeft={300}>
        {data && (
          <>
            <audio
              ref={audio}
              src={data.instrumentalUrl ?? data.audioUrl}
              preload="auto"
              onEnded={finish}
              onError={() => {
                log("error", "No se pudo reproducir el audio", { src: data.audioUrl });
                setErr("No se pudo reproducir esta canción. Saltando…");
                setTimeout(finish, 3000);
              }}
            />
            {data.instrumentalUrl && <audio ref={guide} src={data.vocalsUrl ?? data.audioUrl} preload="auto" />}
          </>
        )}
        {song.cover && (
          <img
            alt=""
            aria-hidden="true"
            src={song.cover}
            style={sx(
              `position:absolute;inset:-60px;width:1400px;height:840px;object-fit:cover;filter:blur(40px) saturate(1.4);opacity:${bgO.toFixed(3)}`,
            )}
          />
        )}
        <div className="gs" style={sx(chip)}>
          {song.cover ? <img alt="" src={song.cover} style={sx(chipImg)} /> : <span className="ph" style={sx(chipImg)} />}
          <span style={sx(chipText)}>
            <b style={{ color: INK }}>{roundLabel}</b> · {song.title} · {song.artist}
          </span>
        </div>

        <div style={sx(lyricsSt)} data-testid="teams-lyrics">
          <div className="g" style={sx(pill.style)}>
            <span className="beat" style={sx(pill.av)}>
              {pill.i}
            </span>
            <span style={{ fontSize: 20, fontWeight: 700 }}>
              {pill.text} {pill.team && <span style={{ color: pill.color }}>{pill.team}</span>}
            </span>
          </div>
          {!over && (
            <>
              <div className="disp" style={{ fontSize: 52, lineHeight: "60px", fontWeight: 700, letterSpacing: "-.03em" }}>
                {synced ? (
                  <>
                    <span style={{ color: lineColor }}>{curText.slice(0, cut)}</span>
                    {curText.slice(cut)}
                  </>
                ) : (
                  (lines[Math.min(lines.length - 1, Math.floor(u * lines.length))]?.text ?? "¡A cantar!")
                )}
              </div>
              <div className="disp" style={{ fontSize: 30, lineHeight: "38px", fontWeight: 600, color: MUTED }}>
                {synced ? (next?.text ?? " ") : " "}
              </div>
            </>
          )}
        </div>

        <div className="g" style={sx(podium)} data-testid="teams-podium">
          <div
            style={{
              position: "absolute",
              left: 22,
              top: 20,
              right: 22,
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
            }}
          >
            <span className="lbl" style={{ color: "var(--spark)" }}>
              Podio en vivo
            </span>
            <span style={{ fontSize: 13, color: MUTED }}>{round.tiebreak ? "solo la voz" : "puntos de la noche"}</span>
          </div>
          <MiniLane
            track={track}
            pos={over ? endMs : pos}
            teams={teams}
            round={round}
            lines={lines}
            sung={sung.current}
            active={singingK}
          />
          {steps.map((s) => (
            <div key={s.n} className="gs" style={sx(s.style)}>
              <span className="disp" style={{ fontSize: 44, fontWeight: 700, color: wa(0.35) }}>
                {s.n}
              </span>
            </div>
          ))}
          {tokens.map((k) => (
            <div key={k.key} style={sx(k.box)}>
              <span style={{ height: 20, display: "flex", alignItems: "center", gap: 5 }}>
                <span style={sx(k.accStyle)}>{k.acc}</span>
              </span>
              <span
                className="disp"
                style={{ fontSize: 28, lineHeight: "32px", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: k.color }}
              >
                {k.pts}
              </span>
              <span style={sx(k.ring)}>
                <span style={sx(k.av)} data-singer={k.sid}>
                  {k.i}
                </span>
              </span>
              <span style={{ fontSize: 13, fontWeight: 700, lineHeight: "16px" }}>{k.name}</span>
            </div>
          ))}
        </div>

        <div className="g" style={sx(panel)}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 14, fontWeight: 700 }}>
            <span style={{ width: 40, fontVariantNumeric: "tabular-nums" }}>{fmtTime((u * total) / 1000)}</span>
            <span style={{ flex: 1, height: 8, borderRadius: 999, background: wa(0.12), overflow: "hidden" }}>
              <span
                style={{
                  display: "block",
                  width: `${(u * 100).toFixed(1)}%`,
                  height: "100%",
                  background: over ? PINK : lineColor,
                  borderRadius: 999,
                }}
              />
            </span>
            <span style={{ color: SOFT }}>{fmtTime(total / 1000)}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="lbl" style={{ color: MUTED, marginRight: 6 }}>
              {round.relay ? "Relevo" : "Cantan"}
            </span>
            {teams.map((tm) => {
              const done = round.scores.find((s) => s.team === tm.k);
              const singing = singingK(tm.k);
              const state = over
                ? `listo · +${tm.round}` +
                  (done?.tuning != null ? ` · ${done.tuning}% afinado` : tm.live?.tuning != null ? ` · ${tm.live.tuning}% afinado` : "")
                : t < INTRO
                  ? "se prepara"
                  : singing
                    ? `cantando · +${tm.round}`
                    : `espera · +${tm.round}`;
              return (
                <span
                  key={tm.k}
                  className="gs"
                  style={{
                    height: 44,
                    borderRadius: 999,
                    padding: "0 16px 0 6px",
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    fontSize: 14,
                    ...(singing && !over ? { boxShadow: `inset 0 0 0 2px ${tm.color}` } : { opacity: 0.75 }),
                  }}
                >
                  <span className="tm-av" style={{ width: 32, height: 32, fontSize: 12, background: tm.color }}>
                    {initial(tm.singer!.name)}
                  </span>
                  <b>{tm.singer!.name}</b>
                  <span style={{ color: SOFT }}>{state}</span>
                </span>
              );
            })}
          </div>
        </div>

        <div style={sx(big)}>
          {song.cover ? (
            <img alt={song.title} src={song.cover} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          ) : (
            <div className="ph" style={{ width: "100%", height: "100%" }} />
          )}
        </div>
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 538,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span className="mask lbl" style={{ height: 20 }}>
            <span style={sx(bigT(0.3, "var(--spark)"))}>{roundLabel}</span>
          </span>
          <span className="mask disp" style={{ height: 58, fontSize: 50, lineHeight: "58px", fontWeight: 700, letterSpacing: "-.03em" }}>
            <span style={sx(bigT(0.38, INK))}>{song.title}</span>
          </span>
          <span className="mask" style={{ height: 26, fontSize: 20, lineHeight: "26px" }}>
            <span style={sx(bigT(0.46, SOFT))}>{song.artist}</span>
          </span>
        </div>
        {phase === "upNext" && t >= HOLD - 0.2 && (
          <div
            className="rise"
            style={{ position: "absolute", left: 0, right: 0, top: 664, textAlign: "center", fontSize: 17, color: SOFT }}
          >
            {teams.map((x) => x.singer!.name).join(" · ")}: toquen <b style={{ color: INK }}>«¡Estoy listo!»</b> en su celular
            {lengthOf(game) === "piece" && !round.tiebreak ? " · un pedazo de 1:30" : ""}
          </div>
        )}
        {paused && phase === "playing" && (
          <div
            className="g"
            style={{
              position: "absolute",
              left: 440,
              top: 320,
              width: 400,
              height: 80,
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 700,
              zIndex: 20,
            }}
          >
            En pausa
          </div>
        )}
        {err && (
          <div
            className="g"
            style={{
              position: "absolute",
              left: 340,
              right: 340,
              top: 600,
              height: 52,
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 16,
              zIndex: 20,
              color: "var(--coral)",
            }}
          >
            {err}
          </div>
        )}
      </Board>
      {/* Las reacciones del público, iguales que en el modo libre: salen de cada avatar del podio. */}
      <div style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 30 }}>
        <ReactionFx events={taki.reactions} onBoo={noop} />
      </div>
    </div>
  );
}

const noop = () => {};

/** Guía de tono chiquita: la melodía pasa por la línea de «ahora» y encima va la voz de cada quien. */
function MiniLane({
  track,
  pos,
  teams,
  round,
  lines,
  sung,
  active,
}: {
  track: RefTrack | null;
  pos: number;
  teams: TeamLive[];
  round: Round;
  lines: LyricLine[];
  sung: Record<string, { t: number; cents: number | null }[]>;
  active: (k: number) => boolean;
}) {
  const LW = 340,
    LHh = 120,
    HEAD = 136,
    PXS = 113,
    top0 = 14,
    span = LHh - 40;
  const bars = useMemo(() => {
    const out: { t: number; d: number; c: number }[] = [];
    (track?.notes ?? []).forEach((n, i) => {
      const at = i * track!.stepMs;
      const last = out[out.length - 1];
      if (n == null) return;
      if (last && Math.abs(last.c - n) < 60 && last.t + last.d >= at - track!.stepMs) last.d = at + track!.stepMs - last.t;
      else out.push({ t: at, d: track!.stepMs, c: n });
    });
    return out;
  }, [track]);
  const [lo, hi] = useMemo(() => {
    const cs = bars.map((b) => b.c).sort((a, b) => a - b);
    if (!cs.length) return [5500, 7500];
    return [cs[Math.floor(cs.length * 0.03)] - 150, cs[Math.floor(cs.length * 0.97)] + 150];
  }, [bars]);
  const ny = (c: number) => top0 + (1 - (Math.min(hi, Math.max(lo, c)) - lo) / Math.max(1, hi - lo)) * span;
  const xOf = (ms: number) => HEAD + ((ms - pos) / 1000) * PXS;
  const lineAt = (ms: number) => lines.findLastIndex((l) => l.tMs <= ms);
  const colorAt = (ms: number) => {
    const k = relayTeamAt(round, lineAt(ms));
    return k >= 0 ? teamColor(k) : PINK;
  };
  const rows = [1, 2, 3, 4].map(
    (k) => `position:absolute;left:0;right:0;top:${((k * LHh) / 5).toFixed(0)}px;height:1px;background:${wa(0.06)}`,
  );
  const notes = bars
    .filter((m) => xOf(m.t + m.d) > 0 && xOf(m.t) < LW)
    .map((m) => {
      const past = m.t + m.d <= pos,
        x = xOf(m.t);
      return (
        `position:absolute;box-sizing:border-box;left:${x.toFixed(1)}px;top:${(ny(m.c) - 4).toFixed(1)}px;width:${((m.d / 1000) * PXS - 2).toFixed(1)}px;height:8px;border-radius:4px;` +
        (past ? `background:${colorAt(m.t)};opacity:.85` : `border:1.5px solid ${wa(0.45)}`)
      );
    });
  // Cada voz: su línea de los últimos segundos (la de quien canta ahora, más gruesa).
  const polylines: { key: string; pts: string; color: string; w: number; o: number }[] = [];
  let dot: { y: number; color: string } | null = null;
  let hintOf: VoiceLive | null = null;
  for (const tm of teams) {
    const arr = sung[tm.singer!.id] ?? [];
    const me = active(tm.k);
    let seg: string[] = [];
    let prevT = -Infinity;
    const flush = (i: number) => {
      if (seg.length > 1) polylines.push({ key: `${tm.k}-${i}`, pts: seg.join(" "), color: tm.color, w: me ? 3.5 : 2, o: me ? 1 : 0.5 });
      seg = [];
    };
    arr.forEach((f, i) => {
      if (f.cents == null || f.t < pos - (HEAD / PXS) * 1000 || f.t - prevT > 600) flush(i);
      prevT = f.t;
      if (f.cents == null || f.t < pos - (HEAD / PXS) * 1000) return;
      seg.push(`${xOf(f.t).toFixed(1)},${ny(f.cents).toFixed(1)}`);
    });
    flush(arr.length);
    const last = arr[arr.length - 1];
    if (me && last?.cents != null && pos - last.t < 700 && (!dot || (tm.live?.score ?? 0) > (hintOf?.score ?? 0))) {
      dot = { y: ny(last.cents), color: tm.color };
      hintOf = tm.live;
    }
  }
  const hint =
    !hintOf || hintOf.hint === "silent"
      ? ""
      : hintOf.hint === "perfect"
        ? "¡Perfecto!"
        : hintOf.hint === "good"
          ? "Bien"
          : hintOf.hint === "up"
            ? "Sube un poco"
            : "Baja un poco";
  return (
    <div
      className="gs"
      aria-label="Guía de tono"
      style={{ position: "absolute", left: 20, top: 50, width: 340, height: 120, borderRadius: 18, overflow: "hidden" }}
    >
      {rows.map((y, i) => (
        <span key={i} aria-hidden="true" style={sx(y)} />
      ))}
      {notes.map((n, i) => (
        <span key={i} aria-hidden="true" style={sx(n)} />
      ))}
      <svg aria-hidden="true" width="340" height="120" viewBox="0 0 340 120" style={{ position: "absolute", left: 0, top: 0 }}>
        {polylines.map((l) => (
          <polyline
            key={l.key}
            points={l.pts}
            fill="none"
            stroke={l.color}
            strokeWidth={l.w}
            opacity={l.o}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
      </svg>
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 135,
          top: 0,
          bottom: 0,
          width: 2,
          background: `linear-gradient(180deg,${wa(0)},${wa(0.75)},${wa(0)})`,
        }}
      />
      <span
        aria-hidden="true"
        style={sx(
          `position:absolute;left:${HEAD - 7}px;top:${dot ? (dot.y - 7).toFixed(1) : -20}px;width:14px;height:14px;border-radius:50%;background:${INK};box-shadow:0 0 0 4px ${ca(dot?.color ?? PINK, 0.33)}`,
        )}
      />
      <span
        className="disp"
        style={{
          position: "absolute",
          right: 10,
          top: 8,
          fontSize: 15,
          fontWeight: 700,
          color: hintOf?.hint === "perfect" ? "var(--lime)" : INK,
        }}
      >
        {hint}
      </span>
      <div style={{ position: "absolute", left: 10, bottom: 7, display: "flex", gap: 10 }}>
        {teams.map((tm) => (
          <span
            key={tm.k}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 11,
              fontWeight: 700,
              color: active(tm.k) ? INK : MUTED,
              opacity: active(tm.k) ? 1 : 0.6,
            }}
          >
            <i style={{ width: 8, height: 8, borderRadius: "50%", background: tm.color }} />
            {tm.singer!.name}
          </span>
        ))}
      </div>
    </div>
  );
}
