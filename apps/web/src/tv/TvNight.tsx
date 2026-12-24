// Pantallas de la TV después de cantar: resultados, revelación de votos,
// Los Premios de la noche y Los premios de la tribuna.
import { BattleVoteWait } from "./wait/Waits";
import { Segmented } from "../ui/Segmented";
import type { Phase, RevealView, RoomView } from "@taki/protocol";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { getJson } from "../lib/api";
import { themeVars } from "../lib/genre";
import { AWARD_LABEL, fmtPoints, fmtStars, modeOf, nameOf, playerOf, ranking, type RankRow } from "../lib/night";
import { useNow } from "../lib/useTaki";
import { Avatar, GenreBackdrop, Icon, Stars } from "../ui/bits";
import { ReactionIcon } from "../ui/reactions";
import { FeedbackButton } from "../ui/Feedback";

type Tab = "general" | "voice" | "public";

/** Un número que sube contando desde 0 (respeta «reducir movimiento»). */
function CountUp({ to, fmt, ms = 1200, delay = 0 }: { to: number; fmt: (n: number) => string; ms?: number; delay?: number }) {
  const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [v, setV] = useState(still ? to : 0);
  useEffect(() => {
    if (still) return setV(to);
    let raf = 0;
    const t0 = performance.now() + delay;
    const step = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / ms));
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, delay, still]);
  return <>{fmt(v)}</>;
}

