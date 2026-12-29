// Modo Trivia en el celular: «Arma la trivia» del anfitrión, responder (fichas
// tipo Kahoot o la regla del año), el resultado de tu equipo y los controles del
// anfitrión. Canvas «Taki · Modo Trivia (flujo)».
import { ShareResult } from "../../ui/ShareResult";
import { FloatingQs } from "../WaitBits";
import type { FilterBy, Question, RoomView, TriviaFilter, TriviaGame, TriviaSettings } from "@taki/protocol";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getJson } from "../../lib/api";
import { log } from "../../lib/logger";
import { initial, listJoin, thousands, tint } from "../../lib/teams";
import {
  current,
  KIND,
  lastResults,
  ranking,
  said,
  shapeOf,
  sideColor,
  teamOfPlayer,
  teamStory,
  totalsUntil,
  truth,
  isTF,
} from "../../lib/trivia";
import { useNow, type Taki } from "../../lib/useTaki";
import type { Send } from "../PhoneApp";
import { PhoneTeamPick, Shell, WaitHost } from "../teams/PhoneTeams";
import "../teams/teams-phone.css";
import "./trivia-phone.css";
import { buzz, tick } from "../../lib/haptics";
import { inRoom } from "../../lib/night";
import { FeedbackButton } from "../../ui/Feedback";

type P = { t: Taki; room: RoomView; game: TriviaGame; meId: string; isHost: boolean; onSettings?: () => void };
const send = (t: Taki): Send => t.client.send.bind(t.client);
const SOFT = "var(--ink-soft)",
  MUTED = "var(--ink-muted)",
  ON = "var(--on-brand)";

export function PhoneTrivia(p: P) {
  const g = p.game;
  switch (g.stage) {
    case "setup":
      return p.isHost ? (
        <PhoneTriviaSetup {...p} />
      ) : (
        <Waiting {...p} title="Se está armando la trivia" text="El anfitrión está eligiendo las preguntas." />
      );
    case "forming":
      return <PhoneTeamPick t={p.t} room={p.room} game={g.roster} meId={p.meId} isHost={p.isHost} onSettings={p.onSettings} trivia />;
    case "loading":
      return <Waiting {...p} title="Armando tu trivia…" text="Mira la TV: en unos segundos sale la primera pregunta." pulse />;
    case "question":
      return <PhoneAnswer {...p} />;
    case "answer":
    case "blame":
    case "standings":
      return <PhoneResult {...p} />;
    case "final":
      return <PhoneFinal {...p} />;
  }
}

// ---------- arriba ----------

function Top({ t, room, game, meId, isHost, onSettings }: P) {
  const me = room.players.find((x) => x.id === meId);
  const k = teamOfPlayer(game, meId);
  const color = k == null ? (me?.color ?? "var(--brand-3)") : sideColor(game, k);
  const label = k == null || game.settings.versus ? `${me?.name ?? ""} · Trivia` : `${me?.name ?? ""} · ${game.teams[k].name}`;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <span
        className="gs"
        style={{
          height: 38,
          borderRadius: 999,
          padding: "0 14px 0 5px",
          display: "inline-flex",
          alignItems: "center",
          gap: 9,
          fontSize: 13,
          fontWeight: 700,
          minWidth: 0,
        }}
      >
        <span
          style={{
            width: 28,
            height: 28,
            borderRadius: "50%",
            flex: "none",
            background: color,
            color: ON,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          {initial(me?.name ?? "?")}
        </span>
        <span className="ptm-ell">{label}</span>
      </span>
      {isHost && IN_GAME.includes(game.stage) && <HostIcons t={t} game={game} />}
      {onSettings && (
        <button
          type="button"
          className="gs"
          onClick={onSettings}
          style={{ height: 36, borderRadius: 999, padding: "0 14px", fontSize: 13, fontWeight: 700 }}
        >
          Anfitrión
        </button>
      )}
    </div>
  );
}

function Waiting(p: P & { title: string; text: string; pulse?: boolean }) {
  return (
    <Shell testId="phone-trivia-wait">
      <Top {...p} onSettings={p.isHost ? p.onSettings : undefined} />
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          textAlign: "center",
        }}
      >
        {p.pulse ? (
          <span className="ptv-pulse" style={{ width: 18, height: 18, borderRadius: "50%", background: "var(--brand)" }} />
        ) : (
          <FloatingQs />
        )}
        <h1 className="disp">{p.title}</h1>
        <p className="ptm-lead" style={{ maxWidth: 300 }}>
          {p.text}
        </p>
        {p.game.problem && (
          <div className="g ptm-note" style={{ color: "var(--gold)" }}>
            {p.game.problem}
          </div>
        )}
      </div>
    </Shell>
  );
}

