// 5 · El sorteo animado (canvas «TV-Sorteo»), con los datos de la noche: las
// canciones que propuso cada equipo y el orden que salió en taki-core. Todo
// sale de `t`; el sonido es Web Audio generado.
import type { TeamGame } from "@taki/protocol";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Taki } from "../../lib/useTaki";
import { teamColor } from "../../lib/teams";
import { INK, ON, PINK, SOFT, ca, easing, seeded, soundKit, sx, useTimeline, wa } from "./anim";
import { Board } from "./Board";

type Song = { t: string; src: string | null; row: number; x: number; y: number; cx: number; cy: number };
type Team = { name: string; color: string; songs: Song[]; cx: number };
type Hop = { t: number; s: number };
type RoundPlan = { ti: number; pick: number; hops: Hop[]; land: number; start: number };
type Ev = { t: number; ti: number; s: number; ri: number; land: boolean };

const STAB = [146.8, 164.8, 196, 220, 246.9, 261.6, 293.7, 329.6];

/** El plan: tamaños, rondas y tiempos salen de cuántos equipos y canciones hay. */
export function drawPlan(game: TeamGame) {
  const rnd = seeded(game.seed % 2147483646);
  // Cada canción va en la columna del primer equipo que la propuso.
  const teams: Team[] = game.teams.map((tm, i) => ({
    name: tm.name,
    color: teamColor(i),
    cx: 0,
    songs: game.proposals
      .filter((p) => p.teams[0] === i)
      .map((p) => ({ t: p.song.title, src: p.song.cover ?? null, row: 0, x: 0, y: 0, cx: 0, cy: 0 })),
  }));
  const col = (itemId: string) => {
    const p = game.proposals.find((x) => x.itemId === itemId);
    if (!p) return null;
    const ti = p.teams[0];
    const j = game.proposals.filter((x) => x.teams[0] === ti).findIndex((x) => x.itemId === itemId);
    return { ti, j };
  };

  // La grilla: una columna por equipo; las carátulas, lo más grandes que quepan (máx. 150 px).
  const T = teams.length,
    nmax = Math.max(1, ...teams.map((tm) => tm.songs.length));
  const W = 1120,
    H = 440,
    G = 12,
    CG = 40,
    colW = (W - (T - 1) * CG) / T;
  let best: { c: number; rows: number; S: number } | null = null;
  for (let c = 1; c <= nmax; c++) {
    const rows = Math.ceil(nmax / c),
      S = Math.min((colW - (c - 1) * G) / c, (H - (rows - 1) * G) / rows, 150);
    if (!best || S > best.S * 1.1) best = { c, rows, S };
  }
  const S = Math.floor(best!.S),
    C = best!.c,
    rowsN = best!.rows;
  const gridH = rowsN * S + (rowsN - 1) * G,
    top0 = 120 + (520 - (44 + gridH)) / 2,
    gridTop = top0 + 44;
  teams.forEach((tm, i) => {
    tm.cx = 80 + i * (colW + CG) + colW / 2;
    const n = tm.songs.length;
    tm.songs.forEach((s, j) => {
      const r = Math.floor(j / C),
        q = j % C,
        inRow = Math.min(C, n - r * C),
        rowW = inRow * S + (inRow - 1) * G;
      s.row = r;
      s.x = tm.cx - rowW / 2 + q * (S + G);
      s.y = gridTop + r * (S + G);
      s.cx = s.x + S / 2;
      s.cy = s.y + S / 2;
    });
  });
  const step = rowsN <= 3 ? 0.5 : 0.25;
  let B = Math.max(4.0, Math.ceil((2.5 + (rowsN - 1) * step + 0.5) * 2) / 2);
  const B0 = B;

  // El orden de las rondas lo decidió taki-core; aquí solo se anima.
  const left = teams.map((tm) => tm.songs.map((_, j) => j));
  const rounds: RoundPlan[] = [];
  const drawn = game.rounds.filter((r) => !r.tiebreak);
  for (const round of drawn) {
    const c = col(round.itemId);
    if (!c) continue;
    const r = rounds.length;
    const { ti, j: pick } = c;
    const cand = left[ti];
    const at = cand.indexOf(pick);
    if (at >= 0) cand.splice(at, 1);
    const rel = r === 0 ? [0, 0.2, 0.4, 0.6, 0.85, 1.1, 1.5] : r === 1 ? [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0] : [0.15, 0.25, 0.35, 0.5];
    const opts = cand.concat([pick]);
    // De atrás para adelante: termina en la elegida, el salto anterior es otra y nunca repite seguido.
    const seq = rel.map(() => pick);
    if (opts.length > 1)
      for (let h = rel.length - 2; h >= 0; h--) {
        const ok = opts.filter((o) => o !== seq[h + 1]);
        seq[h] = ok[Math.floor(rnd() * ok.length)];
      }
    const hops = rel.map((d, h) => ({ t: B + d, s: seq[h] }));
    const land = B + rel[rel.length - 1];
    rounds.push({ ti, pick, hops, land, start: r === 0 ? B0 : rounds[r - 1].land + (r === 1 ? 0.25 : 0) });
    B = r === 0 ? land + 0.5 : land;
  }
  const R = rounds.length;
  const ev: Ev[] = [];
  rounds.forEach((rd, ri) => rd.hops.forEach((h, k2) => ev.push({ t: h.t, ti: rd.ti, s: h.s, ri, land: k2 === rd.hops.length - 1 })));
  const lastLand = R ? rounds[R - 1].land : B0,
    F = lastLand + 0.5,
    D = F + 2.0;

  // La lista final: una fila hasta 4 rondas; dos filas de 5 a 8.
  const rowsF = R <= 4 ? 1 : 2,
    perRow = Math.max(1, Math.ceil(R / rowsF)),
    gap = rowsF === 1 ? 40 : 32;
  const SF = Math.floor(rowsF === 1 ? Math.min(200, (W - (perRow - 1) * gap) / perRow) : Math.min(110, (W - (perRow - 1) * gap) / perRow));
  const topF = rowsF === 1 ? 150 + (200 - SF) / 2 : 108;
  const slots = rounds.map((_, r) => {
    const row = Math.floor(r / perRow),
      q = r % perRow,
      inRow = Math.min(perRow, R - row * perRow),
      rowW = inRow * SF + (inRow - 1) * gap;
    return { x: 640 - rowW / 2 + q * (SF + gap), y: topF + row * (SF + 52 + 20) };
  });
  return { teams, S, G, colW, gridTop, rowsN, step, B0, rounds, ev, lastLand, F, D, R, rowsF, SF, slots };
}
type Plan = ReturnType<typeof drawPlan>;

