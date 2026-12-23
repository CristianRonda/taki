// «Armando tu trivia» (canvas «TV-Armando»): la pared de carátulas del filtro, el
// marcador rosado salta entre ellas y cada carta que cae se voltea con su tipo de
// pregunta. Al final, el punto vuelve a la «ı» del logo: ¡A jugar!
import type { RoomView, TriviaGame } from "@taki/protocol";
import { useMemo } from "react";
import { listJoin } from "../../lib/teams";
import { KIND, loadingPlan } from "../../lib/trivia";
import { ca, easing, INK, ON, PINK, seeded, SOFT, sx, useTimeline, wa } from "../teams/anim";
import { Board } from "../teams/Board";

const S = 100,
  G = 12;

function plan(g: TriviaGame) {
  const n = g.lineup.length;
  const { lands, F, D } = loadingPlan(n);
  const covers = g.wall.length ? g.wall.slice(0, 20) : [];
  const wall = covers.map((src, i) => {
    const r = Math.floor(i / 10),
      q = i % 10;
    const x = 86 + q * (S + G),
      y = 150 + r * (S + G);
    return { src, row: r, x, y, cx: x + S / 2, cy: y + S / 2 };
  });
  // Cada carta sale de su carátula en la pared (o de una libre si no tiene).
  const used = new Set<number>();
  const pick = g.lineup.map((c) => {
    let i = c.cover ? wall.findIndex((w, j) => w.src === c.cover && !used.has(j)) : -1;
    if (i < 0) i = wall.findIndex((_, j) => !used.has(j));
    if (i < 0) i = 0;
    used.add(i);
    return i;
  });
  const SS = Math.min(84, Math.floor((1280 - 2 * 81 - (n - 1) * 10) / Math.max(1, n)));
  const SG = 10;
  const x0 = 640 - (n * SS + (n - 1) * SG) / 2;
  const slot = (k: number) => ({ x: x0 + k * (SS + SG), y: 420 });
  const rnd = seeded(11 + n);
  const ev: { t: number; i: number; land: boolean; k?: number }[] = [];
  if (wall.length > 1)
    lands.forEach((Lk, k) => {
      const dt = k ? Lk - lands[k - 1] : 0.5;
      const free = wall.map((_, i) => i).filter((i) => pick.indexOf(i) < 0 || pick.indexOf(i) > k);
      for (const f of [0.66, 0.33]) {
        if (!free.length) break;
        let i: number;
        let guard = 0;
        do i = free[Math.floor(rnd() * free.length)];
        while (ev.length && ev[ev.length - 1].i === i && guard++ < 6);
        ev.push({ t: Lk - dt * f, i, land: false });
      }
      ev.push({ t: Lk, i: pick[k], land: true, k });
    });
  return { n, lands, F, D, wall, pick, SS, slot, ev };
}

type Plan = ReturnType<typeof plan>;

const STAB = [146.8, 164.8, 196, 220, 246.9, 261.6, 293.7, 329.6];