// ---------- «Arma la trivia» ----------

type Opt = { value: string; label: string; n: number };
type Filters = { total: number; min: number; secs: number; decade: Opt[]; genre: Opt[]; artist: Opt[]; sung: Opt[] };

const TABS: { by: FilterBy; label: string }[] = [
  { by: "all", label: "Todo" },
  { by: "decade", label: "Década" },
  { by: "genre", label: "Género" },
  { by: "artist", label: "Artista" },
  { by: "sung", label: "Cantadas" },
];

function Seg<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { v: T; label: string; sub?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="ptm-seg" role="group">
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          aria-pressed={o.v === value}
          onClick={() => onChange(o.v)}
          style={o.sub ? { height: "auto", minHeight: 46, padding: "6px 14px", lineHeight: "16px", flex: 1 } : undefined}
        >
          <span style={{ display: "block" }}>{o.label}</span>
          {o.sub && <span style={{ display: "block", fontSize: 11, fontWeight: 600, opacity: 0.7 }}>{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

function Card({ title, children, style }: { title: string; children: React.ReactNode; style?: CSSProperties }) {
  return (
    <div className="g" style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 10, ...style }}>
      <span className="lbl" style={{ color: MUTED, fontSize: 11 }}>
        {title}
      </span>
      {children}
    </div>
  );
}

export function PhoneTriviaSetup(p: P) {
  const { t, game, room } = p;
  const [f, setF] = useState<Filters | null>(null);
  const [failed, setFailed] = useState(false);
  const [s, setS] = useState<TriviaSettings>(() => ({ ...game.settings }));
  const [tab, setTab] = useState<FilterBy>(game.settings.filter.by);
  useEffect(() => {
    getJson<Filters>("/api/trivia/filters")
      .then((r) => {
        setF(r);
        setS((x) => ({ ...x, secs: x.secs || r.secs }));
      })
      .catch((e) => {
        setFailed(true);
        log("error", "trivia: no se pudieron leer los filtros", { error: String(e) });
      });
  }, []);
  const base = f?.secs ?? game.settings.secs ?? 15;
  const min = f?.min ?? 15;
  const list = tab === "all" ? [] : (f?.[tab] ?? []);
  const pickFilter = (filter: TriviaFilter) => setS((x) => ({ ...x, filter }));
  const n = s.filter.by === "all" ? (f?.total ?? 0) : (f?.[s.filter.by]?.find((o) => o.value === s.filter.value)?.n ?? 0);
  const people = inRoom(room).length;
  const tooFew = !!f && n < min;
  const teams = game.roster.teams.filter((tm) => tm.members.length);
  return (
    <Shell testId="phone-trivia-setup">
      <Top {...p} onSettings={p.onSettings} />
      <div>
        <h1 className="disp">Arma la trivia</h1>
        <p className="ptm-lead">Preguntas con tus propias canciones. Más rápido, más puntos.</p>
      </div>
      <Card title="Quiénes juegan">
        <Seg
          value={s.versus}
          onChange={(versus) => setS((x) => ({ ...x, versus }))}
          options={[
            { v: false, label: "Equipos", sub: teams.length ? listJoin(teams.map((tm) => tm.name)) : "se arman ahora" },
            { v: true, label: "Cada uno", sub: `${people} ${people === 1 ? "jugador" : "jugadores"}` },
          ]}
        />
      </Card>
      <Card title="De qué canciones">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {TABS.map((x) => (
            <button
              key={x.by}
              type="button"
              className="gs"
              aria-pressed={tab === x.by}
              onClick={() => {
                setTab(x.by);
                if (x.by === "all") pickFilter({ by: "all", value: "" });
              }}
              style={{
                height: 34,
                borderRadius: 999,
                padding: "0 14px",
                fontSize: 13,
                fontWeight: 700,
                flex: "none",
                ...(tab === x.by ? { background: "var(--ink)", color: "var(--atmo-deep)" } : {}),
              }}
            >
              {x.label}
            </button>
          ))}
        </div>
        {!f && !failed && <span style={{ fontSize: 13, color: MUTED }}>Contando canciones…</span>}
        {failed && <span style={{ fontSize: 13, color: "var(--gold)" }}>No pudimos leer la biblioteca. Igual puedes jugar con todo.</span>}
        {tab === "all" && f && (
          <span style={{ fontSize: 14, color: SOFT }}>
            Un poco de todo: <b style={{ color: "var(--ink)" }}>{f.total} canciones</b>.
          </span>
        )}
        {tab !== "all" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {list.map((o) => {
              const on = s.filter.by === tab && s.filter.value === o.value;
              const off = o.n < min;
              return (
                <button
                  key={o.value}
                  type="button"
                  className="gs"
                  disabled={off}
                  onClick={() => pickFilter({ by: tab, value: o.value })}
                  aria-pressed={on}
                  data-testid={`filter-${tab}-${o.value}`}
                  style={{
                    height: 38,
                    borderRadius: 999,
                    padding: "0 14px",
                    fontSize: 13,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    ...(on ? { background: tint("var(--brand)", 22), boxShadow: "inset 0 0 0 1.5px var(--brand)" } : {}),
                    ...(off ? { opacity: 0.4, cursor: "not-allowed" } : {}),
                  }}
                >
                  {o.label} <span style={{ color: MUTED, fontWeight: 600 }}>{o.n}</span>
                </button>
              );
            })}
            {f && list.length === 0 && <span style={{ fontSize: 13, color: MUTED }}>Aquí todavía no hay nada.</span>}
          </div>
        )}
        {tab !== "all" && f && list.some((o) => o.n < min) && (
          <span style={{ fontSize: 12, color: MUTED }}>Los que tienen menos de {min} canciones no alcanzan para una partida.</span>
        )}
      </Card>
      <Card title="Cuántas preguntas">
        <Seg
          value={s.length}
          onChange={(length) => setS((x) => ({ ...x, length }))}
          options={[8, 12, 20].map((v) => ({ v, label: String(v), sub: v === 8 ? "rapidito" : v === 12 ? "normal" : "largo" }))}
        />
      </Card>
      <Card title="Tiempo para responder">
        <Seg
          value={s.secs}
          onChange={(secs) => setS((x) => ({ ...x, secs }))}
          options={[
            { v: Math.max(5, base - 5), label: `${Math.max(5, base - 5)} s`, sub: "rápido" },
            { v: base, label: `${base} s`, sub: "normal" },
            { v: base + 5, label: `${base + 5} s`, sub: "con calma" },
          ]}
        />
        <span style={{ fontSize: 12, color: MUTED }}>La del año tiene 5 segundos más.</span>
      </Card>
      {!s.versus && (
        <button
          type="button"
          className="g ptm-note"
          onClick={() => setS((x) => ({ ...x, blame: !x.blame }))}
          aria-pressed={s.blame}
          style={{ textAlign: "left", display: "flex", alignItems: "center", gap: 12 }}
        >
          <Toggle on={s.blame} />
          <span style={{ flex: 1 }}>
            <b style={{ color: "var(--ink)" }}>¿Quién tuvo la culpa?</b>
            <br />
            Después de cada respuesta, la TV muestra lo que votó cada uno.
          </span>
        </button>
      )}
      {game.problem && (
        <div className="g ptm-note" style={{ color: "var(--gold)" }} data-testid="trivia-problem">
          {game.problem}
        </div>
      )}
      <div className="ptm-foot">
        <div className="g ptm-note">Al empezar se vacía la cola de canciones.</div>
        <button
          type="button"
          className="ptm-go"
          disabled={tooFew}
          onClick={() => send(t)({ type: "triviaStart", settings: s })}
          data-testid="trivia-start"
        >
          {tooFew
            ? `Ese filtro tiene pocas canciones`
            : s.versus
              ? `Empezar: ${s.length} preguntas`
              : teams.length
                ? `Empezar: ${s.length} preguntas`
                : "Siguiente: armen los equipos"}
        </button>
      </div>
    </Shell>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 46,
        height: 28,
        borderRadius: 999,
        flex: "none",
        position: "relative",
        background: on ? "var(--brand)" : tint("var(--ink)", 16),
        transition: "background .2s",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: on ? 21 : 3,
          width: 22,
          height: 22,
          borderRadius: "50%",
          background: "var(--ink)",
          transition: "left .2s",
        }}
      />
    </span>
  );
}

