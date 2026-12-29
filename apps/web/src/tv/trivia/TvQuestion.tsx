// La pregunta (canvas «TV-Pregunta») y la respuesta (canvas «TV-Respuesta») en la TV.
import type { Question, RoomView, TriviaGame } from "@taki/protocol";
import { playerName, thousands } from "../../lib/teams";
import { current, KIND, lastResults, roundOf, said, shapeOf, sideColor, teamWhy, truth, isTF } from "../../lib/trivia";
import { useNow, type Taki } from "../../lib/useTaki";
import { ca, INK, MUTED, ON, PINK, SOFT, wa } from "../teams/anim";
import { Board } from "../teams/Board";

function Shape({ q, i, size }: { q: Question; i: number; size: number }) {
  const s = shapeOf(q, i);
  const tf = isTF(q);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={s.path} fill={tf ? "none" : ON} stroke={ON} strokeWidth={tf ? 3 : 0} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Cuánto falta (segundos) según el reloj del servidor. */
function useLeft(t: Taki, g: TriviaGame) {
  const now = useNow(200) + t.clockOffset;
  const at = g.pausedAt ?? now;
  return Math.max(0, Math.ceil((g.deadline - at) / 1000));
}

function Clock({ t, g, color }: { t: Taki; g: TriviaGame; color: string }) {
  const left = useLeft(t, g);
  const total = Math.max(1, (g.deadline - g.startedAt) / 1000);
  const off = 226 * (1 - left / total);
  return (
    <div style={{ position: "relative", width: 84, height: 84, flex: "none" }} data-testid="tv-trivia-clock">
      <svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true">
        <circle cx="42" cy="42" r="36" fill="none" stroke={wa(0.12)} strokeWidth="6" />
        <circle
          cx="42"
          cy="42"
          r="36"
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray="226"
          strokeDashoffset={off}
          transform="rotate(-90 42 42)"
          style={{ transition: "stroke-dashoffset .25s linear" }}
        />
      </svg>
      <span
        className="disp"
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 28,
          fontWeight: 700,
        }}
      >
        {left}
      </span>
    </div>
  );
}

const BARS = Array.from({ length: 28 }, (_, i) => i);

