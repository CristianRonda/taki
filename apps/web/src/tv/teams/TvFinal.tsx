// 9 · El marcador entre rondas y 10 · ¿Quién ganó? (canvas «TV-Marcador» y
// «TV-Final»): tarjetas con contadores tipo tragamonedas, las carátulas de cada
// ronda que caen a la tarjeta, el marco que salta en el suspenso y la medalla.
import type { RoomView, TeamGame } from "@taki/protocol";
import { Fragment, useMemo } from "react";
import type { Taki } from "../../lib/useTaki";
import { initial, listJoin, places, playerName, teamColor, thousands, tint } from "../../lib/teams";
import { INK, ON, PINK, SOFT, ca, easing, seeded, soundKit, sx, useTimeline, wa } from "./anim";
import { Bar, Board, Chip, Head } from "./Board";
import { ShortWarning, proposedBy } from "./TvTeamsSetup";
import { FeedbackButton } from "../../ui/Feedback";

const send = (t: Taki) => t.client.send({ type: "teamsNext" });

// ---------- 9 · El marcador ----------

export function TvScoreboard({ t, room, game }: { t: Taki; room: RoomView; game: TeamGame }) {
  const cur = game.current ?? 0;
  const round = game.rounds[cur];
  const drawn = game.rounds.filter((r) => !r.tiebreak).length;
  const totals = game.teams.map((_, k) =>
    game.rounds.filter((r) => !r.tiebreak).reduce((a, r) => a + (r.scores.find((s) => s.team === k)?.points ?? 0), 0),
  );
  const played = Math.max(1, game.rounds.filter((r) => !r.tiebreak && r.scores.length).length);
  const order = game.teams.map((_, k) => k).sort((a, b) => totals[b] - totals[a] || a - b);
  const pos = places(totals);
  const best = round?.scores.filter((s) => s.voice != null).sort((a, b) => (b.voice ?? 0) - (a.voice ?? 0))[0];
  const next = game.rounds[cur + 1];
  const leaders = totals.filter((x) => x === Math.max(...totals)).length;
  const tiebreakDone = game.rounds.some((r) => r.tiebreak);
  const lastRound = !next;
  const tied = lastRound && leaders > 1 && !tiebreakDone;
  return (
    <Board testId="tv-teams-scoreboard">
      <Head
        label={round?.tiebreak ? "Terminó el desempate" : `Terminó la ronda ${cur + 1} de ${drawn}`}
        title="El marcador"
        right={<Chip>{round?.tiebreak ? "Desempate: solo la voz" : "70 % voz · 30 % público"}</Chip>}
      />
      <div
        style={{
          position: "absolute",
          left: 48,
          width: 760,
          top: 160,
          display: "flex",
          flexDirection: "column",
          gap: game.teams.length > 3 ? 10 : 14,
        }}
      >
        {order.map((k, i) => {
          const color = teamColor(k);
          const sc = round?.scores.find((s) => s.team === k);
          const pts = round?.tiebreak ? (sc?.points ?? 0) : totals[k];
          const width = round?.tiebreak ? pts : Math.min(100, (totals[k] / (played * 100)) * 100);
          return (
            <div
              key={k}
              className="g rise"
              style={{
                borderRadius: 24,
                padding: game.teams.length > 3 ? "14px 22px" : "18px 22px",
                display: "flex",
                alignItems: "center",
                gap: 16,
                animationDelay: `${i * 0.12}s`,
                ...(i === 0
                  ? { boxShadow: `inset 0 1px 0 var(--glass-hi),inset 0 0 0 2px ${tint(color, 53)},0 0 40px ${tint(color, 20)}` }
                  : {}),
              }}
            >
              <span className="disp" style={{ width: 36, fontSize: 34, fontWeight: 700, color: SOFT }}>
                {pos[k]}
              </span>
              <span style={{ width: 120, display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  style={{ width: 14, height: 14, borderRadius: "50%", background: color, boxShadow: `0 0 14px ${color}`, flex: "none" }}
                />
                <span className="disp tm-ell" style={{ fontSize: 26, fontWeight: 700, color }}>
                  {game.teams[k].name}
                </span>
              </span>
              <span style={{ flex: 1, height: 14, borderRadius: 999, background: wa(0.1), overflow: "hidden" }}>
                <span
                  style={{
                    display: "block",
                    height: "100%",
                    width: `${width}%`,
                    borderRadius: 999,
                    background: color,
                    boxShadow: `0 0 14px ${color}`,
                  }}
                />
              </span>
              <span className="disp" style={{ width: 70, textAlign: "right", fontSize: 34, fontWeight: 700 }}>
                {pts}
              </span>
              <span className="tm-ell" style={{ width: 150, fontSize: 14, color: SOFT }}>
                {sc?.singer ? `${playerName(room, sc.singer)} · ${sc.voice != null ? thousands(sc.voice) : "sin micrófono"}` : "no cantó"}
              </span>
            </div>
          );
        })}
      </div>
      {best?.singer && (
        <div
          className="g"
          style={{
            position: "absolute",
            right: 48,
            top: 160,
            width: 360,
            borderRadius: 28,
            padding: 22,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
            textAlign: "center",
          }}
        >
          <div className="lbl" style={{ color: "var(--spark)" }}>
            La mejor voz de la ronda
          </div>
          <span
            style={{
              width: 110,
              height: 110,
              borderRadius: "50%",
              marginTop: 6,
              background: `radial-gradient(circle at 32% 28%,${wa(0.5)},${wa(0)} 40%),${teamColor(best.team)}`,
              color: ON,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 40,
              fontWeight: 800,
              boxShadow: `0 0 50px ${tint(teamColor(best.team), 50)}`,
            }}
          >
            {initial(playerName(room, best.singer))}
          </span>
          <div className="disp" style={{ fontSize: 34, fontWeight: 700 }}>
            {playerName(room, best.singer)}
          </div>
          <div style={{ fontSize: 15, color: SOFT }}>
            Equipo {game.teams[best.team].name} · {thousands(best.voice ?? 0)} en voz · {best.votes} {best.votes === 1 ? "voto" : "votos"}
          </div>
        </div>
      )}
      <Bar
        text={
          <ShortWarning
            game={game}
            fallback={
              next ? (
                <>
                  Sigue la <b style={{ color: INK }}>{next.tiebreak ? "ronda de desempate" : `ronda ${cur + 2}`}</b>: {next.song.title}
                  {next.proposedBy.length > 0 && (
                    <>
                      , la propuso <b style={{ color: teamColor(next.proposedBy[0]) }}>{proposedBy(game, next)}</b>
                    </>
                  )}{" "}
                  · {listJoin(next.singers.filter((s): s is string => !!s).map((s) => playerName(room, s)))}
                </>
              ) : tied ? (
                "¡Empate! Sigue una ronda de desempate: cuenta solo la voz."
              ) : (
                "Ya se cantaron todas. Veamos quién ganó."
              )
            }
          />
        }
        go={next ? "Siguiente ronda" : tied ? "Al desempate" : "¿Quién ganó?"}
        onGo={() => send(t)}
      />
    </Board>
  );
}

// ---------- 10 · ¿Quién ganó? ----------

const LAYOUT: Record<number, number[]> = { 1: [1], 2: [1, 2], 3: [2, 1, 3], 4: [2, 1, 3, 4] };

function finalPlan(game: TeamGame, room: RoomView) {
  const drawn = game.rounds.filter((r) => !r.tiebreak);
  const teams = game.teams.map((tm, k) => ({
    name: tm.name,
    color: teamColor(k),
    members: tm.members.map((m) => playerName(room, m)),
    pts: drawn.map((r) => r.scores.find((s) => s.team === k)?.points ?? 0),
  }));
  const N = teams.length,
    R = Math.max(1, drawn.length);
  const songs = drawn.map((r) => [r.song.title, r.song.artist, r.song.cover ?? null] as const);
  if (!songs.length) songs.push(["", "", null]);
  for (const tm of teams) while (tm.pts.length < R) tm.pts.push(0);
  const cum: number[][] = [];
  for (let r = 0; r < R; r++) cum.push(teams.map((tm) => tm.pts.slice(0, r + 1).reduce((a, b) => a + b, 0)));
  const final = cum[R - 1];
  const maxF = Math.max(...final);
  const winners = game.winners.length ? game.winners : teams.map((_, i) => i).filter((i) => final[i] === maxF);
  // Al final, el ganador del desempate queda adelante aunque empaten en puntos.
  const ranks = (sc: number[], end = false) => {
    const key = (i: number) => sc[i] + (end && winners.includes(i) ? 0.5 : 0);
    const o = sc.map((_, i) => i).sort((a, b) => key(b) - key(a) || a - b);
    const r: number[] = [];
    o.forEach((i, p) => (r[i] = p));
    return r;
  };
  const slotOf = (rank: number) => LAYOUT[N].indexOf(rank + 1);
  // Cada ronda: entra su carátula (S), se cuentan los puntos (T) y cae el «plac» (L).
  const step = R <= 4 ? 1.75 : R <= 6 ? 1.25 : 0.9;
  const S = songs.map((_, r) => 3.5 + r * step),
    T = S.slice(0, R - 1).map((s) => s + 0.95),
    L = T.map((x) => x + 0.6);
  const Ts = S[R - 1] + 0.95,
    F = Ts + 2.0,
    D = F + 2.5;
  const hist = teams.map((_, i) => [{ t: 0, slot: slotOf(i) }]);
  const push = (t: number, sc: number[], end = false) => {
    const rk = ranks(sc, end);
    teams.forEach((_, i) => {
      const s = slotOf(rk[i]);
      if (s !== hist[i][hist[i].length - 1].slot) hist[i].push({ t, slot: s });
    });
  };
  T.forEach((tt, r) => push(tt + 0.3, cum[r]));
  push(F, final, true);
  const swaps = T.map((_, r) => {
    const a = ranks(r ? cum[r - 1] : teams.map((_, i) => -i)),
      b = ranks(cum[r]);
    return a.some((v, i) => v !== b[i]);
  });
  const W = N === 2 ? 320 : N === 3 ? 290 : 250,
    Hc = 360,
    GAP = N === 4 ? 22 : 34,
    x0 = 640 - (N * W + (N - 1) * GAP) / 2;
  const rnd = seeded(game.seed % 2147483646 || 11);
  const rel = [0, 0.18, 0.36, 0.54, 0.74, 0.96, 1.2, 1.5, 2.0];
  const seq = rel.map(() => winners[0]);
  if (N > 1)
    for (let h = rel.length - 2; h >= 0; h--) {
      const ok = teams.map((_, i) => i).filter((i) => i !== seq[h + 1]);
      seq[h] = ok[Math.floor(rnd() * ok.length)];
    }
  const hops = rel.map((d, h) => ({ t: Ts + d, i: seq[h] }));
  const tiebreak = game.rounds.some((r) => r.tiebreak);
  return { teams, N, R, songs, cum, final, winners, ranks, S, T, L, Ts, F, D, hist, swaps, W, Hc, GAP, x0, hops, tiebreak };
}
type FPlan = ReturnType<typeof finalPlan>;

function finalSounds(P: FPlan) {
  return (ctx: BaseAudioContext, T0: number) => {
    const k = soundKit(ctx, T0);
    const { S, T, L, Ts, F, swaps, winners, hops } = P;
    k.riser(0, 1.5);
    [0, 0.5, 1.0].forEach((t) => k.kick(t, 0.45));
    k.kick(1.5, 1.2);
    k.clap(1.5, 1);
    k.boom(1.5, 0.6);
    k.stab(1.5, 130.8);
    for (let t = 2.0; t < Ts; t += 0.5) {
      k.kick(t, 0.6);
      k.hat(t + 0.25);
    }
    k.whoosh(2.3, 0.4, 0.35);
    // Cada ronda: la carátula entra con golpe, se va volando y luego cuentan los puntos.
    S.forEach((s, r) => {
      k.whoosh(s - 0.3, 0.3, 0.35);
      k.kick(s, 1.0);
      k.clap(s, 0.7);
      k.stab(s, [146.8, 164.8, 196, 220][r % 4], 0.22, 0.6);
      k.whoosh(s + 0.6, 0.3, 0.3);
      if (r < T.length) {
        for (let i = 0; i < 10; i++) k.tick(T[r] + i * 0.055, 1100 + i * 70, 0.22);
        k.kick(L[r], 1.1);
        k.clap(L[r], 0.9);
        k.tick(L[r] + 0.02, 2200, 0.3);
        k.tick(L[r] + 0.1, 2640, 0.25);
        if (swaps[r]) k.whoosh(T[r] + 0.25, 0.35, 0.4);
      }
    });
    hops.forEach((h, i) => {
      if (h.t < F - 0.01) {
        k.tick(h.t, 760 * Math.pow(1.07, i), 0.38);
        k.hat(h.t, 0.18);
      }
    });
    k.riser(Ts, F, 0.45);
    [0, 0.12, 0.22, 0.3, 0.36, 0.41, 0.45, 0.48].forEach((d, i) => k.clap(F - 0.48 + d * 0.95, 0.25 + i * 0.08));
    k.kick(F, 1.5);
    k.clap(F, 1.3);
    k.boom(F, 1);
    [0, 0.12, 0.24].forEach((d, i) => {
      k.tick(F + d, 1800 - i * 300, 0.45);
      k.kick(F + d, 0.35);
    });
    if (winners.length === 1) {
      k.stab(F, 130.8, 0.42, 1.2);
      k.stab(F + 0.3, 196, 0.3, 0.8);
      k.bell(F + 1.15);
      k.pad(F + 1.2, 1.6, 130.8);
    } else {
      k.stab(F, 123.5, 0.4, 1.0);
      k.tick(F + 0.75, 880, 0.35);
      k.tick(F + 1.0, 660, 0.35);
      k.bell(F + 1.15);
    }
  };
}

function finalFrame(P: FPlan, t: number) {
  const { teams, R, songs, cum, final, winners, S, T, L, Ts, F, D, hist, W, Hc, GAP, x0, hops } = P;
  const { cl, pr, eo, sp, lerp } = easing(t);
  const up = (a: number) => (1 - Math.min(sp(a), 1.05)) * 100;
  const since = (a: number) => (t >= a ? t - a : Infinity);
  const tie = winners.length > 1,
    win = teams[winners[0]];
  const slotCx = (s: number) => x0 + s * (W + GAP) + W / 2;
  const prevCum = (r: number, i: number) => (r > 0 ? cum[r - 1][i] : 0);
  const shownRank = (sc: number[], i: number) => sc.filter((v) => v > sc[i]).length;
  let last = -1;
  T.forEach((tt, r) => {
    if (t >= tt) last = r;
  });
  let hop = -1;
  hops.forEach((h, k) => {
    if (h.t <= t) hop = k;
  });
  let cur = -1;
  S.forEach((s, r) => {
    if (t >= s) cur = r;
  });
  const suspense = t >= Ts && t < F,
    mystery = R - 1;
  const intro = cur >= 0 && t < S[cur] + 0.95 ? cur : -1;

  // Cámara: empuja de a poco, golpe en cada «plac» y un temblor corto.
  const hits = [{ t: 1.5, a: 1 }].concat(
    S.map((s) => ({ t: s, a: 0.6 })),
    L.map((l) => ({ t: l, a: 0.7 })),
    hops.slice(0, -1).map((h) => ({ t: h.t, a: 0.25 })),
    [{ t: F, a: 1.4 }],
  );
  let punch = 0,
    shake = 0;
  hits.forEach((h) => {
    const x = since(h.t);
    if (x < 1.5) {
      punch += 0.022 * h.a * Math.exp(-8 * x);
      shake += 7 * h.a * Math.exp(-14 * x) * Math.sin(70 * x);
    }
  });
  const camera = `position:absolute;inset:0;transform:translate(${shake.toFixed(1)}px,0) scale(${(1 + (0.04 * t) / D + punch).toFixed(4)});transform-origin:640px 420px`;

  const words = ["¿Quién", "ganó?"].map((text, i) => {
    const enter = Math.min(sp(0.5 * i), 1.06),
      out = eo(pr(1.5 + 0.05 * i, 1.85 + 0.05 * i));
    return {
      text,
      style: `display:inline-block;transform:translate(${((i - 0.5) * 280 * out).toFixed(1)}px,${((1 - enter) * 100 - out * 110).toFixed(1)}%);color:${i === 1 ? PINK : INK}`,
    };
  });

  // Fondo: la carátula de la ronda, grande y borrosa (corte seco al entrar).
  let bg: { src: string; style: string } | null = null;
  if (cur >= 0 && songs[cur][2]) {
    const x = t - S[cur],
      o = t >= F ? 0.12 * (1 - pr(F, F + 0.4)) : intro >= 0 ? 0.55 + 0.25 * Math.exp(-8 * x) : 0.13;
    bg = {
      src: songs[cur][2]!,
      style: `position:absolute;inset:-60px;width:1400px;height:840px;object-fit:cover;filter:blur(${cur === mystery && t < F ? 60 : 36}px) saturate(1.4);opacity:${o.toFixed(3)}`,
    };
  }

  // La carátula grande: entra con resorte al centro y vuela a su lugar arriba.
  const STRIP = R > 6 ? 64 : 80,
    SG = 16,
    sx0 = 640 - (R * STRIP + (R - 1) * SG) / 2,
    SY = 22;
  const stripPos = (r: number) => ({ x: sx0 + r * (STRIP + SG), y: SY });
  let big: null | {
    style: string;
    src: string | null;
    alt: string;
    img: string;
    q: string;
    title: string;
    sub: string;
    t1: string;
    t2: string;
  } = null;
  if (intro >= 0) {
    const s = S[intro],
      g = Math.min(sp(s), 1.08),
      fly = eo(pr(s + 0.6, s + 0.95)),
      sp0 = stripPos(intro);
    const size = lerp(300 * (0.6 + 0.4 * g), STRIP, fly),
      cx = lerp(640, sp0.x + STRIP / 2, fly),
      cy = lerp(400, sp0.y + STRIP / 2, fly);
    const myst = intro === mystery;
    const out = eo(pr(s + 0.5, s + 0.7)) * 110;
    big = {
      src: songs[intro][2],
      alt: myst ? "Canción misteriosa" : songs[intro][0],
      style: `position:absolute;z-index:15;left:${(cx - size / 2).toFixed(1)}px;top:${(cy - size / 2).toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;border-radius:${lerp(24, 14, fly).toFixed(0)}px;overflow:hidden;box-shadow:0 30px 70px var(--shade)`,
      img: "width:100%;height:100%;object-fit:cover;display:block" + (myst ? ";filter:blur(14px) brightness(.7)" : ""),
      q: myst
        ? `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:${(size * 0.45).toFixed(0)}px;font-weight:700;color:${INK}`
        : "display:none",
      title: myst ? "Ronda " + R + " + voto del público" : songs[intro][0],
      sub: myst ? "La última, en secreto" : "Ronda " + (intro + 1) + " · " + songs[intro][1],
      t1: `display:inline-block;transform:translateY(${(up(s + 0.08) - out).toFixed(1)}%)`,
      t2: `display:inline-block;color:var(--spark);transform:translateY(${(up(s + 0.16) - out).toFixed(1)}%)`,
    };
  }

  // Las carátulas de la noche arriba; la última, borrosa hasta el final.
  const stripOut = eo(pr(F + 0.1, F + 0.4));
  const strip = songs.map((sg, r) => {
    const on = t >= S[r] + 0.95,
      p0 = stripPos(r),
      myst = r === mystery && t < F;
    const bump = 1 + 0.12 * Math.exp(-8 * since(S[r] + 0.95)) + (r === mystery ? 0.25 * Math.exp(-6 * since(F)) : 0);
    return {
      key: r,
      alt: sg[0],
      src: sg[2],
      style: `position:absolute;left:${p0.x}px;top:${(p0.y - stripOut * 140).toFixed(1)}px;width:${STRIP}px;height:${STRIP}px;border-radius:14px;overflow:hidden;box-shadow:0 14px 30px var(--shade);opacity:${on ? 1 : 0};transform:scale(${bump.toFixed(3)})`,
      img: `width:100%;height:100%;object-fit:cover;display:block;filter:blur(${myst ? 8 : 0}px) brightness(${(myst ? 0.7 : 1 + 0.8 * Math.exp(-6 * since(F)) * (r === mystery ? 1 : 0)).toFixed(2)})`,
      q: myst
        ? "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:700"
        : "display:none",
    };
  });

  // Las tarjetas: el que va ganando al centro, más grande y adelante.
  const RS = [1.08, 0.94, 0.88, 0.84],
    LH = 66;
  const value = (i: number) => {
    const r = t >= Ts ? R - 2 : last;
    if (r < 0) return 0;
    return prevCum(r, i) + (cum[r][i] - prevCum(r, i)) * Math.min(sp(T[r]), 1.12);
  };
  // Con muchas (la trivia pone una por pregunta), en dos filas.
  const COLS = R > 5 ? Math.ceil(R / 2) : R;
  const MINI = Math.min(56, Math.floor((W - 40 - (COLS - 1) * 10) / COLS));
  const miniPad = Math.max(0, (W - (COLS * MINI + (COLS - 1) * 10)) / 2);
  const NDIG = Math.max(3, String(Math.round(Math.max(0, ...final))).length);
  const cards = teams.map((tm, i) => {
    const hs = hist[i];
    let c = 0;
    for (let k = 0; k < hs.length; k++) if (hs[k].t <= t) c = k;
    const prev = c > 0 ? hs[c - 1].slot : hs[c].slot,
      p = c > 0 ? Math.min(1, (t - hs[c].t) / 0.5) : 1;
    const cx = lerp(slotCx(prev), slotCx(hs[c].slot), eo(p)),
      lift = c > 0 ? -40 * Math.sin(Math.PI * p) : 0;
    const rkNow = t >= F ? P.ranks(final, true)[i] : last >= 0 ? P.ranks(cum[last])[i] : i;
    const rkPrev = last > 0 && t < Ts ? P.ranks(cum[last - 1])[i] : rkNow;
    let sc = last >= 0 ? lerp(RS[rkPrev] || 0.84, RS[rkNow] || 0.84, eo(pr(T[Math.max(0, last)] + 0.3, T[Math.max(0, last)] + 0.8))) : 0.94;
    if (t >= Ts && t < F) sc = R > 1 ? RS[P.ranks(cum[R - 2])[i]] || 0.84 : 0.94;
    let cy = 440;
    const isWin = winners.includes(i);
    if (t >= F) {
      const q = Math.min(sp(F + 0.05), 1.06),
        base = RS[P.ranks(final, true)[i]] || 0.84;
      sc = lerp(base, isWin ? (tie ? 1.1 : 1.2) : 0.74, q);
      cy = lerp(440, isWin ? 468 : 500, q);
    }
    const enter = Math.min(sp(2.4 + 0.12 * i), 1.06);
    cy += (1 - enter) * 420;
    if (intro >= 0) {
      const x = t - S[intro];
      const k2 = Math.min(1, x / 0.15) * (1 - pr(S[intro] + 0.8, S[intro] + 1.0));
      cy += 30 * k2;
      sc *= 1 - 0.05 * k2;
    }
    const hovered = suspense && hop >= 0 && hops[hop].i === i;
    let br = intro >= 0 ? 0.5 + 0.5 * pr(S[intro] + 0.75, S[intro] + 0.95) : 1;
    L.forEach((l) => {
      br += 0.5 * Math.exp(-9 * since(l));
    });
    if (suspense) br = hovered ? 1.2 + 0.6 * Math.exp(-10 * since(hops[hop].t)) : 0.55;
    if (t >= F) br = isWin ? 1 + 0.9 * Math.exp(-6 * (t - F)) : 0.55;
    const z = t >= F ? (isWin ? 10 : 1) : 10 - rkNow;
    const done = t >= F + 0.1;
    const style = `left:${(cx - W / 2).toFixed(1)}px;top:${(cy - Hc / 2).toFixed(1)}px;width:${W}px;height:${Hc}px;z-index:${z};opacity:${done && !isWin ? 0.6 : 1};filter:brightness(${br.toFixed(2)});transform:translateY(${lift.toFixed(1)}px) scale(${sc.toFixed(3)});box-shadow:inset 0 1px 0 var(--glass-hi),inset 0 0 0 ${done && isWin ? 3 : 1.5}px ${tm.color},0 30px 60px var(--shade)`;
    const place = suspense
      ? "?"
      : t >= F
        ? shownRank(final, i) + 1 + "°"
        : last >= 0 && t >= T[last] + 0.3
          ? shownRank(cum[last], i) + 1 + "°"
          : last > 0
            ? shownRank(cum[last - 1], i) + 1 + "°"
            : "";

    // Contador tipo tragamonedas.
    const v = Math.max(0, value(i)),
      fin = final[i];
    // Tantas columnas como dígitos tenga el puntaje más alto (la trivia pasa de
    // 10 000); cada columna para un poco después de la anterior.
    const cols = Array.from({ length: NDIG }, (_, c) => NDIG - 1 - c),
      stops = cols.map((_, c) => F + c * 0.12);
    const digits = cols.map((k, col) => {
      const pow = Math.pow(10, k);
      let pos,
        blur = 0,
        hide = false;
      if (t >= Ts && t < stops[col]) {
        const x = t - Ts,
          base = Math.floor((R > 1 ? cum[R - 2][i] : 0) / pow) % 10;
        pos = base + Math.pow(x, 1.4) * (6 + col * 5) * pr(Ts, Ts + 0.3);
        blur = 2.5 * pr(Ts, Ts + 0.3);
      } else if (t >= stops[col]) {
        pos = (Math.floor(fin / pow) % 10) - 0.7 * (1 - Math.min(sp(stops[col]), 1.1));
        hide = k > 0 && fin < pow;
      } else {
        const r2 = v % pow;
        pos = k === 0 ? v : Math.floor(v / pow) + cl(r2 - (pow - 1));
        hide = k > 0 && v < pow;
      }
      const m = ((pos % 10) + 10) % 10;
      return {
        key: k,
        // El punto de los miles va pegado a la columna de las unidades de mil.
        sep: k === 3 && !hide,
        box: `display:inline-block;width:${hide ? 0 : 38}px;height:${LH}px;overflow:hidden;vertical-align:top`,
        strip:
          `display:block;line-height:${LH}px;text-align:center;transform:translateY(${(-m * LH).toFixed(1)}px)` +
          (blur > 0.2 ? `;filter:blur(${blur.toFixed(1)}px)` : ""),
      };
    });
    const csc =
      1 + 0.2 * Math.exp(-7 * (last >= 0 && t < Ts ? since(T[last]) : Infinity)) + 0.18 * Math.exp(-6 * since(stops[stops.length - 1]));
    const counter = `position:absolute;left:0;right:0;top:100px;display:flex;justify-content:center;font-size:62px;font-weight:700;font-variant-numeric:tabular-nums;color:${tm.color};transform:scale(${csc.toFixed(3)})`;

    // «+84»: salta junto al contador y se va.
    let plusText = "",
      plus = "display:none";
    const plusAt = last >= 0 && t < Ts ? T[last] + 0.15 : t >= F + 0.1 ? F + 0.1 : null;
    if (plusAt !== null && since(plusAt) < 1.1) {
      const x2 = since(plusAt),
        r = t >= F ? R - 1 : last;
      plusText = "+" + tm.pts[r];
      plus = `position:absolute;right:16px;top:${(88 - 36 * eo(x2)).toFixed(1)}px;font-size:24px;font-weight:700;color:${INK};opacity:${(1 - pr(plusAt + 0.7, plusAt + 1.1)).toFixed(2)};transform:scale(${Math.min(sp(plusAt), 1.1).toFixed(3)})`;
    }

    // Las carátulas chiquitas: caen a la tarjeta cuando se cuentan los puntos de esa ronda.
    const best = tm.pts.indexOf(Math.max(...tm.pts));
    const minis = songs.map((sg, r) => {
      const at = r < R - 1 ? T[r] : F + 0.1,
        x = since(at),
        on = x < Infinity,
        myst = r === mystery && !on && t >= Ts - 0.1;
      const drop = on ? Math.min(sp(at + 0.04 * i), 1.08) : 0;
      const hi = isWin && !tie && r === best && t >= F + 0.9;
      return {
        key: r,
        src: sg[2],
        box: `width:${MINI}px;height:${MINI}px` + (hi ? `;border:2px solid ${tm.color}` : on ? ";border-color:transparent" : ""),
        img: `position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:${on ? 1 : 0};transform:translateY(${((1 - drop) * -40).toFixed(1)}px)`,
        q: myst
          ? `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:700;color:${SOFT}`
          : "display:none",
        pts: on ? "+" + tm.pts[r] : "",
        ptsStyle: `height:16px;font-size:13px;font-weight:700;color:${hi ? tm.color : SOFT};opacity:${pr(at + 0.2, at + 0.4).toFixed(2)}`,
      };
    });
    const bestOn = isWin && !tie && t >= F + 0.9;
    const avs = tm.members.map((m, k) => ({
      key: k,
      i: initial(m),
      style: `width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;color:${ON};background:${tm.color}`,
    }));
    return {
      key: i,
      name: tm.name,
      color: tm.color,
      place,
      style,
      digits,
      counter,
      plus,
      plusText,
      minis,
      miniPad,
      avs,
      best: bestOn ? "Su mejor ronda: " + songs[best][0] : "",
      bestStyle: `position:absolute;left:0;right:0;bottom:14px;text-align:center;font-size:13px;font-weight:700;color:${tm.color};opacity:${pr(F + 0.9, F + 1.2).toFixed(2)}`,
      cx,
      cy: cy + lift,
      sc,
    };
  });

  // Destellos planos de color: líder al caer cada ronda, la tarjeta del marco en el suspenso y el ganador.
  const flashes: { c: string; o: number }[] = [];
  L.forEach((l, r) => {
    const lead = cum[r].indexOf(Math.max(...cum[r]));
    flashes.push({ c: teams[lead].color, o: 0.2 * Math.exp(-6 * since(l)) });
  });
  if (suspense && hop >= 0) flashes.push({ c: teams[hops[hop].i].color, o: 0.16 * Math.exp(-7 * since(hops[hop].t)) + 0.04 });
  if (t >= F) flashes.push({ c: tie ? PINK : win.color, o: 0.34 * Math.exp(-3.2 * (t - F)) + 0.07 * pr(F, F + 0.6) });
  const fl = flashes.reduce((a, f) => (f.o > a.o ? f : a), { c: "var(--atmo-deep)", o: 0 });
  const flash = `position:absolute;inset:0;background:${fl.c};opacity:${fl.o.toFixed(3)}`;

  // El punto: cae, se vuelve la línea de las carátulas, en el suspenso es el marco y al final la medalla.
  const rectOf = (i: number) => ({ cx: cards[i].cx, cy: cards[i].cy, w: W * cards[i].sc + 22, h: Hc * cards[i].sc + 22 });
  const lineY = SY + STRIP + 18,
    lineW = R * (STRIP + SG) + 40;
  const wr = winners.map((i) => rectOf(i));
  const winX = wr.reduce((a, r) => a + r.cx, 0) / wr.length,
    winTop = Math.min(...wr.map((r) => r.cy - r.h / 2 + 11));
  let d = { cx: 640, cy: -40, w: 22, h: 22, ring: 0, show: true, blur: 0 };
  if (t < 1.0) d.show = false;
  else if (t < 1.5) {
    const p = pr(1.0, 1.5);
    d.cy = lerp(-40, 360, p * p);
  } else if (t < 2.0) {
    const x = t - 1.5,
      a = 0.55 * Math.exp(-8 * x) * Math.cos(14 * x);
    d.cy = 360;
    d.w = 22 * (1 + a);
    d.h = 22 * (1 - a * 0.6);
  } else if (t < Ts - 0.4) {
    const p = eo(pr(2.0, 2.4));
    d.cy = lerp(360, lineY, p);
    d.w = lerp(22, lineW, p);
    d.h = lerp(22, 4, p);
  } else if (t < Ts) {
    const p = eo(pr(Ts - 0.4, Ts)),
      r = rectOf(hops[0].i);
    d = { cx: lerp(640, r.cx, p), cy: lerp(lineY, r.cy, p), w: lerp(lineW, r.w, p), h: lerp(4, r.h, p), ring: p, show: true, blur: 0 };
  } else if (t < F + 0.5) {
    let a = rectOf(hops[Math.max(0, hop)].i),
      moving = 0;
    if (t >= F)
      a = tie
        ? { cx: winX, cy: wr[0].cy, w: Math.max(...wr.map((r) => r.cx + r.w / 2)) - Math.min(...wr.map((r) => r.cx - r.w / 2)), h: wr[0].h }
        : wr[0];
    else if (hop + 1 < hops.length) {
      const dur = Math.min(0.14, (hops[hop + 1].t - hops[Math.max(0, hop)].t) * 0.5),
        st = hops[hop + 1].t - dur;
      if (t > st) {
        const p = eo((t - st) / dur),
          b = rectOf(hops[hop + 1].i);
        a = { cx: lerp(a.cx, b.cx, p), cy: lerp(a.cy, b.cy, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p) };
        moving = Math.sin(Math.PI * p);
      }
    }
    d = { cx: a.cx, cy: a.cy, w: a.w, h: a.h, ring: 1, show: true, blur: moving * 4 };
  } else if (t < F + 0.85) {
    const p = eo(pr(F + 0.5, F + 0.85)),
      a = wr[0];
    d = {
      cx: lerp(tie ? winX : a.cx, winX, p),
      cy: lerp(a.cy, winTop, p),
      w: lerp(tie ? 400 : a.w, 22, p),
      h: lerp(a.h, 22, p),
      ring: 1 - p,
      show: true,
      blur: 0,
    };
  } else {
    const g = Math.min(sp(F + 0.85), 1.08);
    d = { cx: winX, cy: winTop, w: 22 + 24 * g, h: 22 + 24 * g, ring: 0, show: true, blur: 0 };
  }
  const ring = d.ring;
  const dot =
    `position:absolute;box-sizing:border-box;z-index:20;left:${(d.cx - d.w / 2).toFixed(1)}px;top:${(d.cy - d.h / 2).toFixed(1)}px;width:${d.w.toFixed(1)}px;height:${d.h.toFixed(1)}px;border-radius:${lerp(999, 34, ring).toFixed(0)}px;background:${ca(PINK, 1 - ring)};border:${(4 * ring).toFixed(2)}px solid ${PINK};display:flex;align-items:center;justify-content:center;opacity:${d.show ? 1 : 0}` +
    (d.blur > 0.2 ? `;filter:blur(${d.blur.toFixed(1)}px)` : "");
  const medal = `font-weight:800;font-size:20px;color:${ON};opacity:${pr(F + 0.9, F + 1.05).toFixed(2)}`;

  const tw = tie ? ["¡Empate!"] : ["¡Ganó", win.name + "!"];
  const title = tw.map((text, k) => ({
    text,
    style: `display:inline-block;color:${tie ? PINK : k === 1 ? win.color : INK};transform:translateY(${up(F + 0.3 + 0.08 * k).toFixed(1)}%)`,
  }));
  const pts = final[winners[0]];
  const sub = tie
    ? listJoin(winners.map((i) => teams[i].name)) + " con " + pts + " puntos · ¡empate total!"
    : listJoin(win.members) + " · " + pts + " puntos" + (P.tiebreak ? " · ganó el desempate" : "");
  const subStyle = `display:inline-block;color:${SOFT};transform:translateY(${up(F + 0.7).toFixed(1)}%)`;
  return { camera, words, bg, strip, cards, big, dot, medal, medalText: tie ? "=" : "1", flash, title, sub, subStyle };
}

export function TvFinal({ room, game }: { t: Taki; room: RoomView; game: TeamGame }) {
  const P = useMemo(() => finalPlan(game, room), [game.winners.join(), game.rounds.length]);
  const t = useTimeline(P.D, finalSounds(P), "final-" + game.seed);
  const v = finalFrame(P, t);
  return (
    <Board orbs={false} dim testId="tv-teams-final">
      {v.bg && <img alt="" aria-hidden="true" src={v.bg.src} style={sx(v.bg.style)} />}
      <div aria-hidden="true" style={sx(v.flash)} />
      <div style={sx(v.camera)}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", justifyContent: "center", gap: 28 }}>
          {v.words.map((w) => (
            <span
              key={w.text}
              className="mask disp"
              style={{ height: 118, fontSize: 104, lineHeight: "118px", fontWeight: 700, letterSpacing: "-.045em" }}
            >
              <span style={sx(w.style)}>{w.text}</span>
            </span>
          ))}
        </div>
        {v.strip.map((s) => (
          <div key={s.key} style={sx(s.style)}>
            {s.src ? <img alt={s.alt} src={s.src} style={sx(s.img)} /> : <div className="ph" style={sx(s.img)} />}
            <span className="disp" style={sx(s.q)}>
              ?
            </span>
          </div>
        ))}
        {v.cards.map((c) => (
          <div key={c.key} className="tm-card" style={sx(c.style)}>
            <div style={{ position: "absolute", left: 20, top: 18, display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 12, height: 12, borderRadius: "50%", background: c.color }} />
              <b style={{ fontSize: 22 }}>{c.name}</b>
            </div>
            <span className="disp" style={{ position: "absolute", right: 18, top: 10, fontSize: 30, fontWeight: 700, color: c.color }}>
              {c.place}
            </span>
            <div style={{ position: "absolute", left: 20, top: 56, display: "flex", gap: 6 }}>
              {c.avs.map((a) => (
                <span key={a.key} style={sx(a.style)}>
                  {a.i}
                </span>
              ))}
            </div>
            <div className="disp" style={sx(c.counter)}>
              {c.digits.map((dg) => (
                <Fragment key={dg.key}>
                  <span style={sx(dg.box)}>
                    <span style={sx(dg.strip)}>
                      0<br />1<br />2<br />3<br />4<br />5<br />6<br />7<br />8<br />9<br />0
                    </span>
                  </span>
                  {dg.sep && <span>.</span>}
                </Fragment>
              ))}
            </div>
            <span className="disp" style={sx(c.plus)}>
              {c.plusText}
            </span>
            <div
              style={{
                position: "absolute",
                left: c.miniPad,
                right: c.miniPad,
                bottom: 40,
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "center",
                columnGap: 10,
                rowGap: 4,
              }}
            >
              {c.minis.map((m) => (
                <div key={m.key} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                  <span className="tm-mini" style={sx(m.box)}>
                    {m.src ? <img alt="" src={m.src} style={sx(m.img)} /> : <span className="ph" style={sx(m.img)} />}
                    <span className="disp" style={sx(m.q)}>
                      ?
                    </span>
                  </span>
                  <span style={sx(m.ptsStyle)}>{m.pts}</span>
                </div>
              ))}
            </div>
            <div style={sx(c.bestStyle)}>{c.best}</div>
          </div>
        ))}
        {v.big && (
          <>
            <div style={sx(v.big.style)}>
              {v.big.src ? <img alt={v.big.alt} src={v.big.src} style={sx(v.big.img)} /> : <div className="ph" style={sx(v.big.img)} />}
              <span className="disp" style={sx(v.big.q)}>
                ?
              </span>
            </div>
            <div
              style={{
                position: "absolute",
                zIndex: 15,
                left: 0,
                right: 0,
                top: 590,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 4,
              }}
            >
              <span
                className="mask disp"
                style={{ height: 40, fontSize: 34, lineHeight: "40px", fontWeight: 700, letterSpacing: "-.02em" }}
              >
                <span style={sx(v.big.t1)}>{v.big.title}</span>
              </span>
              <span className="mask lbl" style={{ height: 20 }}>
                <span style={sx(v.big.t2)}>{v.big.sub}</span>
              </span>
            </div>
          </>
        )}
        <div style={{ position: "absolute", left: 0, right: 0, top: 34, display: "flex", justifyContent: "center", gap: 26 }}>
          {v.title.map((w) => (
            <span
              key={w.text}
              className="mask disp"
              style={{ height: 100, fontSize: 88, lineHeight: "100px", fontWeight: 700, letterSpacing: "-.05em" }}
            >
              <span style={sx(w.style)}>{w.text}</span>
            </span>
          ))}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 140, display: "flex", justifyContent: "center" }}>
          <span className="mask" style={{ height: 26, fontSize: 18, lineHeight: "26px" }}>
            <span style={sx(v.subStyle)}>{v.sub}</span>
          </span>
        </div>
        <div aria-hidden="true" style={sx(v.dot)}>
          <span style={sx(v.medal)}>{v.medalText}</span>
        </div>
      </div>
      <div className="fb-corner">
        <FeedbackButton where={room.trivia ? "trivia-final" : "teams-final"} />
      </div>
    </Board>
  );
}
