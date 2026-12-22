// Biblioteca → Con problemas → Letras: «Revisar letras» con Whisper y la lista
// de lo que encontró, de lo más grave a lo menos. Cada canción se puede
// escuchar con su letra al ritmo (desde donde falla) y arreglar con un toque:
// «Está bien», «Correr N s», «Sincronizar con el audio» o «Elegir otra letra».
import { useEffect, useRef, useState } from "react";
import type { LyricLine } from "@taki/protocol";
import { getJson } from "../lib/api";
import { Icon } from "../ui/bits";
import { LyricsEditor } from "./LyricsEditor";
import { PickLyricsDialog } from "./LyricsTools";
import { log } from "../lib/logger";
import { stopPreview } from "../lib/preview";
import { Cover } from "./Cover";
import { fmtSeconds, ISSUES, LYRICS_ISSUES, reviewText, type AdminSong } from "./library";

type Status = {
  canReview: boolean;
  running: boolean;
  pending: number;
  reviewed: number;
  byUser: number;
  waitingAi: number;
  progress: {
    total: number;
    done: number;
    found: number;
    current: { id: string; title: string; artist: string; sinceMs: number } | null;
    waitingFor: "singing" | "busy" | "importing" | null;
    error: string | null;
  };
};

const WAITING: Record<NonNullable<Status["progress"]["waitingFor"]>, string> = {
  singing: "En pausa: alguien está cantando. Sigue cuando termine.",
  busy: "En pausa: la compu está ocupada. Sigue en un ratito.",
  importing: "En pausa: primero termina la carga de canciones.",
};

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
  return data as T;
}

/** La tarjeta de arriba: cuántas faltan y cómo va Whisper. */
export function ReviewStatus({ onProgress }: { onProgress: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(-1);

  const load = () =>
    getJson<Status>("/api/admin/lyrics-review")
      .then((s) => {
        setSt(s);
        // Cada canción revisada puede sumar una fila a la lista.
        if (s.progress.done !== done.current) {
          if (done.current >= 0) onProgress();
          done.current = s.progress.done;
        }
      })
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    const id = setInterval(load, st?.running ? 2000 : 15_000);
    return () => clearInterval(id);
  }, [st?.running]);

  const start = async () => {
    setError(null);
    try {
      setSt(await call<Status>("/api/admin/lyrics-review", "POST"));
      log("info", "Biblioteca: revisión de letras iniciada");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const stop = async () => setSt(await call<Status>("/api/admin/lyrics-review", "DELETE"));

  if (!st) return null;
  const p = st.progress;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <section className="card review-status" aria-label="Revisión de letras" data-testid="review-status">
      <div className="row">
        <div>
          <b>Revisar letras</b>
          <p className="muted">
            Whisper escucha cada canción y la compara con su letra: si es la correcta y si sale a tiempo. Tarda cerca de medio minuto por
            canción, en segundo plano.
          </p>
        </div>
        {st.running ? (
          <button type="button" className="btn btn-sm" onClick={stop}>
            Detener
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={start}
            disabled={!st.canReview || st.pending === 0}
            data-testid="review-start"
          >
            {!st.canReview
              ? "Revisar letras"
              : st.pending
                ? `Revisar ${st.pending} ${st.pending === 1 ? "pendiente" : "pendientes"}`
                : "Todo revisado"}
          </button>
        )}
      </div>
      {st.running && (
        <div className="review-run" aria-live="polite">
          <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <span>
            {p.waitingFor ? WAITING[p.waitingFor] : p.current ? `Escuchando «${p.current.title}» de ${p.current.artist}` : "Preparando…"}
          </span>
          <span className="muted">
            {p.done} de {p.total} · {p.found} con algo por revisar
          </span>
        </div>
      )}
      <p className="faint">
        {st.reviewed} revisadas ({st.byUser} las escuchaste tú) · {st.pending} pendientes
        {st.waitingAi > 0 && ` · ${st.waitingAi} esperan su voz separada con IA`}
      </p>
      {!st.canReview && <p className="muted">Para revisar letras hace falta Whisper: instálalo en el Doctor → «Letras con IA».</p>}
      {(error || p.error) && <p className="err-text">{error ?? p.error}</p>}
    </section>
  );
}

/** Una canción de la lista, con lo que encontró y cómo arreglarla. */
const CLOCK = "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0";
const WAVE = "M3 12h2M7 8v8M11 4v16M15 8v8M19 11v2";
const PENCIL = "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4";
const LIST = "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01";
const MORE = "M5 12h.01M12 12h.01M19 12h.01";
const CHECK = "M5 12.5l4.5 4.5L19 7";