function Center({ q, color }: { q: Question; color: string }) {
  if (q.kind === "intro" || q.kind === "vocals")
    return (
      <div
        className="g"
        style={{ width: "100%", height: "100%", borderRadius: 28, display: "flex", alignItems: "center", gap: 36, padding: "0 44px" }}
      >
        <div
          style={{
            width: 170,
            height: 170,
            borderRadius: 22,
            flex: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: wa(0.06),
            border: `1.5px dashed ${wa(0.25)}`,
          }}
        >
          <span className="disp" style={{ fontSize: 84, fontWeight: 700, color }}>
            ?
          </span>
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 7, height: 110 }}>
            {BARS.map((i) => (
              <span
                key={i}
                className="tv-bar"
                style={{
                  flex: 1,
                  height: `${40 + ((i * 37) % 60)}%`,
                  borderRadius: 6,
                  background: color,
                  opacity: 0.55 + ((i * 13) % 45) / 100,
                  animationDelay: `-${((i * 0.13) % 0.9).toFixed(2)}s`,
                }}
              />
            ))}
          </div>
          <div style={{ fontSize: 18, color: SOFT }}>
            {q.kind === "intro" ? "Suena el inicio de la canción" : "Solo la voz, sin música"}
          </div>
        </div>
      </div>
    );
  if (q.kind === "lyric")
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20, textAlign: "center" }}>
        <div style={{ fontSize: 16, color: SOFT }}>{q.song ? `${q.song.title} · ${q.song.artist} · ` : ""}la música se para aquí</div>
        <div className="disp" style={{ fontSize: 50, lineHeight: "62px", fontWeight: 700, letterSpacing: "-.03em", maxWidth: 1100 }}>
          «{q.line}»
          <br />
          <span
            style={{
              display: "inline-block",
              minWidth: 230,
              borderRadius: 18,
              background: ca(PINK, 0.18),
              boxShadow: `inset 0 0 0 2px ${PINK}`,
              color: PINK,
            }}
          >
            · · ·
          </span>
        </div>
      </div>
    );
  if (q.kind === "year")
    return (
      <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 44 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, justifyContent: "center" }}>
          {q.song?.cover && (
            <img
              alt=""
              src={q.song.cover}
              style={{
                width: 104,
                height: 104,
                borderRadius: 18,
                objectFit: "cover",
                boxShadow: `0 14px 30px ${ca("var(--shade)", 0.55)}`,
              }}
            />
          )}
          <div>
            <div className="disp" style={{ fontSize: 34, fontWeight: 700 }}>
              {q.song?.title}
            </div>
            <div style={{ fontSize: 18, color: SOFT }}>{q.song?.artist}</div>
          </div>
        </div>
        <div style={{ position: "relative", height: 78, margin: "0 30px" }}>
          <div style={{ position: "absolute", left: 0, right: 0, top: 30, height: 6, borderRadius: 3, background: wa(0.18) }} />
          {[1970, 1980, 1990, 2000, 2010, 2020].map((y, i, a) => (
            <div
              key={y}
              style={{
                position: "absolute",
                top: 26,
                left: `${(i / (a.length - 1)) * 100}%`,
                transform: "translateX(-50%)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span style={{ width: 2, height: 16, background: wa(0.4) }} />
              <span style={{ fontSize: 15, fontWeight: 700, color: SOFT }}>{y}</span>
            </div>
          ))}
          <div style={{ position: "absolute", left: 0, right: 0, top: -30, textAlign: "center", fontSize: 15, color: SOFT }}>
            Cada uno pone su año en el celular · se ven al final
          </div>
        </div>
      </div>
    );
  if (q.kind === "emoji")
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, textAlign: "center" }}>
        <div className="tv-pop" style={{ fontSize: 132, lineHeight: "150px", letterSpacing: ".08em" }} data-testid="tv-trivia-emojis">
          {q.line}
        </div>
        <div style={{ fontSize: 18, color: SOFT }}>El título, contado con emojis</div>
      </div>
    );
  if (q.kind === "retold")
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, textAlign: "center" }}>
        <div style={{ fontSize: 16, color: SOFT }}>Una línea de la letra, contada con otras palabras</div>
        <div className="disp" style={{ fontSize: 46, lineHeight: "58px", fontWeight: 700, letterSpacing: "-.03em", maxWidth: 1060 }}>
          «{q.line}»
        </div>
      </div>
    );
  if (q.kind === "cover")
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
        <div style={{ width: 240, height: 240, borderRadius: 26, overflow: "hidden", boxShadow: `0 20px 50px ${ca("var(--shade)", 0.6)}` }}>
          {q.picture && (
            <img
              className="tv-unblur"
              alt="Portada borrosa"
              src={q.picture}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          )}
        </div>
        <div style={{ maxWidth: 380, fontSize: 20, lineHeight: "30px", color: SOFT }}>
          La portada se va aclarando. Mientras antes aciertes, más puntos.
        </div>
      </div>
    );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
      {q.song?.cover && (
        <img
          alt=""
          src={q.song.cover}
          style={{ width: 190, height: 190, borderRadius: 24, objectFit: "cover", boxShadow: `0 20px 50px ${ca("var(--shade)", 0.6)}` }}
        />
      )}
      <div className="disp" style={{ maxWidth: 760, fontSize: 44, lineHeight: "52px", fontWeight: 700, letterSpacing: "-.03em" }}>
        {q.line}
      </div>
    </div>
  );
}

function header(g: TriviaGame) {
  const { round } = roundOf(g);
  return `Pregunta ${g.current + 1} de ${g.total} · Ronda ${round}`;
}