function sounds(P: Plan) {
  return (ctx: BaseAudioContext, T0: number) => {
    const out = ctx.createDynamicsCompressor();
    out.threshold.value = -16;
    out.ratio.value = 4;
    const master = ctx.createGain();
    master.gain.value = 0.6;
    out.connect(master);
    master.connect(ctx.destination);
    const rev = ctx.createConvolver(),
      ir = ctx.createBuffer(2, ctx.sampleRate * 1.6, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    rev.buffer = ir;
    const send = ctx.createGain();
    send.gain.value = 0.25;
    send.connect(rev);
    rev.connect(out);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    {
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const at = (t: number) => T0 + t;
    const env = (g: GainNode, t: number, peak: number, dec: number) => {
      g.gain.setValueAtTime(0.0001, at(t));
      g.gain.exponentialRampToValueAtTime(peak, at(t) + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at(t) + dec);
    };
    const src = (t: number, dur: number) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.start(at(t));
      s.stop(at(t) + dur);
      return s;
    };
    const osc = (t: number, type: OscillatorType, hz: number, g: AudioNode, dur: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz;
      o.connect(g);
      o.start(at(t));
      o.stop(at(t) + dur);
      return o;
    };
    const kick = (t: number, v = 1) => {
      const g = ctx.createGain();
      env(g, t, v, 0.45);
      g.connect(out);
      const o = osc(t, "sine", 160, g, 0.5);
      o.frequency.setValueAtTime(160, at(t));
      o.frequency.exponentialRampToValueAtTime(42, at(t) + 0.13);
    };
    const clap = (t: number, v = 1) => {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 1700;
      const g = ctx.createGain();
      env(g, t, v, 0.22);
      src(t, 0.3).connect(f);
      f.connect(g);
      g.connect(out);
      g.connect(send);
    };
    const tick = (t: number, hz: number, v = 0.35) => {
      const f = ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = 1100;
      const g = ctx.createGain();
      env(g, t, v, 0.06);
      f.connect(g);
      g.connect(out);
      osc(t, "square", hz, f, 0.08);
    };
    const swish = (t: number, v = 0.25) => {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 2;
      f.frequency.setValueAtTime(600, at(t));
      f.frequency.exponentialRampToValueAtTime(4000, at(t) + 0.2);
      const g = ctx.createGain();
      env(g, t, v, 0.22);
      src(t, 0.25).connect(f);
      f.connect(g);
      g.connect(out);
    };
    const riser = (a: number, b: number, v = 0.4) => {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 4;
      f.frequency.setValueAtTime(300, at(a));
      f.frequency.exponentialRampToValueAtTime(7000, at(b));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, at(a));
      g.gain.linearRampToValueAtTime(v, at(b));
      g.gain.linearRampToValueAtTime(0.0001, at(b) + 0.03);
      src(a, b - a + 0.05).connect(f);
      f.connect(g);
      g.connect(out);
    };
    const stab = (t: number, root: number, v = 0.28, dec = 0.6) => {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(4200, at(t));
      lp.frequency.exponentialRampToValueAtTime(380, at(t) + dec);
      const g = ctx.createGain();
      env(g, t, v, dec);
      lp.connect(g);
      g.connect(out);
      g.connect(send);
      [1, 1.26, 1.5, 2].forEach((m) => osc(t, "sawtooth", root * m, lp, dec + 0.05));
    };
    const boom = (t: number, v = 1) => {
      const g = ctx.createGain();
      env(g, t, v, 1.4);
      g.connect(out);
      const o = osc(t, "sine", 70, g, 1.5);
      o.frequency.exponentialRampToValueAtTime(28, at(t) + 1.2);
    };
    const bell = (t: number) => {
      for (const [hz, v] of [
        [1318.5, 0.2],
        [1975.5, 0.1],
        [2637, 0.07],
      ]) {
        const g = ctx.createGain();
        env(g, t, v, 1.5);
        g.connect(out);
        g.connect(send);
        osc(t, "sine", hz, g, 1.6);
      }
    };
    const { ev, F } = P;
    riser(0, 1.4);
    [0, 0.5, 1.0].forEach((t) => kick(t, 0.4));
    kick(1.4, 1.1);
    clap(1.4, 0.9);
    stab(1.4, 130.8);
    swish(1.8);
    swish(2.0);
    for (let t = 2.0; t < F - 0.1; t += 0.5) kick(t, 0.7);
    ev.forEach((e, n) => {
      if (e.land) {
        kick(e.t, 1.2);
        clap(e.t, 1);
        stab(e.t, STAB[(e.k ?? 0) % 8]);
        tick(e.t + 0.42, 2400, 0.15);
      } else tick(e.t, 800 * Math.pow(1.03, Math.min(n, 36)));
    });
    riser(F - 0.45, F, 0.45);
    kick(F, 1.5);
    clap(F, 1.2);
    boom(F, 1);
    stab(F, 130.8, 0.38, 1.1);
    bell(F + 0.95);
  };
}

function filterText(room: RoomView, g: TriviaGame) {
  const f = g.settings.filter;
  const what =
    f.by === "all"
      ? "Todo un poco"
      : f.by === "decade"
        ? `Los ${Number(f.value) >= 2000 ? f.value : String(Number(f.value) % 100)}`
        : f.by === "sung"
          ? f.value === "best"
            ? "Con récord"
            : "Lo cantado"
          : f.value;
  const who = g.settings.versus
    ? `${g.teams.length} ${g.teams.length === 1 ? "jugador" : "jugadores"}`
    : listJoin(g.teams.map((t) => t.name));
  void room;
  return { what, who };
}