export function TvResults({
  room,
  playedId,
  votesClose,
  deadline,
  offset,
}: {
  room: RoomView;
  playedId: string;
  votesClose: number;
  deadline: number;
  offset: number;
}) {
  const now = useNow(250) + offset;
  const h = room.history.find((x) => x.id === playedId);
  const [tab, setTab] = useState<Tab>("general");
  const voting = now < votesClose;
  // Pestañas que rotan solas para que se vea todo sin tocar nada.
  useEffect(() => {
    const id = setInterval(() => setTab((t) => (t === "general" ? "voice" : t === "voice" ? "public" : "general")), 4000);
    return () => clearInterval(id);
  }, []);
  const idx = room.history.findIndex((x) => x.id === playedId);
  const before = useMemo(() => ranking(room, idx), [room, idx]);
  const after = useMemo(() => ranking(room), [room]);
  if (!h) return null;
  // Batalla: mientras se vota, los reflectores.
  if (h.battle && h.singers.length === 2 && voting && room.settings.scoring !== "voice")
    return <BattleVoteWait room={room} h={h} votesClose={votesClose} offset={offset} />;
  const next = room.queue[0];
  const voters = room.players.filter((p) => p.connected && !h.singers.includes(p.id));
  const sortBy = (r: RankRow) => (tab === "voice" ? (r.voice ?? -1) : tab === "public" ? (r.pub ?? -1) : r.points);
  const rows = [...after].sort((a, b) => sortBy(b) - sortBy(a));
  const scoring = room.settings.scoring;

  let headline = "¡Qué tal canción!";
  const anyScore = h.scores.some((s) => s.voice || s.public != null);
  if (!anyScore) headline = h.skipped ? "Canción saltada" : "¡Qué tal canción!";
  else if (h.scores.length === 2) {
    const [a, b] = h.scores;
    const bestV = (a.voice?.points ?? 0) >= (b.voice?.points ?? 0) ? a : b;
    const bestP = (a.public ?? 0) >= (b.public ?? 0) ? a : b;
    headline =
      h.battle && scoring !== "public"
        ? `¡Gana ${nameOf(room, bestV.player)}!`
        : bestV.player === bestP.player || scoring !== "voicePublic"
          ? `${nameOf(room, (scoring === "public" ? bestP : bestV).player)} se lleva la noche`
          : `${nameOf(room, bestV.player)} gana en voz, ${nameOf(room, bestP.player)} en público`;
  } else headline = `¡Bien, ${nameOf(room, h.scores[0].player)}!`;
  const reactions = Object.values(h.reactions).reduce((a, b) => a + b, 0);
  const best = h.scores.find((s) => s.bestMoment);

  return (
    <main className="tv results" style={themeVars(h.song.genre) as CSSProperties} data-testid="results">
      <GenreBackdrop genre={h.song.genre} />
      <Confetti />
      <div className="results-grid">
        <section className="col" style={{ gap: 18, minWidth: 0 }}>
          <span className="eyebrow">
            {h.song.title} · {h.battle ? "Batalla" : h.singers.length > 1 ? "Dúo" : "Solo"}
          </span>
          <h1 className="tv-title" data-testid="results-headline">
            {voting ? "¡A votar!" : headline}
          </h1>
          {voting ? (
            <div className="tv-panel col" style={{ alignItems: "center", gap: 16 }}>
              <span className="soft" style={{ fontSize: 24 }}>
                Califica desde tu celular · voto secreto
              </span>
              <span className="tv-hero">{Math.ceil((votesClose - now) / 1000)}</span>
              <div className="row" style={{ gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                {voters.map((p) => (
                  <span key={p.id} className={`tv-player ${room.voted.includes(p.id) ? "" : "off"}`}>
                    <i className="dot" style={{ color: p.color }} />
                    {p.name} {room.voted.includes(p.id) ? "✓" : ""}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {voting && (
            <div className="score-cards" aria-label="Se revela al cerrar la votación">
              {h.singers.map((id) => {
                const p = playerOf(room, id);
                return (
                  <article key={id} className="score-card pending" style={{ "--pc": p?.color } as CSSProperties}>
                    <div className="row">
                      <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={56} glow />
                      <div className="col" style={{ gap: 0 }}>
                        <b style={{ fontSize: 26 }}>{p?.name}</b>
                        <span className="muted">Se revela al cerrar la votación</span>
                      </div>
                    </div>
                    <div className="row" style={{ alignItems: "flex-end", gap: 28 }}>
                      {scoring !== "public" && (
                        <div className="col" style={{ gap: 0 }}>
                          <span className="eyebrow muted">Voz</span>
                          <span className="big-num" style={{ color: p?.color }}>
                            …
                          </span>
                        </div>
                      )}
                      {scoring !== "voice" && (
                        <div className="col" style={{ gap: 0 }}>
                          <span className="eyebrow muted">Público</span>
                          <span className="big-num">?</span>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {!voting && (
            <div className="score-cards">
              {h.scores.map((s, i) => {
                const p = playerOf(room, s.player);
                const total = (x: (typeof h.scores)[number]) => (x.voice?.points ?? 0) + (x.public ?? 0) * 1000;
                const win = h.scores.length > 1 && h.scores.every((o) => o === s || total(s) > total(o));
                return (
                  <article
                    key={s.player}
                    className={`score-card card-in ${win ? "win" : ""}`}
                    style={{ "--pc": p?.color, animationDelay: `${i * 0.18}s` } as CSSProperties}
                  >
                    <div className="row">
                      <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={56} glow />
                      <div className="col" style={{ gap: 0 }}>
                        <b style={{ fontSize: 26 }}>{p?.name}</b>
                        <span className="muted">{s.votes === 1 ? "1 voto" : `${s.votes} votos`}</span>
                      </div>
                    </div>
                    <div className="row" style={{ alignItems: "flex-end", gap: 28 }}>
                      {scoring !== "public" && (
                        <div className="col" style={{ gap: 0 }}>
                          <span className="eyebrow muted">Voz</span>
                          <span className="big-num" style={{ color: p?.color }}>
                            {s.voice ? <CountUp to={s.voice.points} fmt={fmtPoints} delay={300 + i * 180} /> : "—"}
                          </span>
                        </div>
                      )}
                      {scoring !== "voice" && (
                        <div className="col" style={{ gap: 0 }}>
                          <span className="eyebrow muted">Público</span>
                          <span className="big-num">
                            {s.public != null ? <CountUp to={s.public} fmt={(v) => `${fmtStars(v)}★`} delay={500 + i * 180} /> : "—"}
                          </span>
                        </div>
                      )}
                    </div>
                    {scoring !== "voice" && (
                      <span className="stars-pop" style={{ "--d0": `${0.6 + i * 0.18}s` } as CSSProperties}>
                        <Stars n={s.public ?? 0} size={26} />
                      </span>
                    )}
                    {s.voice && (
                      <dl className="stats">
                        <dt>Notas</dt>
                        <dd>{s.voice.tuning}%</dd>
                        <dt>A tiempo</dt>
                        <dd>{s.voice.rhythm}%</dd>
                      </dl>
                    )}
                    {!s.voice && scoring !== "public" && <span className="muted">Cantó sin micrófono: solo cuenta el público</span>}
                  </article>
                );
              })}
            </div>
          )}
          <div className="row" style={{ gap: 18, flexWrap: "wrap" }}>
            {best && <span className="chip">Mejor momento: {best.bestMoment}</span>}
            <span className="chip">El público mandó {reactions} reacciones</span>
          </div>
          {next && <NextUp room={room} next={next} secondsLeft={Math.max(0, Math.ceil((deadline - now) / 1000))} />}
        </section>
        <section className="tv-panel rank">
          <h2 style={{ margin: 0, fontSize: 28 }}>Ranking de la noche</h2>
          <Segmented
            label="Ranking"
            value={tab}
            onChange={setTab}
            options={[
              { id: "general" as Tab, label: "General" },
              { id: "voice" as Tab, label: "Mejor voz" },
              { id: "public" as Tab, label: "Público" },
            ]}
          />
          <ol key={tab} className="rank-list rank-in" data-testid="ranking">
            {rows.map((r, i) => {
              const p = playerOf(room, r.player);
              const was = before.findIndex((b) => b.player === r.player);
              const pos = after.findIndex((b) => b.player === r.player);
              const move =
                tab !== "general" || was < 0 || r.songs === 0 ? "" : was > pos ? `▲ ${was - pos}` : was < pos ? `▼ ${pos - was}` : "=";
              const val =
                tab === "voice"
                  ? r.voice != null
                    ? fmtPoints(r.voice)
                    : "—"
                  : tab === "public"
                    ? r.pub != null
                      ? `${fmtStars(r.pub)}★`
                      : "—"
                    : r.songs
                      ? fmtPoints(r.points)
                      : "—";
              return (
                <li key={r.player} className={i === 0 && r.songs ? "first" : ""}>
                  <b className="pos">{i + 1}</b>
                  <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={36} />
                  <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
                    <b className="ellipsis">{p?.name}</b>
                    <span className="muted ellipsis" style={{ fontSize: 14 }}>
                      {r.songs === 0
                        ? voting && h.singers.includes(r.player)
                          ? "Acaba de cantar · esperando los votos"
                          : "Todavía no canta"
                        : [r.voice != null ? `Voz ${fmtPoints(r.voice)}` : null, r.pub != null ? `Público ${fmtStars(r.pub)}★` : null]
                            .filter(Boolean)
                            .join(" · ") || `${r.songs} ${r.songs === 1 ? "canción" : "canciones"}`}
                    </span>
                  </div>
                  <span className={`move ${move.startsWith("▲") ? "up" : move.startsWith("▼") ? "down" : ""}`}>{move}</span>
                  <b className="pts">{val}</b>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </main>
  );
}

function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        x: (i * 47) % 100,
        d: (i % 7) * 0.35,
        c: `var(--player-${(i % 6) + 1})`,
        r: (i * 53) % 180,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i key={i} style={{ left: `${b.x}%`, animationDelay: `${b.d}s`, background: b.c, rotate: `${b.r}deg` }} />
      ))}
    </div>
  );
}

const REVEAL_LINES = [
  [1, "¡Una estrella! Eso dolió."],
  [2, "Dos estrellas… hay que practicar."],
  [3, "Tres estrellas: ni fu ni fa."],
  [4, "¡Cuatro estrellas! Bien cantado."],
  [5, "¡Cinco estrellas! Estrella total."],
] as const;

/**
 * «Sigue Cris»: quién canta ahora (lo importante, grande y con brillitos de su
 * color), la canción con su portada y la cuenta regresiva en un anillo.
 */
function NextUp({ room, next, secondsLeft }: { room: RoomView; next: RoomView["queue"][number]; secondsLeft: number }) {
  const who = next.singers.map((id) => playerOf(room, id)).filter((p): p is NonNullable<typeof p> => !!p);
  const color = who[0]?.color ?? "var(--brand)";
  // El anillo se vacía desde los segundos que quedaban al aparecer.
  const [total] = useState(() => Math.max(1, secondsLeft));
  const frac = Math.min(1, secondsLeft / total);
  const R = 26;
  const C = 2 * Math.PI * R;
  return (
    <div key={next.id} className="next-up" style={{ "--who": color } as CSSProperties} data-testid="next-up">
      <span className="sparkles" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <i key={i} style={{ "--i": i } as CSSProperties} />
        ))}
      </span>
      <div className="avatars">
        {who.map((p) => (
          <Avatar key={p.id} name={p.name} color={p.color} character={p.character} size={56} glow />
        ))}
      </div>
      <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
        <span className="eyebrow">Le toca a</span>
        <b className="who ellipsis">{who.map((p) => p.name).join(" y ") || "—"}</b>
        <span className="song ellipsis">
          {next.song.cover && <img src={next.song.cover} alt="" />}
          {next.song.title} · {next.song.artist}
        </span>
      </div>
      <span className="countdown" role="timer" aria-label={`Empieza en ${secondsLeft} segundos`}>
        <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r={R} className="track" />
          <circle cx="32" cy="32" r={R} className="left" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
        </svg>
        <b>{secondsLeft}</b>
      </span>
    </div>
  );
}

export function TvReveal({ room, reveal, nextAt, offset }: { room: RoomView; reveal: RevealView; nextAt: number; offset: number }) {
  const now = useNow(250) + offset;
  const owner = playerOf(room, reveal.owner);
  const cur = reveal.shown[reveal.shown.length - 1];
  const voter = cur ? playerOf(room, cur.voter) : null;
  const award = cur && cur.stars === 0;
  const total = reveal.shown.length + reveal.remaining;
  // Lo que dura el anillo hasta el siguiente voto: se fija una vez por voto.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ringS = useMemo(() => Math.max(0.2, (nextAt - now) / 1000), [nextAt]);
  return (
    <main className="tv reveal" data-testid="reveal">
      <GenreBackdrop genre="neon" />
      <div className="reveal-grid">
        <section key={cur?.voter ?? "none"} className="col reveal-now" style={{ alignItems: "center", textAlign: "center", gap: 20 }}>
          <span className="eyebrow" style={{ color: "var(--gold)" }}>
            {owner?.name} decidió revelar los votos
          </span>
          {voter ? (
            <>
              <div className="reveal-av" style={{ "--vc": voter.color } as CSSProperties}>
                <span className="reveal-burst" aria-hidden="true" />
                <span className="reveal-burst late" aria-hidden="true" />
                <Avatar name={voter.name} color={voter.color} character={voter.character} size={120} glow />
              </div>
              <p className="tv-title reveal-line" style={{ margin: 0 }}>
                {voter.name}… {award ? `votó por ${owner?.name}` : `le dio a ${owner?.name}…`}
              </p>
              {!award && (
                <span className="stars-pop slow" style={{ "--d0": "0.7s" } as CSSProperties}>
                  <Stars n={cur.stars} size={64} />
                </span>
              )}
              {!award && (
                <p className="soft reveal-line late" style={{ fontSize: 26, margin: 0 }}>
                  {REVEAL_LINES[Math.max(0, cur.stars - 1)][1]}
                </p>
              )}
            </>
          ) : (
            <p className="tv-title">¿Quién votó qué?</p>
          )}
        </section>
        <section className="tv-panel">
          <div className="row">
            <Avatar name={owner?.name ?? "?"} color={owner?.color} character={owner?.character} size={48} />
            <div className="col" style={{ gap: 0 }}>
              <h2 style={{ margin: 0, fontSize: 26 }}>{award ? reveal.title : `Votos para ${owner?.name}`}</h2>
              <span className="muted">{reveal.summary}</span>
            </div>
          </div>
          <ol className="vote-list">
            {reveal.shown.map((v, i) => {
              const p = playerOf(room, v.voter);
              return (
                <li key={v.voter} className={i === reveal.shown.length - 1 ? "now vote-in" : ""}>
                  <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={36} />
                  <b className="grow">{p?.name}</b>
                  {v.stars > 0 ? <Stars n={v.stars} size={22} /> : <span className="muted">votó</span>}
                </li>
              );
            })}
            {Array.from({ length: reveal.remaining }, (_, i) => (
              <li key={`h${i}`} className="hid-row" style={{ animationDelay: `${i * 0.25}s` }}>
                <span className="avatar hid" style={{ width: 36, height: 36 }}>
                  ?
                </span>
                <b className="grow muted">Voto oculto</b>
                <Stars n={0} size={22} hidden />
              </li>
            ))}
          </ol>
          <div className="row muted" style={{ marginTop: "auto" }}>
            <span className="grow">
              {reveal.remaining
                ? `Quedan ${reveal.remaining} ${reveal.remaining === 1 ? "voto" : "votos"} por revelar`
                : `Listo: ${total} ${total === 1 ? "voto" : "votos"}`}
            </span>
            {reveal.remaining > 0 && (
              <span className="row" style={{ gap: 8 }}>
                <svg key={nextAt} className="next-ring" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                  <circle cx="11" cy="11" r="9" style={{ animationDuration: `${ringS}s` }} />
                </svg>
                Siguiente voto en {Math.max(0, Math.ceil((nextAt - now) / 1000))}…
              </span>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

type AwardsPhase = Extract<Phase, { phase: "awards" }>;

export function TvAwards({ room, phase, offset }: { room: RoomView; phase: AwardsPhase; offset: number }) {
  const now = useNow(250) + offset;
  const winner = phase.stage === "winner" ? phase.given[phase.given.length - 1]?.winner : null;
  const done = phase.given.filter((g) => g.category !== phase.category).map((g) => AWARD_LABEL[g.category]);
  const all: (keyof typeof AWARD_LABEL)[] = ["angelVoice", "bestDuo", "moreHeartThanTalent", "dramaKing", "crowdFavorite"];
  const missing = all.filter((c) => c !== phase.category && !phase.given.some((g) => g.category === c)).map((c) => AWARD_LABEL[c]);
  const voters = room.players.filter((p) => p.connected);
  // El ganador al centro, más grande.
  const noms = [...phase.nominees];
  if (winner) {
    noms.sort((a, b) => (a.key === winner.key ? 0 : 1) - (b.key === winner.key ? 0 : 1));
    if (noms.length > 1) noms.splice(1, 0, noms.shift()!);
  }
  return (
    <main className="tv awards" data-testid="awards">
      <GenreBackdrop genre="ranchera" />
      <div className="col" style={{ alignItems: "center", gap: 10, position: "relative" }}>
        <span className="eyebrow" style={{ color: "var(--gold)" }}>
          Los premios de la noche · categoría {phase.index} de {phase.total}
        </span>
        <h1 className="tv-hero" style={{ textAlign: "center" }} data-testid="award-title">
          {AWARD_LABEL[phase.category]}
        </h1>
      </div>
      <div className="nominees">
        {noms.map((n) => {
          const win = winner?.key === n.key;
          const ps = n.players.map((id) => playerOf(room, id));
          return (
            <article key={n.key} className={`nominee ${win ? "win" : ""} ${winner && !win ? "lose" : ""}`}>
              <div className="row" style={{ justifyContent: "center", gap: 0 }}>
                {ps.map((p, i) => (
                  <span key={i} style={{ marginLeft: i ? -18 : 0 }}>
                    <Avatar name={p?.name ?? "?"} color={p?.color} character={p?.character} size={win ? 140 : 92} glow={win} />
                  </span>
                ))}
              </div>
              <b style={{ fontSize: win ? 34 : 22 }}>{ps.map((p) => p?.name).join(" y ")}</b>
              {winner && (
                <span className="muted">
                  {n.votes} {n.votes === 1 ? "voto" : "votos"}
                </span>
              )}
              {win && <span className="win-tag">GANADOR</span>}
            </article>
          );
        })}
      </div>
      <div className="row awards-foot">
        {phase.stage === "voting" ? (
          <span className="grow soft" style={{ fontSize: 20 }}>
            Voten desde el celular · {room.voted.length} de {voters.length} ya votaron ·{" "}
            {Math.max(0, Math.ceil((phase.deadline - now) / 1000))} s
          </span>
        ) : (
          <span className="grow soft" style={{ fontSize: 20 }}>
            {winner
              ? `${winner.players.map((p) => nameOf(room, p)).join(" y ")} puede revelar quién votó desde su celular`
              : "Nadie votó en esta categoría"}
          </span>
        )}
        <div className="row" style={{ gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {done.length > 0 && <span className="chip">Ya entregados: {done.join(" · ")}</span>}
          {missing.length > 0 && <span className="chip">Faltan: {missing.join(" · ")}</span>}
        </div>
      </div>
    </main>
  );
}

type Who = { id: string; name: string; color: string } | null;
type Crowd = {
  mostBooSent: { player: Who; count: number } | null;
  mostFireSent: { player: Who; count: number } | null;
  mostClapSent: { player: Who; count: number } | null;
  mostDaleSent: { player: Who; count: number } | null;
  mostFireReceived: { player: Who; count: number } | null;
  mostBooReceived: { player: Who; count: number } | null;
  topBooPair: { from: Who; to: Who; count: number } | null;
};

/** Los premios de la tribuna: quién reaccionó a qué. */
export function TvTribune({ room }: { room: RoomView }) {
  const [a, setA] = useState<Crowd | null>(null);
  useEffect(() => {
    getJson<Crowd>("/api/awards")
      .then(setA)
      .catch(() => {});
  }, [room.history.length]);
  const total = room.history.reduce((s, h) => s + Object.values(h.reactions).reduce((x, y) => x + y, 0), 0);
  const sung = room.history.filter((h) => !h.skipped).length;
  const cards = [
    { title: "El más pifiador", kind: "boo" as const, x: a?.mostBooSent, stat: (n: number) => `mandó ${n} buhs` },
    { title: "Fueguito de oro", kind: "fire" as const, x: a?.mostFireSent, stat: (n: number) => `mandó ${n} fuegos` },
    { title: "Aplauso fácil", kind: "clap" as const, x: a?.mostClapSent, stat: (n: number) => `aplaudió ${n} veces` },
    { title: "Barra brava", kind: "dale" as const, x: a?.mostDaleSent, stat: (n: number) => `gritó ¡Dale! ${n} veces` },
  ];
  const songOf = (id: string | undefined, kind: "fire" | "boo") =>
    id
      ? [...room.history].filter((h) => h.singers.includes(id)).sort((x, y) => y.reactions[kind] - x.reactions[kind])[0]?.song.title
      : undefined;
  return (
    <main className="tv tribune" data-testid="tribune">
      <GenreBackdrop genre="neon" />
      <NightCovers room={room} />
      <div className="row" style={{ position: "relative" }}>
        <div className="col grow" style={{ gap: 4 }}>
          <span className="eyebrow">Los premios de la tribuna</span>
          <h1 className="tv-title" style={{ margin: 0 }}>
            ¿Quién reaccionó a qué?
          </h1>
        </div>
        <span className="chip">
          Esta noche: {total} reacciones en {sung} {sung === 1 ? "canción" : "canciones"}
        </span>
      </div>
      <div className="crowd-cards">
        {cards.map((c, i) => (
          <article
            key={c.title}
            className="crowd-card"
            style={{ "--rc": `var(--react-${c.kind})`, animationDelay: `${i * 0.15}s` } as CSSProperties}
          >
            <span className="row" style={{ color: "var(--rc)", gap: 8 }}>
              <ReactionIcon kind={c.kind} size={26} />
              <b>{c.title}</b>
            </span>
            {c.x?.player ? (
              <>
                <Avatar name={c.x.player.name} color={c.x.player.color} size={84} glow />
                <b style={{ fontSize: 26 }}>{c.x.player.name}</b>
                <span className="soft">{c.x.count ? c.stat(c.x.count) : ""}</span>
              </>
            ) : (
              <span className="muted">Nadie todavía</span>
            )}
          </article>
        ))}
      </div>
      <div className="crowd-foot">
        <section className="tv-panel">
          <span className="eyebrow muted">Lo que recibieron</span>
          {[
            { t: "Más en llamas", kind: "fire" as const, x: a?.mostFireReceived },
            { t: "Más abucheado", kind: "boo" as const, x: a?.mostBooReceived },
          ].map((r) =>
            r.x?.player ? (
              <div className="row" key={r.t}>
                <Avatar name={r.x.player.name} color={r.x.player.color} size={44} />
                <div className="col grow" style={{ gap: 0 }}>
                  <b>
                    {r.t} · {r.x.player.name}
                  </b>
                  <span className="muted">{songOf(r.x.player.id, r.kind) ?? ""}</span>
                </div>
                <span className="row" style={{ color: `var(--react-${r.kind})`, gap: 6, fontSize: 22, fontWeight: 700 }}>
                  <ReactionIcon kind={r.kind} size={24} />
                  {r.x.count}
                </span>
              </div>
            ) : null,
          )}
        </section>
        <section className="tv-panel">
          <span className="eyebrow muted">El dato de la noche</span>
          {a?.topBooPair?.from && a.topBooPair.to ? (
            <>
              <p className="tv-title" style={{ margin: 0, fontSize: 30 }}>
                {a.topBooPair.from.name} le mandó {a.topBooPair.count} buhs a {a.topBooPair.to.name}.
              </p>
              <p className="soft" style={{ margin: 0, fontSize: 20 }}>
                {a.topBooPair.to.name}, ¿revancha?
              </p>
            </>
          ) : (
            <p className="soft" style={{ margin: 0, fontSize: 22 }}>
              Una tribuna muy educada: casi nadie abucheó.
            </p>
          )}
        </section>
      </div>
      <p className="tv-hint" style={{ position: "relative", textAlign: "center", margin: 0 }}>
        <Icon d="M3 8l4 4 5-7 5 7 4-4-2 11H5z" size={18} color="var(--gold)" /> El anfitrión cierra Los Premios desde su celular ·{" "}
        {modeOf(room.settings.mode).name}
      </p>
      <div className="fb-corner">
        <FeedbackButton where="tribune" />
      </div>
    </main>
  );
}

/**
 * Las carátulas de lo que se cantó esta noche, subiendo despacio por detrás
 * (como los flotantes de las pantallas de espera). Se repiten hasta llenar.
 */
function NightCovers({ room }: { room: RoomView }) {
  const covers = room.history.filter((h) => !h.skipped).map((h) => h.song.cover);
  if (!covers.length) return null;
  const n = 14;
  return (
    <div className="night-covers" aria-hidden="true" data-testid="night-covers">
      {Array.from({ length: n }, (_, i) => {
        const size = 120 + ((i * 37) % 5) * 26;
        const dur = 22 + ((i * 7) % 6) * 3;
        const src = covers[i % covers.length];
        return (
          <span
            key={i}
            style={
              {
                left: `${(i * 61) % 96}%`,
                width: size,
                height: size,
                animationDuration: `${dur}s`,
                animationDelay: `${(-(i * dur) / n).toFixed(1)}s`,
                "--r0": `${((i % 5) - 2) * 6}deg`,
                "--r1": `${((i % 3) - 1) * 10}deg`,
                "--o": (0.28 + (i % 3) * 0.1).toFixed(2),
                "--y": `${(i * 29) % 80}%`,
              } as CSSProperties
            }
          >
            {src ? <img src={src} alt="" loading="lazy" /> : null}
          </span>
        );
      })}
    </div>
  );
}