function schedule(P: Plan) {
  return (ctx: BaseAudioContext, T0: number) => {
    const k = soundKit(ctx, T0);
    const { B0, F, ev, rowsN, step } = P;
    // Intro: sube la tensión y el punto cae («plac»).
    k.riser(0, 1.5);
    [0, 0.5, 1.0].forEach((t) => k.kick(t, 0.45));
    k.kick(1.5, 1.2);
    k.clap(1.5, 1);
    k.boom(1.5, 0.6);
    k.stab(1.5, 130.8);
    // Aparecen las canciones: pulso con bombo, platillo a contratiempo y un barrido por fila.
    for (let t = 2.0; t < B0; t += 0.5) {
      k.kick(t, 0.8);
      k.hat(t + 0.25);
    }
    for (let r = 0; r < rowsN; r++) k.whoosh(2.3 + r * step, 0.3, 0.3);
    k.riser(B0 - 0.5, B0, 0.25);
    // Las rondas: bombo en cada pulso, un tic en cada flash (cada vez más agudo) y el «plac» al caer.
    for (let t = B0; t < F - 0.5; t += 0.5) k.kick(t, 0.75);
    ev.forEach((e, i) => {
      if (e.land) {
        k.kick(e.t, 1.3);
        k.clap(e.t, 1.2);
        k.stab(e.t, STAB[e.ri % STAB.length]);
        k.boom(e.t, 0.35);
      } else k.tick(e.t, 800 * Math.pow(1.04, Math.min(i, 30)));
    });
    // Redoble antes del final y el golpe más fuerte.
    [0, 0.12, 0.22, 0.3, 0.36, 0.41, 0.45, 0.48].forEach((d, i) => k.clap(F - 0.48 + d * 0.95, 0.25 + i * 0.08));
    k.riser(F - 0.45, F, 0.5);
    k.kick(F, 1.5);
    k.clap(F, 1.3);
    k.boom(F, 1);
    k.stab(F, 130.8, 0.4, 1.2);
    k.kick(F + 0.5, 0.6);
    k.hat(F + 0.75);
    k.bell(F + 1.35);
    k.pad(F + 1.0, 1.4, 130.8);
  };
}