export function TvLoading({ room, g }: { room: RoomView; g: TriviaGame }) {
  const P = useMemo(() => plan(g), [g.lineup.length, g.wall.length]);
  const ready = P.n > 0;
  const t = useTimeline(ready ? P.D : 60, ready ? sounds(P) : null, `trivia-load-${P.n}-${g.wall.length}`);
  const { cl, pr, eo, sp, lerp } = easing(ready ? t : Math.min(t, 2.4));
  const { lands, F, wall, pick, SS, slot, ev } = P;
  const px = (v: number) => v.toFixed(1) + "px";
  const up = eo(pr(1.4, 1.9));
  const titleBox = `position:absolute;left:0;right:0;top:250px;display:flex;justify-content:center;gap:22px;transform-origin:640px 0;transform:translateY(${px(-214 * up)}) scale(${lerp(1, 0.5, up).toFixed(3)})`;
  const words = ["Armando", "tu", "trivia"].map((text, i) => ({
    text,
    style: `display:inline-block;transform:translateY(${((1 - Math.min(sp(0.45 * i), 1.06)) * 100).toFixed(1)}%);color:${i === 2 ? PINK : INK}`,
  }));
  const subIn = Math.min(sp(1.75), 1.04),
    out = ready ? eo(pr(F, F + 0.4)) : 0;
  const subBox = `position:absolute;left:86px;right:86px;top:96px;display:flex;align-items:center;justify-content:space-between;opacity:${(subIn * (1 - out)).toFixed(3)};transform:translateY(${px((1 - subIn) * 16)})`;
  let cur = -1;
  for (let i = 0; i < ev.length; i++) if (ev[i].t <= t) cur = i;
  const landed = lands.filter((L) => t >= L).length;
  const fall = ready ? eo(pr(F, F + 0.5)) : 0;
  const wallOut = wall.map((c, i) => {
    const rv = Math.min(sp(1.8 + 0.2 * c.row), 1.04),
      k = pick.indexOf(i),
      gone = ready && k >= 0 && t >= lands[k];
    const hov = cur >= 0 && t < F && ev[cur].i === i && !gone;
    let op = t >= 2.6 && t < F ? 0.55 : 1,
      br = 1;
    if (hov) {
      op = 1;
      br = 1.2;
    }
    if (gone) op = 0.14;
    if (ready && t >= F) op = (gone ? 0.14 : 0.55) * (1 - fall);
    return {
      src: c.src,
      style: `left:${px(c.x)};top:${px(c.y)};width:${S}px;height:${S}px;border-radius:14px;opacity:${op.toFixed(2)};filter:brightness(${br});transform:translateY(${px((1 - rv) * 24 + fall * (160 + c.row * 40))});clip-path:inset(0 0 ${(Math.max(0, 1 - rv) * 100).toFixed(1)}% 0 round 14px)`,
    };
  });
  const deckUp = ready ? Math.min(sp(F + 0.1), 1.03) : 0,
    deckY = -150 * deckUp;
  const slotIn = Math.min(sp(2.4), 1.04);
  const slots = g.lineup.map((_, k) => {
    const s = slot(k);
    return `position:absolute;box-sizing:border-box;left:${px(s.x)};top:${px(s.y + deckY)};width:${SS}px;height:${SS}px;border-radius:12px;border:1.5px dashed ${wa(0.24)};opacity:${(slotIn * (1 - out)).toFixed(2)};transform:scale(${(0.6 + 0.4 * slotIn).toFixed(3)})`;
  });
  const cards: { key: number; src?: string; back: boolean; num: number; kind: string; face: string; style: string }[] = [];
  g.lineup.forEach((lc, k) => {
    const L = lands[k];
    if (!ready || t < L) return;
    const c = wall[pick[k]] ?? { cx: 640, cy: 200, src: "" };
    const s = slot(k),
      p = eo(pr(L, L + 0.35)),
      f = pr(L + 0.35, L + 0.62);
    const w = lerp(S * 1.12, SS, p),
      x = lerp(c.cx, s.x + SS / 2, p) - w / 2,
      y = lerp(c.cy, s.y + SS / 2, p) - w / 2 - Math.sin(Math.PI * p) * 40 + (t >= F ? deckY : 0);
    const back = f >= 0.5,
      sxs = Math.abs(Math.cos(Math.PI * f)),
      col = KIND[lc.kind].color;
    const pulse =
      t >= F ? 1 + 0.08 * Math.exp(-6 * Math.max(0, t - F - 0.05 * k)) * Math.sin(Math.min(Math.PI, (t - F - 0.05 * k) * 9)) : 1;
    cards.push({
      key: k,
      src: c.src,
      back,
      num: k + 1,
      kind: KIND[lc.kind].short,
      face: `width:100%;height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:${ON};background:radial-gradient(circle at 30% 20%,${wa(0.55)},transparent 45%),${col}`,
      style: `left:${px(x)};top:${px(y)};width:${px(w)};height:${px(w)};border-radius:12px;transform:scaleX(${sxs.toFixed(3)}) scale(${pulse.toFixed(3)});box-shadow:0 0 0 3px ${back ? col : PINK},0 14px 30px ${ca("var(--shade)", 0.55)}`,
    });
  });
  // El marcador rosado.
  const tg = { x: 690, y: 492 };
  let d = { cx: 640, cy: -40, w: 22, h: 22, ring: 0, blur: 0, show: false };
  if (ev.length && t >= 2.2 && t < ev[0].t) {
    const p = pr(2.2, ev[0].t);
    d = { cx: lerp(640, wall[ev[0].i].cx, p), cy: lerp(-30, wall[ev[0].i].cy, p * p), w: 22, h: 22, ring: 0, blur: 0, show: true };
  } else if (cur >= 0 && t < F) {
    const e = ev[cur],
      b = wall[e.i],
      nx = ev[cur + 1];
    let cx = b.cx,
      cy = b.cy,
      moving = 0;
    if (nx && nx.t < F) {
      const st = nx.t - Math.min(0.12, (nx.t - e.t) * 0.5);
      if (t > st) {
        const q = eo((t - st) / (nx.t - st)),
          a = wall[nx.i];
        cx = lerp(b.cx, a.cx, q);
        cy = lerp(b.cy, a.cy, q);
        moving = Math.sin(Math.PI * q);
      }
    }
    const gr = e.land ? 1 + 0.18 * Math.exp(-9 * (t - e.t)) : 1;
    d = { cx, cy, w: (S + 14) * gr, h: (S + 14) * gr, ring: 1, blur: moving * 4, show: true };
  } else if (ready && t >= F && t < F + 0.95) {
    const s = slot(P.n - 1),
      sx0 = s.x + SS / 2,
      sy = s.y + SS / 2 + deckY,
      p = eo(pr(F + 0.55, F + 0.95));
    d = {
      cx: lerp(sx0, tg.x, p),
      cy: lerp(sy, tg.y, p) - Math.sin(Math.PI * p) * 90,
      w: lerp(22, 15, p),
      h: lerp(22, 15, p),
      ring: 0,
      blur: Math.sin(Math.PI * p) * 3,
      show: t >= F + 0.45,
    };
  }
  const dot = `position:absolute;left:${px(d.cx - d.w / 2)};top:${px(d.cy - d.h / 2)};width:${px(d.w)};height:${px(d.h)};box-sizing:border-box;border-radius:${lerp(999, 20, d.ring).toFixed(0)}px;background:${ca(PINK, 1 - d.ring)};border:${(4 * d.ring).toFixed(1)}px solid ${PINK};opacity:${d.show ? 1 : 0}${d.blur > 0.2 ? `;filter:blur(${d.blur.toFixed(1)}px)` : ""}`;
  let flash: { src: string; style: string } | null = null;
  if (cur >= 0 && t < F + 0.6) {
    const e = ev[cur],
      kk = Math.exp(-7 * (t - e.t));
    flash = {
      src: wall[e.i].src,
      style: `position:absolute;inset:-60px;width:1400px;height:840px;object-fit:cover;filter:blur(40px) saturate(1.4) brightness(${(0.5 + (e.land ? 0.5 : 0.2) * kk).toFixed(2)});opacity:${(0.45 * (1 - eo(pr(F, F + 0.6)))).toFixed(2)}`,
    };
  }
  const { what, who } = filterText(room, g);
  const n = P.n || g.settings.length;
  const status = !ready
    ? `Revisando las canciones de «${what}»…`
    : t < 2.6
      ? `Revisando las canciones de «${what}»…`
      : t < 4.6
        ? `Escogiendo ${n} que no salieron en las últimas partidas…`
        : t < F
          ? "Armando opciones con tus propias canciones…"
          : `Lista: ${n} preguntas`;
  const statusBox = `position:absolute;left:0;right:0;top:${px(540 + deckY * 0.2)};display:flex;justify-content:center;align-items:center;gap:10px;font-size:16px;font-weight:600;color:${SOFT};opacity:${(Math.min(sp(2.2), 1) * (1 - (ready ? eo(pr(F + 0.3, F + 0.6)) : 0))).toFixed(2)}`;
  const spin = `width:10px;height:10px;border-radius:50%;background:${!ready || t < F ? PINK : "var(--lime)"};opacity:${!ready || t < F ? (0.5 + 0.5 * Math.abs(Math.sin(t * 5))).toFixed(2) : 1}`;
  const L0 = F + 0.6;
  const lg = (k: number) =>
    `display:inline-block;transform:translateY(${ready ? ((1 - Math.min(sp(L0 + 0.06 * k), 1.05)) * 100).toFixed(1) : 100}%)`;
  const ds = ready && t >= F + 0.95 ? Math.min(sp(F + 0.95), 1.08) : 0;
  const iDot = `position:absolute;left:50%;top:14px;width:15px;height:15px;margin-left:-7.5px;border-radius:50%;background:${PINK};transform:scale(${ds.toFixed(3)});opacity:${ready && t >= F + 0.95 ? 1 : 0}`;
  const jugar = `display:inline-block;color:${PINK};transform:translateY(${ready ? ((1 - Math.min(sp(F + 1.05), 1.05)) * 100).toFixed(1) : 100}%)`;
  void cl;
  return (
    <Board orbs={false} testId="tv-trivia-loading">
      {flash && <img alt="" aria-hidden="true" src={flash.src} style={sx(flash.style)} />}
      <div style={sx(titleBox)}>
        {words.map((w) => (
          <span
            key={w.text}
            className="mask disp"
            style={{ height: 110, fontSize: 96, lineHeight: "110px", fontWeight: 700, letterSpacing: "-.045em" }}
          >
            <span style={sx(w.style)}>{w.text}</span>
          </span>
        ))}
      </div>
      <div style={sx(subBox)}>
        <span
          className="gs"
          style={{
            height: 40,
            borderRadius: 999,
            padding: "0 18px",
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            fontSize: 15,
            color: SOFT,
          }}
        >
          {what} · <b style={{ color: INK }}>{who}</b>
        </span>
        <span className="disp" style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: PINK }}>
          {landed}/{n}
        </span>
      </div>
      {wallOut.map((c, i) => (
        <div key={i} className="tv-cv" style={sx(c.style)}>
          <img alt="" src={c.src} />
        </div>
      ))}
      {slots.map((s, i) => (
        <div key={i} aria-hidden="true" style={sx(s)} />
      ))}
      {cards.map((c) => (
        <div key={c.key} className="tv-cv" style={sx(c.style)}>
          {!c.back && c.src ? (
            <img alt="" src={c.src} />
          ) : (
            <div style={sx(c.face)}>
              <span className="disp" style={{ fontSize: Math.min(30, SS * 0.36), lineHeight: 1, fontWeight: 700 }}>
                {c.num}
              </span>
              {SS >= 60 && <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".04em" }}>{c.kind}</span>}
            </div>
          )}
        </div>
      ))}
      <div style={sx(statusBox)}>
        <span style={sx(spin)} />
        {status}
      </div>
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
            <span style={sx(lg(0))}>tak</span>
          </span>
          <span className="mask disp" style={{ height: 96, fontSize: 88, lineHeight: "96px", fontWeight: 700, position: "relative" }}>
            <span style={{ ...sx(lg(1)), position: "relative" }}>
              ı<span style={sx(iDot)} />
            </span>
          </span>
        </div>
        <span className="mask disp" style={{ height: 52, fontSize: 44, lineHeight: "52px", fontWeight: 700, letterSpacing: "-.03em" }}>
          <span style={sx(jugar)}>¡A jugar!</span>
        </span>
      </div>
      <div aria-hidden="true" style={sx(dot)} />
    </Board>
  );
}
