// «¿Quién tuvo la culpa?» (canvas «TV-Culpa»): equipo por equipo, las tarjetas de
// votos de la más rápida a la más lenta; las elegidas suben y las otras se apagan,
// cae el sello con el veredicto y después las etiquetas.
import type { RoomView, TriviaGame } from "@taki/protocol";
import { useMemo } from "react";
import { initial, playerName, thousands } from "../../lib/teams";
import { BLAME_LEAD, BLAME_SEG, blameLines, blameTeams, current, said, secs, shapeOf, sideColor, TAG } from "../../lib/trivia";
import { ca, easing, INK, MUTED, ON, SOFT, sx, useTimeline, wa } from "../teams/anim";
import { Board } from "../teams/Board";

function sounds(teams: { right: boolean; votes: number }[]) {
  return (ctx: BaseAudioContext, T0: number) => {
    const out = ctx.createDynamicsCompressor(),
      master = ctx.createGain();
    master.gain.value = 0.6;
    out.connect(master);
    master.connect(ctx.destination);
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
    const pop = (t: number, hz: number) => {
      const g = ctx.createGain();
      env(g, t, 0.3, 0.22);
      g.connect(out);
      const o = osc(t, "triangle", hz, g, 0.25);
      o.frequency.exponentialRampToValueAtTime(hz * 1.8, at(t) + 0.07);
    };
    const thud = (t: number) => {
      const g = ctx.createGain();
      env(g, t, 1, 0.35);
      g.connect(out);
      const o = osc(t, "sine", 150, g, 0.4);
      o.frequency.exponentialRampToValueAtTime(45, at(t) + 0.12);
    };
    const yay = (t: number) =>
      [523.3, 659.3, 784].forEach((hz, i) => {
        const g = ctx.createGain();
        env(g, t + i * 0.06, 0.15, 0.8);
        g.connect(out);
        osc(t + i * 0.06, "triangle", hz, g, 0.9);
      });
    const boo = (t: number) => {
      const g = ctx.createGain();
      env(g, t, 0.22, 0.7);
      g.connect(out);
      const o = osc(t, "sawtooth", 330, g, 0.75);
      o.frequency.exponentialRampToValueAtTime(140, at(t) + 0.6);
    };
    teams.forEach((team, i) => {
      const s0 = BLAME_LEAD + i * BLAME_SEG;
      for (let j = 0; j < team.votes; j++) pop(s0 + 0.35 + j * 0.28, 520 + j * 90);
      thud(s0 + 1.5);
      (team.right ? yay : boo)(s0 + 1.6);
    });
  };
}