/** Un cuadro de la animación. `target`: dónde queda el punto de la «ı» del logo. */
function frame(P: Plan, t: number, target: { x: number; y: number }) {
  const { teams, S, gridTop, colW, step, B0, rounds, ev, lastLand, F, D, R, rowsF, SF, slots } = P;
  const { pr, eo, sp, lerp } = easing(t);
  const Lend = lastLand + 0.1;
  const song = (ti: number, s: number) => teams[ti].songs[s];
  // Al caer: rebota grande y se queda un poquito más grande que las demás.
  const growAt = (lt: number) => {
    const x = t - lt;
    return x <= 0 ? 1 : 1 + 0.06 * Math.min(sp(lt), 1.05) + 0.12 * Math.exp(-8 * x);
  };
  const pad = Math.max(12, Math.round(S * 0.15));

  // Cámara: empuja un poco en cada escena y sigue a la columna de la ronda.
  const scenes: [number, number, number][] = [
    [0, 2, 640],
    [2, B0, 640],
    ...rounds.map((rd, r): [number, number, number] => [rd.start, r + 1 < R ? rounds[r + 1].start : Lend, teams[rd.ti].cx]),
    [Lend, D + 0.01, 640],
  ];
  let si = scenes.findIndex((s) => t < s[1]);
  if (si < 0) si = scenes.length - 1;
  const sc = scenes[si],
    prevX = si > 0 ? scenes[si - 1][2] : 640;
  const zoom = 1 + (0.12 * (si + pr(sc[0], sc[1]))) / scenes.length;
  const ox = lerp(prevX, sc[2], eo(pr(sc[0], sc[0] + 0.4)));
  const camera = `position:absolute;inset:0;transform:scale(${zoom.toFixed(4)});transform-origin:${ox.toFixed(1)}px 360px`;

  // Gancho: «¿Qué cantamos hoy?» entra palabra por palabra y el punto lo parte.
  const words = ["¿Qué", "cantamos", "hoy?"].map((text, i) => {
    const enter = Math.min(sp(0.5 * i), 1.06),
      out = eo(pr(1.5 + 0.05 * i, 1.85 + 0.05 * i));
    const y = (1 - enter) * 100 - out * 110,
      x = (i - 1) * 140 * out;
    return { text, style: `display:inline-block;transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}%);color:${i === 2 ? PINK : INK}` };
  });

  // El marcador: el hilo de toda la animación.
  let cur = -1;
  for (let i = 0; i < ev.length; i++) if (ev[i].t <= t) cur = i;
  const lineY = gridTop - 20,
    lineW = Math.min(1000, teams.length * (colW + 40));
  const first = ev.length ? song(ev[0].ti, ev[0].s) : { cx: 640, cy: 360 },
    tg = target,
    rest = { x: 640, y: tg.y - 40 };
  let d = { cx: 640, cy: -40, w: 22, h: 22, ring: 0, blur: 0, show: true };
  if (t < 1.0) d.show = false;
  else if (t < 1.5) {
    const p = pr(1.0, 1.5);
    d.cy = lerp(-40, 362, p * p);
  } else if (t < 2.0) {
    const x = t - 1.5,
      a = 0.55 * Math.exp(-8 * x) * Math.cos(14 * x);
    d.cy = 362;
    d.w = 22 * (1 + a);
    d.h = 22 * (1 - a * 0.6);
  } else if (t < B0 - 0.5) {
    const p = eo(pr(2.0, 2.4));
    d.cy = lerp(362, lineY, p);
    d.w = lerp(22, lineW, p);
    d.h = lerp(22, 5, p);
  } else if (t < B0) {
    const p = eo(pr(B0 - 0.5, B0));
    d.cx = lerp(640, first.cx, p);
    d.cy = lerp(lineY, first.cy, p);
    d.w = lerp(lineW, S + pad, p);
    d.h = lerp(5, S + pad, p);
    d.ring = p;
  } else if (t < Lend) {
    let pos = { cx: first.cx, cy: first.cy },
      moving = 0;
    for (let i = 1; i < ev.length; i++) {
      const dur = Math.min(0.25, (ev[i].t - ev[i - 1].t) * 0.5),
        st = ev[i].t - dur,
        b = song(ev[i].ti, ev[i].s);
      if (t >= ev[i].t) {
        pos = { cx: b.cx, cy: b.cy };
        continue;
      }
      if (t > st) {
        const p2 = eo((t - st) / dur),
          a = song(ev[i - 1].ti, ev[i - 1].s);
        pos = { cx: lerp(a.cx, b.cx, p2), cy: lerp(a.cy, b.cy, p2) };
        moving = Math.sin(Math.PI * p2);
      }
      break;
    }
    const e = ev[cur],
      g = e && e.land ? growAt(e.t) : 1;
    d = { cx: pos.cx, cy: pos.cy, w: S * g + pad, h: S * g + pad, ring: 1, blur: moving * 4, show: true };
  } else if (t < F + 1.0) {
    const p = eo(pr(Lend, F)),
      e = ev[ev.length - 1],
      a = e ? song(e.ti, e.s) : first,
      g = (e ? growAt(e.t) : 1) * S + pad;
    const pulse = t >= F ? 1 + 0.25 * Math.exp(-9 * (t - F)) : 1;
    d = {
      cx: lerp(a.cx, rest.x, p),
      cy: lerp(a.cy, rest.y, p),
      w: lerp(g, 22, p) * pulse,
      h: lerp(g, 22, p) * pulse,
      ring: 1 - p,
      blur: 0,
      show: true,
    };
  } else if (t < F + 1.35) {
    const p = eo(pr(F + 1.0, F + 1.35));
    d = {
      cx: lerp(rest.x, tg.x, p),
      cy: lerp(rest.y, tg.y, p) - Math.sin(Math.PI * p) * 70,
      w: lerp(22, 15, p),
      h: lerp(22, 15, p),
      ring: 0,
      blur: Math.sin(Math.PI * p) * 3,
      show: true,
    };
  } else d.show = false;
  const ring = d.ring,
    bw = S < 110 ? 3 : 4;
  const dot =
    `position:absolute;left:${(d.cx - d.w / 2).toFixed(1)}px;top:${(d.cy - d.h / 2).toFixed(1)}px;width:${d.w.toFixed(1)}px;height:${d.h.toFixed(1)}px;box-sizing:border-box;border-radius:${lerp(999, S < 110 ? 18 : 24, ring).toFixed(0)}px;` +
    `background:${ca(PINK, 1 - ring)};border:${(bw * ring).toFixed(2)}px solid ${PINK};opacity:${d.show ? 1 : 0}` +
    (d.blur > 0.2 ? `;filter:blur(${d.blur.toFixed(1)}px)` : "");

  // Encabezados de cada equipo.
  const out = eo(pr(Lend, Lend + 0.3));
  const heads = teams.map((tm, i) => {
    const n = tm.songs.length,
      y = (1 - Math.min(sp(2.4 + 0.08 * i), 1.05)) * 100 - out * 110;
    return {
      name: tm.name,
      color: tm.color,
      count: n === 0 ? "no propuso" : n === 1 ? "1 propuesta" : n + " propuestas",
      box: `position:absolute;top:${gridTop - 44}px;left:${(tm.cx - colW / 2).toFixed(1)}px;width:${colW.toFixed(1)}px;display:flex;justify-content:center`,
      inner: `display:inline-flex;align-items:center;gap:8px;white-space:nowrap;transform:translateY(${y.toFixed(1)}%)`,
    };
  });

  // Un equipo sin propuestas igual aparece: canta en todas las rondas.
  const empties = teams
    .filter((tm) => !tm.songs.length)
    .map((tm) => {
      const rv = Math.min(sp(2.5), 1.04),
        w = Math.min(colW, 2 * S + 12),
        h = Math.max(S, 120);
      return {
        key: tm.name,
        style:
          `position:absolute;box-sizing:border-box;left:${(tm.cx - w / 2).toFixed(1)}px;top:${gridTop}px;width:${w.toFixed(1)}px;height:${h}px;border-radius:16px;border:1.5px dashed ${wa(0.28)};display:flex;align-items:center;justify-content:center;text-align:center;padding:12px;` +
          `clip-path:inset(0 0 ${(Math.max(0, 1 - rv) * 100).toFixed(1)}% 0 round 16px);opacity:${t < B0 ? 1 : 0.6};transform:scaleY(${(1 - out).toFixed(3)})`,
      };
    });

  // Carátulas: se revelan por filas, se iluminan al pasar el marcador y las elegidas se van a la lista.
  const hover = cur >= 0 && t >= B0 && t < Lend ? ev[cur] : null;
  const covers: { key: string; alt: string; src: string | null; num: string | number; badge: string; style: string }[] = [];
  teams.forEach((tm, i) =>
    tm.songs.forEach((s, j) => {
      const r = rounds.findIndex((rd) => rd.ti === i && rd.pick === j),
        landT = r >= 0 ? rounds[r].land : Infinity;
      const rv = Math.min(sp(2.5 + step * s.row), 1.04);
      let x = s.x,
        y = s.y,
        w = S,
        op = 1,
        br = 1,
        sy = 1,
        ringOn = false;
      if (t >= B0 && t < Lend) {
        if (t >= landT) {
          const g = growAt(landT);
          w = S * g;
          x = s.cx - w / 2;
          y = s.cy - w / 2;
          br = 1 + 0.9 * Math.exp(-10 * (t - landT));
          ringOn = true;
        } else if (hover && hover.ti === i) {
          const on = hover.s === j;
          br = on ? 1.18 : 0.6;
          op = on ? 1 : 0.6;
        } else {
          op = 0.45;
          br = 0.8;
        }
      }
      if (t >= Lend) {
        if (r < 0) {
          sy = 1 - eo(pr(Lend, Lend + 0.4));
          op = 0.28;
        } else {
          const g0 = 1.06,
            p = Math.min(sp(F + 0.05 * r), 1.04),
            sl = slots[r];
          w = lerp(S * g0, SF, p);
          x = lerp(s.cx - (S * g0) / 2, sl.x, p);
          y = lerp(s.cy - (S * g0) / 2, sl.y, p);
          ringOn = true;
        }
      }
      const bs = Math.max(22, Math.round(S * 0.2)),
        bOn = t >= landT && t < F + 0.1;
      const bsc = bOn ? Math.min(sp(landT + 0.05), 1.08) * (1 - pr(F - 0.1, F + 0.1)) : 0;
      const rad = w < 110 ? 12 : 16;
      covers.push({
        key: `${i}-${j}`,
        alt: s.t,
        src: s.src,
        num: r >= 0 ? r + 1 : "",
        badge: `position:absolute;left:7px;top:7px;width:${bs}px;height:${bs}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${tm.color};color:${ON};font-weight:800;font-size:${Math.round(bs * 0.55)}px;transform:scale(${bsc.toFixed(3)})`,
        style:
          `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${w.toFixed(1)}px;border-radius:${rad}px;opacity:${op};filter:brightness(${br.toFixed(2)});transform:translateY(${((1 - rv) * 24).toFixed(1)}px) scaleY(${sy.toFixed(3)});clip-path:inset(0 0 ${(Math.max(0, 1 - rv) * 100).toFixed(1)}% 0 round ${rad}px)` +
          (ringOn ? `;box-shadow:0 0 0 3px ${tm.color},0 14px 30px var(--shade)` : ""),
      });
    }),
  );

  // Final: las elegidas en orden de ronda, con su título.
  const big = rowsF === 1;
  const finals = rounds.map((rd, r) => {
    const a = Math.min(sp(F + 0.15 + 0.06 * r), 1.05),
      b = Math.min(sp(F + 0.25 + 0.06 * r), 1.05),
      sl = slots[r],
      tm = teams[rd.ti];
    return {
      key: r,
      title: tm.songs[rd.pick].t,
      sub: "Ronda " + (r + 1) + " · " + tm.name,
      box: `position:absolute;top:${(sl.y + SF + 8).toFixed(1)}px;left:${(sl.x - 16).toFixed(1)}px;width:${SF + 32}px;display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center`,
      h1: `height:${big ? 28 : 20}px;width:100%`,
      font: `font-size:${big ? 22 : 15}px;letter-spacing:-.01em`,
      subStyle: `color:${tm.color};font-size:${big ? 13 : 11}px`,
      inner: `display:block;transform:translateY(${((1 - a) * 100).toFixed(1)}%)`,
      inner2: `display:block;transform:translateY(${((1 - b) * 100).toFixed(1)}%)`,
    };
  });

  // Flashes: la carátula del marcador, grande y borrosa detrás de todo (corte seco en cada salto).
  let flash: { src: string; style: string } | null = null;
  if (t >= B0 && t < F + 1.2 && cur >= 0) {
    const e = t < Lend ? ev[cur] : ev[ev.length - 1],
      kk = Math.exp(-7 * (t - ev[cur].t));
    const src = song(e.ti, e.s).src;
    if (src)
      flash = {
        src,
        style: `position:absolute;inset:-60px;width:1400px;height:840px;object-fit:cover;filter:blur(36px) saturate(1.4) brightness(${(0.55 + 0.5 * kk).toFixed(2)});opacity:${(0.5 * (1 - eo(pr(F + 0.8, F + 1.2)))).toFixed(2)}`,
      };
  }

  // El logo: el punto vuelve a ser la «ı».
  const L0 = F + 1.0;
  const lg = (k: number) => `display:inline-block;transform:translateY(${((1 - Math.min(sp(L0 + 0.06 * k), 1.05)) * 100).toFixed(1)}%)`;
  const ds = t >= L0 + 0.35 ? Math.min(sp(L0 + 0.35), 1.08) : 0;
  const iDot = `position:absolute;left:50%;top:14px;width:15px;height:15px;margin-left:-7.5px;border-radius:50%;background:${PINK};transform:scale(${ds.toFixed(3)});opacity:${t >= L0 + 0.35 ? 1 : 0}`;
  const cantar = `display:inline-block;color:${PINK};transform:translateY(${((1 - Math.min(sp(L0 + 0.45), 1.05)) * 100).toFixed(1)}%)`;
  return { camera, words, dot, heads, empties, covers, finals, flash, cantar, iDot, logoA: lg(0), logoB: lg(1) + ";position:relative" };
}