export function TvQuestion({ t, g }: { t: Taki; room: RoomView; g: TriviaGame }) {
  const q = current(g)!;
  const k = KIND[q.kind];
  const tf = isTF(q);
  const answered = new Set(g.answered);
  const sides = g.teams.map((tm, i) => ({
    name: tm.name,
    color: sideColor(g, i),
    done: tm.members.filter((m) => answered.has(m)).length,
    of: tm.members.length,
  }));
  const many = sides.length > 4;
  return (
    <Board orbs={false} testId="tv-trivia-question">
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 760,
          top: 260,
          width: 620,
          height: 620,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${ca(k.color, 0.2)}, transparent 65%)`,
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
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="lbl" style={{ color: "var(--spark)" }}>
              {header(g)}
            </span>
            <span
              style={{
                height: 30,
                padding: "0 14px",
                borderRadius: 999,
                display: "inline-flex",
                alignItems: "center",
                fontSize: 13,
                fontWeight: 800,
                color: ON,
                background: k.color,
              }}
            >
              {k.label}
            </span>
            {g.pausedAt != null && (
              <span
                style={{
                  height: 30,
                  padding: "0 14px",
                  borderRadius: 999,
                  display: "inline-flex",
                  alignItems: "center",
                  fontSize: 13,
                  fontWeight: 800,
                  background: wa(0.14),
                }}
              >
                En pausa
              </span>
            )}
          </div>
          <h1
            className="disp"
            style={{ margin: 0, fontSize: 52, lineHeight: "56px", fontWeight: 700, letterSpacing: "-.035em" }}
            data-testid="tv-trivia-prompt"
          >
            {q.prompt}
          </h1>
        </div>
        <Clock t={t} g={g} color={k.color} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 48,
          right: 48,
          top: 170,
          height: 250,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Center q={q} color={k.color} />
      </div>
      {q.options.length > 0 && (
        <div
          style={{
            position: "absolute",
            left: 48,
            right: 48,
            top: tf ? 444 : 446,
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 14,
          }}
        >
          {q.options.map((text, i) => (
            <div
              key={i}
              className="tv-opt"
              style={{
                height: tf ? 150 : 76,
                borderRadius: 24,
                display: "flex",
                alignItems: "center",
                justifyContent: tf ? "center" : undefined,
                gap: 18,
                padding: "0 24px",
                color: ON,
                background: shapeOf(q, i).color,
                boxShadow: `inset 0 1px 0 ${wa(0.4)}, 0 14px 30px ${ca("var(--shade)", 0.4)}`,
                animationDelay: `${i * 0.06}s`,
              }}
            >
              <Shape q={q} i={i} size={40} />
              <span style={{ fontSize: 26, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {text}
              </span>
            </div>
          ))}
        </div>
      )}
      <div
        className="g"
        style={{
          position: "absolute",
          left: 48,
          right: 48,
          bottom: 26,
          height: 60,
          borderRadius: 999,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 10px 0 24px",
        }}
      >
        <span style={{ fontSize: 15, color: SOFT, marginRight: "auto", whiteSpace: "nowrap" }}>
          {g.settings.versus ? "Más rápido = más puntos" : "Más rápido = más puntos · cada equipo va con lo que vota la mayoría"}
        </span>
        {many ? (
          <span
            style={{
              height: 42,
              borderRadius: 999,
              padding: "0 16px",
              display: "inline-flex",
              alignItems: "center",
              fontSize: 15,
              fontWeight: 700,
              background: wa(0.06),
            }}
          >
            {g.answered.length} de {sides.length} respondieron
          </span>
        ) : (
          sides.map((s) => {
            const done = s.done >= s.of;
            return (
              <span
                key={s.name}
                style={{
                  height: 42,
                  borderRadius: 999,
                  padding: "0 16px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 15,
                  fontWeight: 700,
                  ...(done
                    ? { background: ca(s.color, 0.15), boxShadow: `inset 0 0 0 1.5px ${s.color}` }
                    : { background: wa(0.06), color: SOFT }),
                }}
              >
                <span style={{ width: 12, height: 12, borderRadius: "50%", background: s.color }} />
                {s.name} · {g.settings.versus ? (done ? "listo" : "…") : `${s.done}/${s.of}`}
              </span>
            );
          })
        )}
      </div>
    </Board>
  );
}

// ---------- la respuesta ----------

function Ruler({ q, g }: { q: Question; g: TriviaGame }) {
  const res = lastResults(g).filter((r) => r.choice != null);
  const ys = [q.answer ?? 2000, ...res.map((r) => r.choice!)];
  let lo = Math.min(...ys) - 4,
    hi = Math.max(...ys) + 4;
  if (hi - lo < 20) {
    const mid = (hi + lo) / 2;
    lo = Math.round(mid - 10);
    hi = Math.round(mid + 10);
  }
  const X = (y: number) => ((y - lo) / (hi - lo)) * 100;
  return (
    <div style={{ position: "relative", height: 120, margin: "10px 10px 0" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 44, height: 6, borderRadius: 3, background: wa(0.18) }} />
      <div
        style={{
          position: "absolute",
          top: 18,
          left: `${X(q.answer ?? 0)}%`,
          width: 4,
          height: 58,
          marginLeft: -2,
          borderRadius: 2,
          background: "var(--success)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 82,
          left: `${X(q.answer ?? 0)}%`,
          transform: "translateX(-50%)",
          fontSize: 16,
          fontWeight: 800,
          color: "var(--success)",
        }}
      >
        {q.answer}
      </div>
      {res.map((r, i) => (
        <div
          key={r.team}
          className="tv-pop"
          title={g.teams[r.team]?.name}
          style={{
            position: "absolute",
            top: 33 - (i % 2) * 22,
            left: `${X(r.choice!)}%`,
            width: 28,
            height: 28,
            marginLeft: -14,
            borderRadius: "50%",
            background: sideColor(g, r.team),
            border: "3px solid var(--atmo-deep)",
            animationDelay: `${0.2 + i * 0.12}s`,
          }}
        />
      ))}
    </div>
  );
}

export function TvAnswer({ room, g }: { room: RoomView; g: TriviaGame }) {
  const q = current(g)!;
  const k = KIND[q.kind];
  const res = lastResults(g);
  const song = q.song;
  const cover = song?.cover ?? q.picture;
  const year = q.kind === "year";
  const by = new Map<number, number[]>();
  res.forEach((r) => r.choice != null && by.set(r.choice, [...(by.get(r.choice) ?? []), r.team]));
  // Como podio: primero el que más ganó en esta pregunta (con muchos, solo los 6 de arriba).
  const shown = [...res].sort((a, b) => b.points - a.points || a.team - b.team).slice(0, 6);
  const playing = q.playing ?? song;
  const next =
    g.settings.blame && !g.settings.versus && res.some((r) => r.votes.length) ? "luego, ¿quién tuvo la culpa?" : "luego, así van";
  const title = isTF(q) ? `Era ${truth(q)}` : q.kind === "lyric" ? "Seguía así" : `Era ${truth(q)}`;
  return (
    <Board orbs={false} testId="tv-trivia-answer">
      {cover && <img className="tv-blur-bg" alt="" aria-hidden="true" src={cover} />}
      <div className="tv-shade" aria-hidden="true" />
      <div style={{ position: "absolute", left: 48, top: 32, right: 48, display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="lbl" style={{ color: "var(--spark)" }}>
          Pregunta {g.current + 1} de {g.total} · {k.label}
        </span>
        <h1
          className="disp"
          style={{ margin: 0, fontSize: 58, lineHeight: "62px", fontWeight: 700, letterSpacing: "-.04em" }}
          data-testid="tv-trivia-truth"
        >
          {title.startsWith("Era ") ? (
            <>
              Era <span style={{ color: "var(--success)" }}>{title.slice(4)}</span>
            </>
          ) : (
            title
          )}
        </h1>
      </div>
      <div style={{ position: "absolute", left: 48, top: 150, width: 590, display: "flex", flexDirection: "column", gap: 18 }}>
        {song && (
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {cover && (
              <img
                className="tv-pop"
                alt={`Portada de ${song.title}`}
                src={cover}
                style={{
                  width: 150,
                  height: 150,
                  borderRadius: 22,
                  objectFit: "cover",
                  boxShadow: `0 0 0 3px var(--success), 0 20px 50px ${ca("var(--shade)", 0.6)}`,
                }}
              />
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <div className="disp" style={{ fontSize: 36, lineHeight: "40px", fontWeight: 700 }}>
                {song.title}
              </div>
              <div style={{ fontSize: 18, color: SOFT }}>
                {song.artist}
                {song.year ? ` · ${song.year}` : ""}
              </div>
            </div>
          </div>
        )}
        {q.kind === "lyric" && (
          <div style={{ fontSize: 20, lineHeight: "28px", color: SOFT }}>
            «{q.line}» → <b style={{ color: INK }}>«{truth(q)}»</b>
          </div>
        )}
        {(isTF(q) || q.kind === "retold" || q.kind === "fact") && (
          <div style={{ fontSize: 20, lineHeight: "28px", color: SOFT }}>{q.kind === "retold" ? `«${q.line}»` : q.line}</div>
        )}
        {q.kind === "emoji" && <div style={{ fontSize: 44, lineHeight: "52px" }}>{q.line}</div>}
        {year ? (
          <Ruler q={q} g={g} />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {q.options.map((text, i) => {
              const ok = i === q.answer;
              const who = by.get(i) ?? [];
              return (
                <div
                  key={i}
                  style={{
                    height: q.options.length > 2 ? 56 : 64,
                    borderRadius: 20,
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    padding: "0 14px",
                    ...(ok
                      ? { background: ca("var(--success)", 0.16), boxShadow: "inset 0 0 0 2px var(--success)" }
                      : { background: wa(0.05), opacity: who.length ? 0.8 : 0.45 }),
                  }}
                >
                  <span
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 12,
                      flex: "none",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: ok ? "var(--success)" : wa(0.35),
                    }}
                  >
                    <Shape q={q} i={i} size={22} />
                  </span>
                  <span
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {text}
                  </span>
                  <span style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    {who.slice(0, 4).map((tm) => (
                      <span
                        key={tm}
                        style={{
                          height: 28,
                          padding: "0 10px",
                          borderRadius: 999,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 13,
                          fontWeight: 700,
                          background: wa(0.08),
                        }}
                      >
                        <span style={{ width: 10, height: 10, borderRadius: "50%", background: sideColor(g, tm) }} />
                        {g.teams[tm]?.name}
                      </span>
                    ))}
                    {who.length > 4 && <span style={{ fontSize: 13, color: SOFT }}>+{who.length - 4}</span>}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div style={{ position: "absolute", left: 678, right: 48, top: 150, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(3, shown.length)}, minmax(0, 1fr))`, gap: 12 }}>
          {shown.map((r, i) => {
            const color = sideColor(g, r.team);
            return (
              <div
                key={r.team}
                className="g tv-pop"
                style={{
                  borderRadius: 22,
                  padding: 16,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  animationDelay: `${0.15 + i * 0.08}s`,
                  boxShadow: `inset 0 1px 0 var(--glass-hi), inset 0 0 0 1px ${ca(color, 0.33)}`,
                }}
                data-testid={`tv-trivia-team-${r.team}`}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 700, minWidth: 0 }}>
                  <span style={{ width: 12, height: 12, borderRadius: "50%", background: color, flex: "none" }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.teams[r.team]?.name}</span>
                </span>
                <span className="disp" style={{ fontSize: 40, lineHeight: "44px", fontWeight: 700, color: r.points ? INK : MUTED }}>
                  +{thousands(r.points)}
                </span>
                <span style={{ fontSize: 13, lineHeight: "18px", color: SOFT }}>{teamWhy(q, r)}</span>
              </div>
            );
          })}
        </div>
        {!g.settings.versus && (
          <div className="g" style={{ borderRadius: 26, padding: "20px 24px", display: "flex", flexDirection: "column", gap: 10 }}>
            <span className="lbl" style={{ color: "var(--brand-3)" }}>
              Lo que votó cada uno
            </span>
            {res
              .filter((r) => r.votes.length)
              .slice(0, q.fact ? 2 : 4)
              .map((r) => (
                <div key={r.team} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: sideColor(g, r.team) }} />
                  {r.votes.map((v) => (
                    <span
                      key={v.player}
                      style={{
                        height: 28,
                        padding: "0 10px",
                        borderRadius: 999,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 13,
                        fontWeight: 600,
                        ...(year
                          ? { background: wa(0.07), color: SOFT }
                          : v.choice === q.answer
                            ? { background: ca("var(--success)", 0.14), color: "var(--success)" }
                            : { background: wa(0.07), color: SOFT }),
                      }}
                    >
                      {playerName(room, v.player)}: {said(q, v.choice)}
                    </span>
                  ))}
                </div>
              ))}
            {res.every((r) => !r.votes.length) && <span style={{ fontSize: 18, color: SOFT }}>Nadie respondió a tiempo.</span>}
          </div>
        )}
        {q.fact && (
          <div
            className="g tv-pop"
            style={{ borderRadius: 26, padding: "20px 24px", display: "flex", flexDirection: "column", gap: 10, animationDelay: ".4s" }}
            data-testid="tv-trivia-fact"
          >
            <span className="lbl" style={{ color: "var(--brand-3)" }}>
              Dato curioso
            </span>
            <p style={{ margin: 0, fontSize: 21, lineHeight: "30px", fontWeight: 600 }}>{q.fact.text}</p>
            <span style={{ fontSize: 13, color: MUTED }}>
              {q.fact.approved
                ? `Fuente: ${q.fact.source} · resumido por la IA, revisado en el admin`
                : `Según ${q.fact.source} · resumido por la IA, sin revisar`}
            </span>
          </div>
        )}
      </div>
      <NowPlaying
        g={g}
        text={
          playing
            ? q.playing
              ? `Ahora suena «${playing.title}», otra de ${playing.artist}`
              : `Sigue sonando «${playing.title}» desde donde iba`
            : ""
        }
        next={next}
      />
    </Board>
  );
}

function NowPlaying({ g, text, next }: { g: TriviaGame; text: string; next: string }) {
  return (
    <div
      className="g"
      style={{
        position: "absolute",
        left: 48,
        right: 48,
        bottom: 28,
        height: 68,
        borderRadius: 999,
        display: "flex",
        alignItems: "center",
        gap: 18,
        padding: "0 26px",
        overflow: "hidden",
      }}
    >
      <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="none"
        stroke={PINK}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />
      </svg>
      <span style={{ fontSize: 17, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 640 }}>
        {text || "Así quedó"}
      </span>
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: wa(0.14), overflow: "hidden" }}>
        <div
          className="tv-fill"
          style={{ width: "100%", height: "100%", background: PINK, animation: g.pausedAt == null ? "tv-fill 8s linear both" : "none" }}
        />
      </div>
      <span style={{ fontSize: 15, color: SOFT, whiteSpace: "nowrap" }}>{next}</span>
    </div>
  );
}