export function TvBlame({ room, g, onSkipHint }: { room: RoomView; g: TriviaGame; onSkipHint?: string }) {
  const q = current(g)!;
  const year = q.kind === "year";
  const teams = blameTeams(g);
  const N = teams.length;
  const D = BLAME_LEAD + N * BLAME_SEG;
  const snd = useMemo(
    () => sounds(teams.map((r) => ({ right: r.correct || (year && r.points > 0), votes: r.votes.length }))),
    [g.current, N],
  );
  const t = useTimeline(D, snd, `blame-${g.total}-${g.current}`);
  const { cl, pr, eo, sp } = easing(t);
  const cur = Math.max(0, Math.min(N - 1, Math.floor((t - BLAME_LEAD) / BLAME_SEG)));
  // Regla del año: alrededor de la respuesta y de todos los votos.
  const ys = [q.answer ?? 2000, ...teams.flatMap((r) => r.votes.map((v) => v.choice))];
  let lo = Math.min(...ys) - 3,
    hi = Math.max(...ys) + 3;
  if (hi - lo < 24) {
    const mid = (hi + lo) / 2;
    lo = Math.round(mid - 12);
    hi = Math.round(mid + 12);
  }
  const X = (y: number) => ((y - lo) / (hi - lo)) * 760;
  const curColor = teams[cur] ? sideColor(g, teams[cur].team) : "var(--brand)";
  return (
    <Board orbs={false} testId="tv-trivia-blame">
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 190,
          top: 120,
          width: 900,
          height: 560,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${ca(curColor, 0.2)}, transparent 65%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 48,
          right: 48,
          top: 32,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lbl" style={{ color: "var(--spark)" }}>
            Pregunta {g.current + 1} de {g.total} · era {said(q, q.answer ?? 0)}
          </span>
          <span className="mask disp" style={{ height: 66, fontSize: 60, lineHeight: "66px", fontWeight: 700, letterSpacing: "-.04em" }}>
            <span style={{ display: "inline-block", transform: `translateY(${((1 - Math.min(sp(0), 1.05)) * 100).toFixed(1)}%)` }}>
              ¿Quién tuvo la culpa?
            </span>
          </span>
        </div>
        <span
          className="gs"
          style={{
            height: 40,
            borderRadius: 999,
            padding: "0 16px",
            display: "inline-flex",
            alignItems: "center",
            fontSize: 14,
            color: SOFT,
          }}
        >
          {onSkipHint ?? "El anfitrión puede saltar esto · siguiente: Así van"}
        </span>
      </div>
      <div style={{ position: "absolute", left: 48, top: 142, display: "flex", gap: 8 }}>
        {teams.map((r, i) => (
          <span
            key={r.team}
            style={{
              height: 36,
              padding: "0 14px",
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 14,
              fontWeight: 700,
              ...(i === cur
                ? { background: INK, color: ON }
                : i < cur
                  ? { background: wa(0.12), color: SOFT }
                  : { background: wa(0.05), color: MUTED }),
            }}
          >
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: sideColor(g, r.team) }} />
            {g.teams[r.team]?.name}
          </span>
        ))}
      </div>
      {teams.map((r, i) => {
        const s0 = BLAME_LEAD + i * BLAME_SEG;
        const inP = Math.min(sp(s0 - 0.25), 1.03),
          outP = i < N - 1 ? eo(pr(s0 + BLAME_SEG - 0.35, s0 + BLAME_SEG)) : 0;
        const x = (1 - inP) * 900 - outP * 900;
        const vis = t >= s0 - 0.3 && outP < 1;
        if (!vis) return null;
        const color = sideColor(g, r.team);
        const group = eo(pr(s0 + 1.3, s0 + 1.6)),
          stamp = Math.min(sp(s0 + 1.5), 1.06),
          tags = Math.min(sp(s0 + 1.95), 1.08);
        const right = r.correct;
        const lines = blameLines(room, g, q, r);
        const n = r.votes.length;
        const cw = n > 4 ? 190 : 250;
        return (
          <div
            key={r.team}
            style={{ position: "absolute", left: 0, right: 0, top: 196, transform: `translateX(${x.toFixed(1)}px)` }}
            data-testid={`tv-blame-${r.team}`}
          >
            {year && (
              <div style={{ position: "relative", height: 50, margin: "0 auto 6px", width: 760 }}>
                <div style={{ position: "absolute", left: 0, right: 0, top: 22, height: 6, borderRadius: 3, background: wa(0.18) }} />
                <div
                  style={{
                    position: "absolute",
                    top: 4,
                    left: X(q.answer ?? 0) - 2,
                    width: 4,
                    height: 42,
                    borderRadius: 2,
                    background: "var(--success)",
                  }}
                />
                {r.choice != null && (
                  <div
                    style={{
                      position: "absolute",
                      top: 6,
                      left: X(r.choice) - 3,
                      width: 6,
                      height: 38,
                      borderRadius: 3,
                      background: INK,
                      opacity: group,
                      transform: `scaleY(${group.toFixed(2)})`,
                    }}
                  />
                )}
                {r.votes.map((v, j) => (
                  <div
                    key={v.player}
                    style={{
                      position: "absolute",
                      top: 13,
                      left: X(v.choice) - 12,
                      width: 24,
                      height: 24,
                      borderRadius: "50%",
                      background: color,
                      border: "3px solid var(--atmo-deep)",
                      opacity: cl(sp(s0 + 0.35 + j * 0.28)),
                    }}
                  />
                ))}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "center", gap: 18, marginTop: year ? 6 : 34 }}>
              {r.votes.map((v, j) => {
                const inC = Math.min(sp(s0 + 0.35 + j * 0.28), 1.06);
                const chosen = !year && v.choice === r.choice;
                const lose = !year && !chosen;
                const tg = v.tag ? TAG[v.tag] : null;
                const ansBg = year ? color : shapeOf(q, v.choice).color;
                const name = playerName(room, v.player);
                return (
                  <div
                    key={v.player}
                    style={sx(
                      `position:relative;width:${cw}px;height:200px;box-sizing:border-box;padding:20px;border-radius:26px;display:flex;flex-direction:column;justify-content:space-between;` +
                        `background:${wa(lose ? 0.06 - 0.02 * group : 0.08)};border:1.5px solid ${chosen && group > 0.5 ? (right ? "var(--success)" : "var(--coral)") : wa(0.14)};` +
                        `opacity:${(cl(inC) * (lose ? 1 - 0.45 * group : 1)).toFixed(2)};transform:translateY(${((1 - inC) * 40 + (chosen ? -14 * group : lose ? 10 * group : 0)).toFixed(1)}px) scale(${(0.9 + 0.1 * cl(inC)).toFixed(3)})`,
                    )}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: "50%",
                          flex: "none",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 20,
                          fontWeight: 800,
                          color: ON,
                          background: color,
                        }}
                      >
                        {initial(name)}
                      </span>
                      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                        <b style={{ fontSize: 20, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</b>
                        <span style={{ fontSize: 14, color: SOFT }}>en {secs(v.ms)}</span>
                      </span>
                    </div>
                    <div
                      style={{
                        height: 56,
                        borderRadius: 16,
                        padding: "0 14px",
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        fontSize: year ? 26 : 19,
                        fontWeight: 800,
                        color: ON,
                        background: ansBg,
                        overflow: "hidden",
                      }}
                    >
                      {!year && (
                        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "none" }}>
                          <path
                            d={shapeOf(q, v.choice).path}
                            fill={q.kind === "trueFalse" ? "none" : ON}
                            stroke={ON}
                            strokeWidth={q.kind === "trueFalse" ? 3 : 0}
                          />
                        </svg>
                      )}
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{said(q, v.choice)}</span>
                    </div>
                    {tg && (
                      <span
                        style={{
                          position: "absolute",
                          top: -16,
                          right: 14,
                          height: 32,
                          padding: "0 14px",
                          borderRadius: 999,
                          display: "flex",
                          alignItems: "center",
                          fontSize: 15,
                          fontWeight: 800,
                          color: ON,
                          background: tg.color,
                          boxShadow: `0 8px 24px ${ca("var(--shade)", 0.4)}`,
                          transform: `scale(${tags.toFixed(3)}) rotate(${v.tag === "blame" || v.tag === "far" ? -4 : 3}deg)`,
                        }}
                        data-testid={`tag-${v.tag}`}
                      >
                        {tg.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: 36, display: "flex", justifyContent: "center", alignItems: "center", gap: 16 }}>
              <span
                style={sx(
                  `height:60px;padding:0 26px;border-radius:999px;display:flex;align-items:center;gap:12px;font-size:26px;font-weight:800;color:${ON};background:${right ? "var(--success)" : "var(--coral)"};box-shadow:0 14px 40px ${ca("var(--shade)", 0.4)};opacity:${cl(stamp * 3).toFixed(2)};transform:scale(${(1.6 - 0.6 * stamp).toFixed(3)}) rotate(${(-3 * (1 - cl(stamp))).toFixed(2)}deg)`,
                )}
              >
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={ON}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={right ? "M5 12.5l4.5 4.5L19 7.5" : "M6 6l12 12M18 6 6 18"} />
                </svg>
                {lines.verdict}
              </span>
              <span
                className="disp"
                style={{
                  height: 52,
                  padding: "0 20px",
                  borderRadius: 999,
                  display: "flex",
                  alignItems: "center",
                  fontSize: 30,
                  fontWeight: 700,
                  ...(r.points ? { background: "var(--success)", color: ON } : { background: wa(0.1), color: MUTED }),
                  transform: `scale(${stamp.toFixed(3)})`,
                }}
              >
                +{thousands(r.points)}
              </span>
            </div>
            <div
              style={{
                marginTop: 22,
                textAlign: "center",
                fontSize: 22,
                lineHeight: "30px",
                fontWeight: 600,
                color: SOFT,
                opacity: eo(pr(s0 + 2.0, s0 + 2.4)),
              }}
            >
              {lines.caption}
            </div>
          </div>
        );
      })}
    </Board>
  );
}