// ---------- responder ----------

function useLeft(t: Taki, g: TriviaGame) {
  const now = useNow(200) + t.clockOffset;
  const at = g.pausedAt ?? now;
  return { left: Math.max(0, (g.deadline - at) / 1000), total: Math.max(1, (g.deadline - g.startedAt) / 1000) };
}

function ShapeIcon({ q, i, size }: { q: Question; i: number; size: number }) {
  const s = shapeOf(q, i);
  const tf = isTF(q);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "none" }}>
      <path d={s.path} fill={tf ? "none" : ON} stroke={ON} strokeWidth={tf ? 3 : 0} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const THIS_YEAR = new Date().getFullYear();
const MIN_YEAR = 1950;
/** Cuántos px de recorrido del dedo son un año. */
const PX_PER_YEAR = 24;

/**
 * El año con el dedo: arrastrar hacia arriba o a la derecha sube, hacia abajo o
 * a la izquierda baja, desde donde sea que empieces a tocar. El panel atrapa el
 * gesto: la página no se mueve ni se recarga. «−» y «+» para el ajuste fino.
 */
function YearPad({ year, setYear }: { year: number; setYear: (f: (y: number) => number) => void }) {
  const drag = useRef<{ x: number; y: number; from: number; id: number } | null>(null);
  const [active, setActive] = useState(false);
  const clamp = (y: number) => Math.max(MIN_YEAR, Math.min(THIS_YEAR, y));
  const set = (next: number) =>
    setYear((y) => {
      const v = clamp(next);
      if (v !== y) tick();
      return v;
    });
  return (
    <div className="ptv-ypad-wrap">
      <div
        className={`ptv-ypad ${active ? "on" : ""}`}
        role="slider"
        tabIndex={0}
        aria-label="Año: desliza hacia arriba para subir y hacia abajo para bajar"
        aria-valuemin={MIN_YEAR}
        aria-valuemax={THIS_YEAR}
        aria-valuenow={year}
        data-testid="year-pad"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, from: year, id: e.pointerId };
          setActive(true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const moved = e.clientX - d.x + (d.y - e.clientY);
          set(d.from + Math.round(moved / PX_PER_YEAR));
        }}
        onPointerUp={() => {
          drag.current = null;
          setActive(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setActive(false);
        }}
        onKeyDown={(e) => {
          const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
          if (k) {
            e.preventDefault();
            set(year + k);
          }
        }}
      >
        <span className="ptv-ypad-hint" aria-hidden="true">
          ▲
        </span>
        <span className="disp ptv-ypad-n" data-testid="year-value">
          {year}
        </span>
        <span className="ptv-ypad-hint" aria-hidden="true">
          ▼
        </span>
        <span className="ptv-ypad-help">Desliza el dedo: arriba sube, abajo baja</span>
      </div>
      <div className="ptv-ypad-steps">
        <button type="button" className="gs ptv-step" aria-label="Un año menos" onClick={() => set(year - 1)}>
          −
        </button>
        <span className="ptv-ypad-range">
          {MIN_YEAR} – {THIS_YEAR}
        </span>
        <button type="button" className="gs ptv-step" aria-label="Un año más" onClick={() => set(year + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

function PhoneAnswer(p: P) {
  const { t, game: g, meId, isHost } = p;
  const q = current(g)!;
  const k = KIND[q.kind];
  const { left, total } = useLeft(t, g);
  const key = `${g.total}-${g.current}`;
  const [mine, setMine] = useState<{ key: string; choice: number } | null>(null);
  const [year, setYear] = useState(2000);
  useEffect(() => setYear(2000), [key]);
  const playing = teamOfPlayer(g, meId) != null;
  const done = g.answered.includes(meId) || mine?.key === key;
  const answer = (choice: number) => {
    if (done) return;
    setMine({ key, choice });
    send(t)({ type: "triviaAnswer", choice });
    buzz();
  };
  const tf = isTF(q);
  const header = (
    <>
      <Top {...p} onSettings={isHost ? p.onSettings : undefined} />
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                height: 26,
                padding: "0 12px",
                borderRadius: 999,
                display: "inline-flex",
                alignItems: "center",
                fontSize: 12,
                fontWeight: 800,
                color: ON,
                background: k.color,
              }}
            >
              {k.label}
            </span>
            <span style={{ fontSize: 13, color: MUTED }}>
              {g.current + 1} de {g.total}
            </span>
          </span>
          <span
            className="disp"
            style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}
            data-testid="phone-trivia-left"
          >
            {g.pausedAt != null ? "En pausa" : Math.ceil(left)}
          </span>
        </div>
        <div className="ptv-clock">
          <span style={{ width: `${(left / total) * 100}%`, background: k.color }} />
        </div>
        <h1 className="disp" style={{ fontSize: 24, lineHeight: "28px" }}>
          {q.prompt}
        </h1>
        {q.kind === "lyric" && q.line && <p style={{ margin: 0, fontSize: 15, lineHeight: "21px", color: SOFT }}>«{q.line} …»</p>}
        {(tf || q.kind === "fact") && q.line && <p style={{ margin: 0, fontSize: 16, lineHeight: "22px", fontWeight: 600 }}>{q.line}</p>}
        {q.kind === "year" && q.song && (
          <p style={{ margin: 0, fontSize: 15, color: SOFT }}>
            {q.song.title} · {q.song.artist}
          </p>
        )}
      </div>
    </>
  );
  if (!playing)
    return (
      <Shell testId="phone-trivia-watch">
        {header}
        <div className="g ptm-note">Esta partida ya empezó. Entras en la siguiente; mientras tanto, mira la TV.</div>
        {isHost && <HostControls {...p} />}
      </Shell>
    );
  if (done) {
    const c = mine?.key === key ? mine.choice : null;
    return (
      <Shell testId="phone-trivia-sent">
        {header}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            textAlign: "center",
          }}
        >
          {c != null && q.kind !== "year" ? (
            <span
              className="ptv-ring"
              style={{
                width: 110,
                height: 110,
                borderRadius: 30,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: shapeOf(q, c).color,
              }}
            >
              <ShapeIcon q={q} i={c} size={54} />
            </span>
          ) : (
            <span className="disp ptv-ring" style={{ fontSize: 64, fontWeight: 700, color: "var(--gold)" }}>
              {c ?? "✓"}
            </span>
          )}
          <h1 className="disp">Listo, ya mandaste</h1>
          <p className="ptm-lead">
            {c != null && q.kind !== "year" ? `Dijiste ${said(q, c)}.` : ""} Mira la TV mientras responden los demás.
          </p>
        </div>
        {isHost && <HostControls {...p} />}
      </Shell>
    );
  }
  return (
    <Shell testId="phone-trivia-answer">
      {header}
      {q.kind === "year" ? (
        <div className="g" style={{ borderRadius: 26, padding: 18, display: "flex", flexDirection: "column", gap: 18 }}>
          <YearPad year={year} setYear={setYear} />
          <button
            type="button"
            className="ptm-go"
            onClick={() => answer(year)}
            data-testid="year-send"
            style={{ background: "var(--gold)" }}
          >
            Mandar {year}
          </button>
        </div>
      ) : (
        <div className={`ptv-tiles ${tf ? "tf" : ""}`}>
          {q.options.map((text, i) => (
            <button
              key={i}
              type="button"
              className="ptv-tile"
              onClick={() => answer(i)}
              disabled={g.pausedAt != null}
              aria-label={`${shapeOf(q, i).name}: ${text}`}
              data-testid={`opt-${i}`}
              style={{ background: shapeOf(q, i).color }}
            >
              <ShapeIcon q={q} i={i} size={tf ? 40 : 30} />
              <span>{text}</span>
            </button>
          ))}
        </div>
      )}
      {isHost && <HostControls {...p} />}
    </Shell>
  );
}