export function TvDraw({ t: taki, game }: { t: Taki; game: TeamGame }) {
  const P = useMemo(() => drawPlan(game), [game.seed, game.rounds.length, game.proposals.length]);
  const t = useTimeline(P.D, schedule(P), String(game.seed));
  const stage = useRef<HTMLDivElement>(null);
  const iEl = useRef<HTMLSpanElement>(null);
  const target = useRef({ x: 690, y: 492 });
  // Dónde queda el punto de la «ı» del logo (sin la cámara: offsets, no getBoundingClientRect).
  useLayoutEffect(() => {
    let el: HTMLElement | null = iEl.current;
    if (!el || !stage.current) return;
    let x = 0,
      y = 0;
    const w = el.offsetWidth;
    while (el && el !== stage.current) {
      x += el.offsetLeft;
      y += el.offsetTop;
      el = el.offsetParent as HTMLElement | null;
    }
    target.current = { x: x + w / 2, y: y + 22 };
  }, []);
  // Al terminar, pasa sola a «Así va la noche».
  const done = t >= P.D;
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => taki.client.send({ type: "teamsNext" }), 1500);
    return () => clearTimeout(id);
  }, [done]);

  const v = frame(P, t, target.current);
  return (
    <Board orbs={false} dim stageRef={stage} testId="tv-teams-draw">
      {v.flash && <img alt="" aria-hidden="true" src={v.flash.src} style={sx(v.flash.style)} />}
      <div style={sx(v.camera)}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", justifyContent: "center", gap: 26 }}>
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
        {v.heads.map((h) => (
          <div key={h.name} style={sx(h.box)}>
            <span className="mask" style={{ height: 26 }}>
              <span style={sx(h.inner)}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: h.color }} />
                <b style={{ fontSize: 18 }}>{h.name}</b>
                <span style={{ fontSize: 14, color: SOFT }}>{h.count}</span>
              </span>
            </span>
          </div>
        ))}
        {v.empties.map((e) => (
          <div key={e.key} style={sx(e.style)}>
            <span style={{ fontSize: 14, lineHeight: "19px", color: SOFT }}>
              No propuso.
              <br />
              Canta igual en todas las rondas.
            </span>
          </div>
        ))}
        {v.covers.map((c) => (
          <div key={c.key} className="cv" style={sx(c.style)}>
            {c.src ? <img alt={c.alt} src={c.src} /> : <div className="ph" aria-label={c.alt} />}
            <span style={sx(c.badge)}>{c.num}</span>
          </div>
        ))}
        {v.finals.map((f) => (
          <div key={f.key} style={sx(f.box)}>
            <span className="mask" style={sx(f.h1)}>
              <span style={sx(f.inner)}>
                <b className="ell" style={sx(f.font)}>
                  {f.title}
                </b>
              </span>
            </span>
            <span className="mask" style={{ height: 18 }}>
              <span style={sx(f.inner2)}>
                <span className="lbl ell" style={sx(f.subStyle)}>
                  {f.sub}
                </span>
              </span>
            </span>
          </div>
        ))}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 470,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
          }}
        >
          <div style={{ display: "flex" }}>
            <span className="mask disp" style={{ height: 96, fontSize: 88, lineHeight: "96px", fontWeight: 700, letterSpacing: "-.05em" }}>
              <span style={sx(v.logoA)}>tak</span>
            </span>
            <span className="mask disp" style={{ height: 96, fontSize: 88, lineHeight: "96px", fontWeight: 700, position: "relative" }}>
              <span ref={iEl} style={sx(v.logoB)}>
                ı<span style={sx(v.iDot)} />
              </span>
            </span>
          </div>
          <span className="mask disp" style={{ height: 52, fontSize: 44, lineHeight: "52px", fontWeight: 700, letterSpacing: "-.03em" }}>
            <span style={sx(v.cantar)}>¡A cantar!</span>
          </span>
        </div>
        <div aria-hidden="true" style={sx(v.dot)} />
      </div>
    </Board>
  );
}