/** Cuánto se queda el resultado en la tarjeta antes de irse. */
const SETTLE_MS = 5000;
const LEAVE_MS = 450;

export function ReviewRow({
  s,
  onOpen,
  onChange,
  onHold,
  resolved = false,
}: {
  s: AdminSong;
  onOpen: () => void;
  onChange: () => void;
  /** Mientras está en `true`, la lista la sigue mostrando aunque ya no tenga problemas. */
  onHold?: (hold: boolean) => void;
  /** Ya no está en la lista (se arregló): al final se va entera, no solo el mensaje. */
  resolved?: boolean;
}) {
  const issue = LYRICS_ISSUES.find((i) => s.issues.includes(i));
  const r = s.review;
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [done, setDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [dialog, setDialog] = useState<null | "edit" | "pick">(null);
  const timers = useRef<number[]>([]);
  const li = useRef<HTMLLIElement>(null);
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  if (!issue) return null;

  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  /** Se queda unos segundos con el resultado y luego se va suave. */
  const settle = (text: string) => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setLeaving(false);
    setMsg({ text });
    setDone(true);
    onHold?.(true);
    onChange();
    later(SETTLE_MS, () => {
      // La altura de ahora, para que el hueco se cierre suave al irse.
      li.current?.style.setProperty("--row-h", `${li.current.offsetHeight}px`);
      setLeaving(true);
      later(LEAVE_MS, () => {
        onHold?.(false);
        if (!resolvedRef.current) {
          setMsg(null);
          setDone(false);
          setLeaving(false);
        }
      });
    });
  };
  const act = async (what: string, url: string, body?: unknown, ok?: string) => {
    setBusy(what);
    setMsg(null);
    try {
      const res = await call<{ message?: string; saved?: boolean }>(url, "POST", body);
      log("info", `Biblioteca: revisión de letra · ${what}`, { id: s.id });
      if (res.saved === false) setMsg({ text: res.message ?? "No se pudo arreglar", err: true });
      else settle(res.message ?? ok ?? "Listo");
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };
  const base = `/api/admin/songs/${s.id}/lyrics`;
  const canFix = s.aiSeparated && s.lyricLines > 0;

  return (
    <li
      className={`review-row${done ? " done" : ""}${leaving ? (resolved ? " leaving" : " msg-leaving") : ""}`}
      data-song={s.id}
      data-testid="review-row"
      ref={li}
    >
      <Cover src={s.cover} label={s.title} theme={s.genre} size={56} />
      <div className="review-what">
        <b className="ellipsis">{s.title}</b>
        <span className="muted ellipsis">{s.artist}</span>
        <span className="review-found">
          <span className="tag bad">{ISSUES[issue].label}</span>
          <span>{r ? reviewText(r) : ISSUES[issue].hint}</span>
        </span>
        {msg && (
          <span className={`review-msg ${msg.err ? "err-text" : "ok-text"}`} role="status">
            {msg.text}
          </span>
        )}
      </div>
      {s.lyricLines > 0 && s.syncedLyrics && <ListenCheck s={s} />}
      <div className="review-fix">
        {r?.shiftMs != null && (
          <button
            type="button"
            className={`icon-btn wide${r.verdict === "shifted" ? " primary" : ""}`}
            disabled={!!busy}
            data-tip={`Correr toda la letra ${fmtSeconds(r.shiftMs)} ${r.shiftMs > 0 ? "después" : "antes"}`}
            aria-label={`Correr toda la letra ${fmtSeconds(r.shiftMs)} ${r.shiftMs > 0 ? "después" : "antes"}`}
            onClick={() =>
              act(
                "correr",
                `${base}/shift`,
                { ms: r.shiftMs },
                `Listo: la letra se corrió ${r.shiftMs! > 0 ? "+" : "−"}${fmtSeconds(r.shiftMs!)}`,
              )
            }
          >
            {busy === "correr" ? <span className="spin" /> : <Icon d={CLOCK} size={18} />}
            {`${r.shiftMs > 0 ? "+" : "−"}${fmtSeconds(r.shiftMs)}`}
          </button>
        )}
        {canFix && !["lyricsWrong", "noLyrics", "lyricsUnclear"].includes(issue) && (
          <button
            type="button"
            className={`icon-btn${r?.verdict === "shifted" ? "" : " primary"}`}
            disabled={!!busy}
            data-tip="Sincronizar con el audio"
            aria-label="Sincronizar con el audio"
            onClick={() => act("sincronizar", `${base}/resync`)}
          >
            {busy === "sincronizar" ? <span className="spin" /> : <Icon d={WAVE} size={18} />}
          </button>
        )}
        <button type="button" className="icon-btn" data-tip="Editar letra" aria-label="Editar letra" onClick={() => setDialog("edit")}>
          <Icon d={PENCIL} size={18} />
        </button>
        <button
          type="button"
          className={`icon-btn${issue === "lyricsWrong" || issue === "noLyrics" ? " primary" : ""}`}
          data-tip="Elegir otra letra"
          aria-label="Elegir otra letra"
          onClick={() => setDialog("pick")}
        >
          <Icon d={LIST} size={18} />
        </button>
        <button
          type="button"
          className="icon-btn"
          data-tip="Más arreglos de la canción"
          aria-label="Más arreglos de la canción"
          onClick={onOpen}
        >
          <Icon d={MORE} size={18} />
        </button>
        {s.lyricLines > 0 && (
          <button
            type="button"
            className="icon-btn ok"
            disabled={!!busy}
            data-tip="Está bien: no vuelve a salir"
            aria-label="Está bien"
            onClick={() => act("está bien", `${base}/ok`, undefined, "Listo: ya no vuelve a salir en la revisión")}
          >
            <Icon d={CHECK} size={18} />
          </button>
        )}
      </div>
      {dialog === "edit" && (
        <LyricsEditor songId={s.id} title={s.title} onClose={(saved) => (setDialog(null), saved && settle("Letra guardada"))} />
      )}
      {dialog === "pick" && (
        <PickLyricsDialog
          songId={s.id}
          title={s.title}
          durationS={s.durationS}
          onClose={(text) => (setDialog(null), text && settle(text))}
        />
      )}
    </li>
  );
}

/** Un solo reproductor para toda la lista: tocar otra canción para la anterior. */
let playing: { id: string; stop: () => void } | null = null;
const LISTEN_S = 30;

/** Escuchar con la letra al ritmo, desde un poco antes de donde falla. */
function ListenCheck({ s }: { s: AdminSong }) {
  const [on, setOn] = useState(false);
  const [lines, setLines] = useState<LyricLine[] | null>(null);
  const [t, setT] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => stop(), []);
  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    if (playing?.id === s.id) playing = null;
    setOn(false);
  };
  const play = async () => {
    if (on) return stop();
    playing?.stop();
    stopPreview();
    const from = Math.max(0, ((s.review?.firstBadMs ?? 0) - 2000) / 1000);
    const a = new Audio(`/api/songs/${encodeURIComponent(s.id)}/audio#t=${from}`);
    audio.current = a;
    playing = { id: s.id, stop };
    setOn(true);
    setT(from * 1000);
    a.ontimeupdate = () => {
      setT(a.currentTime * 1000);
      if (a.currentTime > from + LISTEN_S) stop();
    };
    a.onended = stop;
    // play() dentro del toque (el iPhone no deja sonar audio sin un toque).
    a.play().catch((e: Error) => {
      if (e.name === "AbortError") return;
      log("warn", "No se pudo escuchar la canción", { id: s.id, error: String(e) });
      stop();
    });
    // La letra con el desfase ya aplicado, como la ve quien canta.
    if (!lines)
      getJson<{ lines: LyricLine[] }>(`/api/admin/songs/${s.id}/voices`)
        .then((r) => setLines(r.lines))
        .catch(() => setLines([]));
  };
  // La línea que va ahora y la siguiente.
  let i = -1;
  for (const [k, l] of (lines ?? []).entries()) if (l.tMs <= t) i = k;
  const now = i >= 0 ? lines?.[i]?.text : null;
  const next = lines?.[i + 1]?.text;

  return (
    <div className={`listen ${on ? "on" : ""}`}>
      <button
        type="button"
        className="btn btn-sm"
        onClick={play}
        aria-pressed={on}
        aria-label={on ? `Parar ${s.title}` : `Escuchar ${s.title} con su letra`}
      >
        {on ? "■ Parar" : "▶ Escuchar con la letra"}
      </button>
      {on && (
        <div className="listen-lyric" aria-live="polite" data-testid="listen-lyric">
          <span className="clock">{fmtClock(t)}</span>
          <b>{now || "…"}</b>
          {next && <span className="muted">{next}</span>}
        </div>
      )}
    </div>
  );
}

function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