// ---------- el resultado ----------

const CONF = ["var(--brand)", "var(--brand-2)", "var(--gold)", "var(--lime)", "var(--success)"];

function PhoneResult(p: P) {
  const { room, game: g, meId, isHost } = p;
  const q = current(g)!;
  const k = teamOfPlayer(g, meId);
  const res = lastResults(g);
  const r = k == null ? null : res.find((x) => x.team === k);
  const vote = r?.votes.find((v) => v.player === meId);
  const year = q.kind === "year";
  const right = !!r && (r.correct || (year && r.points > 0 && r.choice === q.answer));
  const near = year && !!r && r.points > 0 && !right;
  const totals = useMemo(() => totalsUntil(g, g.current + 1), [g.current, g.results.length]);
  const order = ranking(totals);
  const place = k == null ? null : order.indexOf(k) + 1;
  const off = year && vote ? Math.abs(vote.choice - (q.answer ?? vote.choice)) : 0;
  const anim = !r || r.choice == null ? "ptv-shake" : right ? "ptv-ring" : near ? "ptv-wobble" : "ptv-shake";
  const color = right ? "var(--success)" : near ? "var(--gold)" : "var(--coral)";
  const head = !r
    ? "Así quedó"
    : r.choice == null
      ? "Se acabó el tiempo"
      : right
        ? "¡Bien!"
        : near
          ? off <= 2
            ? "¡Casi!"
            : "Más o menos"
          : "Esta no";
  const playing = q.playing ?? q.song;
  return (
    <Shell testId="phone-trivia-result">
      <Top {...p} onSettings={isHost ? p.onSettings : undefined} />
      {right && (
        <div aria-hidden="true" style={{ position: "fixed", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
          {Array.from({ length: 24 }, (_, i) => (
            <span
              key={i}
              className="ptv-conf"
              style={{ left: `${(i * 41) % 100}%`, background: CONF[i % CONF.length], animationDelay: `${(i % 8) * 0.08}s` }}
            />
          ))}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center", paddingTop: 8 }}>
        <span
          className={anim}
          style={{
            width: 96,
            height: 96,
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: color,
            boxShadow: `0 0 40px ${tint(color, 45)}`,
          }}
        >
          <svg
            width="46"
            height="46"
            viewBox="0 0 24 24"
            fill="none"
            stroke={ON}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={right ? "M5 12.5l4.5 4.5L19 7.5" : near ? "M5 12h14" : "M6 6l12 12M18 6 6 18"} />
          </svg>
        </span>
        <h1 className="disp" data-testid="phone-trivia-verdict">
          {head}
        </h1>
        <span className="disp" style={{ fontSize: 40, lineHeight: "44px", fontWeight: 700, color: r?.points ? "var(--success)" : MUTED }}>
          +{thousands(r?.points ?? 0)}
        </span>
        <p className="ptm-lead" style={{ margin: 0 }}>
          Era <b style={{ color: "var(--ink)" }}>{truth(q)}</b>
          {vote && (year ? ` · dijiste ${vote.choice}${off ? ` (por ${off})` : ""}` : ` · dijiste ${said(q, vote.choice)}`)}
        </p>
      </div>
      {year && r && <YearRuler q={q} r={r.choice} mine={vote?.choice ?? null} />}
      {r && !g.settings.versus && (
        <div className="g ptm-note" data-testid="phone-trivia-story">
          {teamStory(room, g, q, r, meId)}
        </div>
      )}
      {place != null && (
        <div className="g" style={{ borderRadius: 18, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
          <span className="disp" style={{ fontSize: 22, fontWeight: 700, color: place === 1 ? "var(--gold)" : "var(--ink)" }}>
            {place}.º
          </span>
          <span style={{ flex: 1, color: SOFT }}>
            {g.settings.versus ? "vas" : `${g.teams[k!].name} va`} con <b style={{ color: "var(--ink)" }}>{thousands(totals[k!] ?? 0)}</b>
          </span>
        </div>
      )}
      {playing && (
        <div
          className="gs"
          style={{ borderRadius: 999, height: 48, padding: "0 16px 0 6px", display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}
        >
          {playing.cover ? (
            <img alt="" src={playing.cover} style={{ width: 36, height: 36, borderRadius: 10, objectFit: "cover" }} />
          ) : (
            <span style={{ width: 6 }} />
          )}
          <span className="ptm-ell" style={{ flex: 1 }}>
            <b>Suena:</b> {playing.title} · {playing.artist}
          </span>
        </div>
      )}
      {isHost && <HostControls {...p} />}
    </Shell>
  );
}

function YearRuler({ q, r, mine }: { q: Question; r: number | null; mine: number | null }) {
  const ys = [q.answer ?? 2000, r, mine].filter((y): y is number => y != null);
  let lo = Math.min(...ys) - 3,
    hi = Math.max(...ys) + 3;
  if (hi - lo < 16) {
    const mid = (hi + lo) / 2;
    lo = Math.round(mid - 8);
    hi = Math.round(mid + 8);
  }
  const X = (y: number) => `${((y - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="g" style={{ borderRadius: 22, padding: "26px 22px 34px" }}>
      <div style={{ position: "relative", height: 24 }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 9, height: 6, borderRadius: 3, background: tint("var(--ink)", 16) }} />
        <div
          style={{
            position: "absolute",
            top: -2,
            left: X(q.answer ?? 0),
            width: 4,
            height: 28,
            marginLeft: -2,
            borderRadius: 2,
            background: "var(--success)",
          }}
        />
        <span
          style={{
            position: "absolute",
            top: 30,
            left: X(q.answer ?? 0),
            transform: "translateX(-50%)",
            fontSize: 12,
            fontWeight: 800,
            color: "var(--success)",
          }}
        >
          {q.answer}
        </span>
        {mine != null && (
          <span
            className="ptv-ring"
            style={{
              position: "absolute",
              top: 2,
              left: X(mine),
              width: 20,
              height: 20,
              marginLeft: -10,
              borderRadius: "50%",
              background: "var(--gold)",
              border: "3px solid var(--atmo-deep)",
            }}
          />
        )}
        {r != null && r !== mine && (
          <span
            style={{
              position: "absolute",
              top: 4,
              left: X(r),
              width: 16,
              height: 16,
              marginLeft: -8,
              borderRadius: "50%",
              background: "var(--ink)",
              border: "3px solid var(--atmo-deep)",
            }}
          />
        )}
      </div>
      <div style={{ display: "flex", gap: 14, justifyContent: "center", marginTop: 26, fontSize: 12, color: MUTED }}>
        {mine != null && <span>● tú</span>}
        {r != null && r !== mine && <span>● tu equipo</span>}
      </div>
    </div>
  );
}

// ---------- el final ----------

function PhoneFinal(p: P) {
  const { t, room, game: g, meId, isHost } = p;
  const totals = totalsUntil(g, g.results.length);
  const order = ranking(totals);
  const k = teamOfPlayer(g, meId);
  const won = k != null && g.winners.includes(k);
  const names = listJoin(g.winners.map((w) => g.teams[w]?.name ?? ""));
  return (
    <Shell testId="phone-trivia-final">
      <Top {...p} onSettings={isHost ? p.onSettings : undefined} />
      <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: 8, alignItems: "center", paddingTop: 10 }}>
        <span className="lbl" style={{ color: "var(--spark)" }}>
          Se acabó la trivia
        </span>
        <h1 className="disp" style={{ fontSize: 36, lineHeight: "40px" }}>
          {won ? (g.settings.versus ? "¡Ganaste!" : "¡Ganó tu equipo!") : `Ganó ${names}`}
        </h1>
        {k != null && (
          <ShareResult
            spec={{
              mode: "Trivia musical",
              headline: won ? (g.settings.versus ? "¡Gané la trivia!" : "¡Ganamos la trivia!") : "¡Jugué la trivia!",
              name: g.teams[k]?.name ?? "Yo",
              color: sideColor(g, k),
              detail: `${g.results.length} preguntas · ${g.settings.versus ? "cada uno por su lado" : `equipo ${g.teams[k]?.name ?? ""}`}`,
              stats: [
                { label: "Puesto", value: `${order.indexOf(k) + 1}.º` },
                { label: "Puntos", value: thousands(totals[k] ?? 0) },
              ],
              wall: g.lineup.map((c) => c.cover),
              rows: order
                .slice(0, 4)
                .map((i) => ({ name: g.teams[i]?.name ?? "", value: thousands(totals[i] ?? 0), color: sideColor(g, i), me: i === k })),
            }}
          />
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {order.slice(0, 8).map((i, n) => (
          <div
            key={i}
            className="g"
            style={{
              borderRadius: 18,
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              gap: 12,
              ...(i === k ? { boxShadow: `inset 0 0 0 2px ${sideColor(g, i)}` } : {}),
            }}
          >
            <span className="disp" style={{ width: 34, fontSize: 20, fontWeight: 700, color: n === 0 ? "var(--gold)" : MUTED }}>
              {n + 1}.º
            </span>
            <span style={{ width: 12, height: 12, borderRadius: "50%", background: sideColor(g, i) }} />
            <span className="ptm-ell" style={{ flex: 1, fontWeight: 700 }}>
              {g.teams[i]?.name}
            </span>
            <span className="disp" style={{ fontSize: 18, fontWeight: 700 }}>
              {thousands(totals[i] ?? 0)}
            </span>
          </div>
        ))}
      </div>
      <div className="ptm-foot">
        {isHost ? (
          <>
            <button type="button" className="ptm-go" onClick={() => send(t)({ type: "triviaNext" })} data-testid="trivia-again">
              Otra partida
            </button>
            {p.onSettings && (
              <button
                type="button"
                className="gs"
                onClick={p.onSettings}
                style={{ height: 48, borderRadius: 999, fontSize: 14, fontWeight: 700 }}
              >
                Cambiar de modo
              </button>
            )}
          </>
        ) : (
          <WaitHost room={room} />
        )}
        <FeedbackButton where="phone-trivia-final" className="btn btn-ghost btn-sm" label="¿Cómo estuvo? Opina o reporta un error" />
      </div>
    </Shell>
  );
}

// ---------- controles del anfitrión ----------

const STEPS: { stage: TriviaGame["stage"]; label: string }[] = [
  { stage: "question", label: "Pregunta" },
  { stage: "answer", label: "Respuesta" },
  { stage: "blame", label: "La culpa" },
  { stage: "standings", label: "Así van" },
];

const IN_GAME: TriviaGame["stage"][] = ["question", "answer", "blame", "standings"];
const PLAY = "M7 4.5l12 7.5-12 7.5z";
const PAUSE = "M7 5h4v14H7zM13 5h4v14h-4z";
const NEXT = "M5 5l10 7-10 7zM19 5v14";

/** Arriba, junto a tu nombre: pausar y pasar a lo siguiente, como íconos. */
function HostIcons({ t, game: g }: { t: Taki; game: TriviaGame }) {
  const s = send(t);
  const paused = g.pausedAt != null;
  const last = g.current + 1 >= g.total;
  const skip =
    g.stage === "question" ? "Cerrar la pregunta" : g.stage === "standings" ? (last ? "Ir al final" : "Siguiente pregunta") : "Saltar";
  return (
    <span className="ptm-hicons" role="group" aria-label="Controles del anfitrión">
      <button
        type="button"
        className="gs ptm-hicon"
        aria-label={paused ? "Seguir" : "Pausar"}
        title={paused ? "Seguir" : "Pausar"}
        onClick={() => s({ type: "triviaPause", paused: !paused })}
        data-testid="trivia-pause"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d={paused ? PLAY : PAUSE} />
        </svg>
      </button>
      <button
        type="button"
        className="gs ptm-hicon main"
        aria-label={skip}
        title={skip}
        onClick={() => s({ type: "triviaSkip" })}
        data-testid="trivia-skip"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={NEXT} />
        </svg>
      </button>
    </span>
  );
}

function HostControls({ t, game: g }: P) {
  const s = send(t);
  const steps = STEPS.filter((x) => x.stage !== "blame" || (g.settings.blame && !g.settings.versus));
  const at = steps.findIndex((x) => x.stage === g.stage);
  return (
    <div
      className="g"
      style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}
      data-testid="trivia-host"
    >
      <span className="lbl" style={{ color: MUTED, fontSize: 11 }}>
        Anfitrión · pregunta {g.current + 1} de {g.total}
      </span>
      <div style={{ display: "flex", gap: 6 }}>
        {steps.map((x, i) => (
          <span
            key={x.stage}
            style={{
              flex: 1,
              height: 30,
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: 700,
              ...(i === at
                ? { background: "var(--ink)", color: "var(--atmo-deep)" }
                : i < at
                  ? { background: tint("var(--ink)", 12), color: SOFT }
                  : { background: tint("var(--ink)", 5), color: MUTED }),
            }}
          >
            {x.label}
          </span>
        ))}
      </div>
      {!g.settings.versus && (
        <button
          type="button"
          onClick={() => s({ type: "triviaBlame", on: !g.settings.blame })}
          aria-pressed={g.settings.blame}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            background: "none",
            border: 0,
            padding: 0,
            textAlign: "left",
            fontSize: 13,
            color: SOFT,
          }}
        >
          <Toggle on={g.settings.blame} />
          Mostrar «¿Quién tuvo la culpa?»
        </button>
      )}
    </div>
  );
}
