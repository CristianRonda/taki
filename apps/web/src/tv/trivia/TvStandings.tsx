// «Así van» (canvas «TV-Posiciones»): los puntos de la pregunta saltan al lado de
// cada uno, las barras crecen contando y, si alguien se pasa, las filas cambian de
// lugar con un «plac». Debajo sigue sonando la canción.
import type { RoomView, TriviaGame } from "@taki/protocol";
import { useMemo } from "react";
import { thousands } from "../../lib/teams";
import { current, sideColor, totalsUntil } from "../../lib/trivia";
import { ca, easing, INK, MUTED, ON, PINK, SOFT, sx, useTimeline, wa } from "../teams/anim";
import { Board } from "../teams/Board";

const D = 7.5;

function sounds(ctx: BaseAudioContext, T0: number) {
  const out = ctx.createDynamicsCompressor(),
    master = ctx.createGain();
  master.gain.value = 0.55;
  out.connect(master);
  master.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  {
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const at = (t: number) => T0 + t;
  const env = (g: GainNode, t: number, v: number, dec: number) => {
    g.gain.setValueAtTime(0.0001, at(t));
    g.gain.exponentialRampToValueAtTime(v, at(t) + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at(t) + dec);
  };
  const osc = (t: number, type: OscillatorType, hz: number, dest: AudioNode, dur: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    o.connect(dest);
    o.start(at(t));
    o.stop(at(t) + dur);
    return o;
  };
  const tick = (t: number, hz: number, v = 0.2) => {
    const g = ctx.createGain();
    env(g, t, v, 0.05);
    g.connect(out);
    osc(t, "square", hz, g, 0.06);
  };
  const pop = (t: number, hz: number) => {
    const g = ctx.createGain();
    env(g, t, 0.35, 0.25);
    g.connect(out);
    const o = osc(t, "triangle", hz, g, 0.3);
    o.frequency.exponentialRampToValueAtTime(hz * 2, at(t) + 0.08);
  };
  const plac = (t: number) => {
    const g = ctx.createGain();
    env(g, t, 1, 0.4);
    g.connect(out);
    const o = osc(t, "sine", 160, g, 0.45);
    o.frequency.exponentialRampToValueAtTime(45, at(t) + 0.12);
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 1700;
    const g2 = ctx.createGain();
    env(g2, t, 0.8, 0.2);
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.connect(f);
    f.connect(g2);
    g2.connect(out);
    s.start(at(t));
    s.stop(at(t) + 0.25);
  };
  const chord = (t: number) =>
    [523.3, 659.3, 784, 1046.5].forEach((hz, i) => {
      const g = ctx.createGain();
      env(g, t + i * 0.05, 0.16, 1.4);
      g.connect(out);
      osc(t + i * 0.05, "triangle", hz, g, 1.5);
    });
  [0.7, 0.85, 1.0].forEach((t, i) => pop(t, 440 + i * 110));
  for (let t = 1.3; t < 2.8; t += 0.07) tick(t, 900 + (t - 1.3) * 700, 0.12);
  plac(3.0);
  chord(3.7);
}

export function TvStandings({ g }: { room: RoomView; g: TriviaGame }) {
  const t = useTimeline(D, sounds, `standings-${g.total}-${g.current}`);
  const { cl, pr, eo, sp, lerp } = easing(t);
  const q = current(g);
  const before = useMemo(() => totalsUntil(g, g.current), [g.current, g.results.length]);
  const after = useMemo(() => totalsUntil(g, g.current + 1), [g.current, g.results.length]);
  // Con muchos (versus) solo caben 6 filas: los de arriba.
  const all = g.teams.map((tm, k) => ({ k, name: tm.name, color: sideColor(g, k), before: before[k] ?? 0, after: after[k] ?? 0 }));
  const rank = (key: "before" | "after") => [...all].sort((a, b) => b[key] - a[key] || a.k - b.k).map((x) => x.k);
  const r0all = rank("before"),
    r1all = rank("after");
  const keep = new Set(r1all.slice(0, 6));
  const T = all.filter((x) => keep.has(x.k));
  const r0 = r0all.filter((k) => keep.has(k)),
    r1 = r1all.filter((k) => keep.has(k));
  const N = T.length;
  const step = N <= 3 ? 124 : Math.floor(400 / N);
  const rowH = N <= 3 ? 100 : step - 14;
  const MAX = Math.max(1000, ...T.map((x) => x.after)) * 1.1;
  const count = eo(pr(1.3, 2.8));
  const swap = Math.min(sp(3.0), 1.04);
  const rowY = (i: number) => 190 + i * step;
  const rows = T.map((x, k) => {
    const a = r0.indexOf(x.k),
      b = r1.indexOf(x.k),
      y = lerp(rowY(a), rowY(b), swap);
    const enter = Math.min(sp(0.15 + 0.08 * a), 1.04);
    const lift = a !== b ? Math.sin(Math.PI * cl(swap)) * (b < a ? -14 : 10) : 0;
    const place = t >= 3.0 ? b + 1 : a + 1,
      lead = place === 1;
    const delta = x.after - x.before;
    const now = Math.round(x.before + delta * count);
    const chipIn = Math.min(sp(0.7 + 0.15 * k), 1.08),
      chipOut = eo(pr(2.8, 3.2));
    return {
      key: x.k,
      name: x.name,
      color: x.color,
      rank: place + ".º",
      rankColor: lead ? "var(--gold)" : MUTED,
      score: thousands(now),
      delta: "+" + thousands(delta),
      box:
        `position:absolute;left:72px;right:72px;top:${(y + lift).toFixed(1)}px;height:${rowH}px;box-sizing:border-box;padding:0 22px;border-radius:26px;display:flex;align-items:center;gap:18px;` +
        `background:${lead && t >= 3.0 ? `linear-gradient(90deg,${ca(x.color, 0.19)},${wa(0.05)})` : wa(0.06)};border:1px solid ${lead && t >= 3.0 ? x.color : wa(0.12)};` +
        `opacity:${cl(enter).toFixed(2)};transform:translateX(${((1 - enter) * -60).toFixed(1)}px) scale(${(lead && t >= 3.0 ? 1 + 0.03 * Math.exp(-5 * (t - 3.0)) : 1).toFixed(3)});z-index:${b < a ? 3 : 1}`,
      bar: `position:absolute;left:0;top:0;bottom:0;width:${((now / MAX) * 100).toFixed(2)}%;border-radius:14px;background:linear-gradient(90deg,${ca(x.color, 0.67)},${x.color})`,
      chip: `width:96px;height:44px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;${delta ? `background:var(--success);color:${ON}` : `background:${wa(0.1)};color:${MUTED}`};transform:scale(${(chipIn * (1 - chipOut * 0.15)).toFixed(3)}) translateY(${(-chipOut * 4).toFixed(1)}px);opacity:${(1 - chipOut * 0.6).toFixed(2)}`,
    };
  });
  const lead = T.find((x) => x.k === r1[0]),
    second = T.find((x) => x.k === r1[1]);
  const gap = lead && second ? lead.after - second.after : 0;
  const changed = r0[0] !== r1[0];
  const tied = second && gap === 0;
  const mk = (a: number) => `display:inline-block;transform:translateY(${((1 - Math.min(sp(a), 1.05)) * 100).toFixed(1)}%)`;
  const last = g.current + 1 >= g.total;
  const banner = !lead ? "" : tied ? "¡Van empatados!" : changed ? `${lead.name} pasa adelante` : `${lead.name} sigue primero`;
  const sub = !second
    ? last
      ? "siguiente: ¿quién ganó?"
      : `siguiente: pregunta ${g.current + 2}`
    : `${tied ? `${lead!.name} y ${second.name} con ${thousands(lead!.after)}` : `por ${thousands(gap)} puntos sobre ${second.name}`} · ${last ? "siguiente: ¿quién ganó?" : `siguiente: pregunta ${g.current + 2}`}`;
  const playing = q?.playing ?? q?.song;
  return (
    <Board orbs={false} testId="tv-trivia-standings">
      {playing?.cover && (
        <img
          className="tv-blur-bg"
          alt=""
          aria-hidden="true"
          src={playing.cover}
          style={{ filter: "blur(56px) saturate(1.4) brightness(.38)", opacity: 0.7 }}
        />
      )}
      {lead && (
        <div
          aria-hidden="true"
          style={sx(
            `position:absolute;left:-200px;top:${rowY(0) - 220}px;width:900px;height:560px;border-radius:50%;background:radial-gradient(circle,${ca(lead.color, 0.27)},transparent 65%);opacity:${eo(pr(3.0, 3.6)).toFixed(2)}`,
          )}
        />
      )}
      <div
        style={{
          position: "absolute",
          left: 72,
          right: 72,
          top: 40,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lbl" style={{ color: "var(--spark)" }}>
            Después de la pregunta {g.current + 1} de {g.total}
          </span>
          <span className="mask disp" style={{ height: 66, fontSize: 60, lineHeight: "66px", fontWeight: 700, letterSpacing: "-.04em" }}>
            <span style={sx(mk(0))}>Así van</span>
          </span>
        </div>
        {playing && (
          <div
            className="gs"
            style={{ height: 52, borderRadius: 999, padding: "0 18px 0 8px", display: "flex", alignItems: "center", gap: 12 }}
          >
            {playing.cover && <img alt="" src={playing.cover} style={{ width: 38, height: 38, borderRadius: 10, objectFit: "cover" }} />}
            <span style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 20 }} aria-hidden="true">
              {[1, 0.7, 0.9].map((h, i) => (
                <span
                  key={i}
                  className="tv-bar"
                  style={{ width: 4, height: `${h * 100}%`, borderRadius: 2, background: PINK, animationDelay: `-${i * 0.3}s` }}
                />
              ))}
            </span>
            <span
              style={{ fontSize: 15, fontWeight: 700, maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {playing.title} <span style={{ fontWeight: 500, color: SOFT }}>· sigue sonando</span>
            </span>
          </div>
        )}
      </div>
      {rows.map((r) => (
        <div key={r.key} style={sx(r.box)} data-testid="tv-standings-row">
          <span className="disp" style={{ width: 56, fontSize: 44, fontWeight: 700, color: r.rankColor }}>
            {r.rank}
          </span>
          <span style={{ width: 170, display: "flex", alignItems: "center", gap: 10, fontSize: 24, fontWeight: 700, minWidth: 0 }}>
            <span
              style={{ width: 16, height: 16, borderRadius: "50%", flex: "none", background: r.color, boxShadow: `0 0 14px ${r.color}` }}
            />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
          </span>
          <div
            style={{
              flex: 1,
              height: Math.min(44, rowH - 30),
              borderRadius: 14,
              background: wa(0.07),
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={sx(r.bar)} />
          </div>
          <span
            className="disp"
            style={{ width: 130, textAlign: "right", fontSize: 40, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}
          >
            {r.score}
          </span>
          <span style={sx(r.chip)}>{r.delta}</span>
        </div>
      ))}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 600,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 4,
        }}
      >
        <span className="mask disp" style={{ height: 50, fontSize: 42, lineHeight: "50px", fontWeight: 700, letterSpacing: "-.03em" }}>
          <span style={{ ...sx(mk(3.6)), color: lead?.color ?? INK }}>{banner}</span>
        </span>
        <span className="mask" style={{ height: 26, fontSize: 19, lineHeight: "26px", color: SOFT }}>
          <span style={sx(mk(3.8))}>{sub}</span>
        </span>
      </div>
    </Board>
  );
}
