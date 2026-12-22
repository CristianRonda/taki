// Biblioteca → Con problemas → Letras: «Revisar letras» con Whisper y la lista
// de lo que encontró, de lo más grave a lo menos. Cada canción se puede
// escuchar con su letra al ritmo (desde donde falla) y arreglar con un toque:
// «Está bien», «Correr N s», «Sincronizar con el audio» o «Elegir otra letra».
import { useEffect, useRef, useState } from "react";
import type { LyricLine } from "@taki/protocol";
import { getJson } from "../lib/api";
import { Icon } from "../ui/bits";
import { openLyricsEditor } from "./editorHost";
import { PickLyricsDialog } from "./LyricsTools";
import { log } from "../lib/logger";
import { stopPreview } from "../lib/preview";
import { Cover } from "./Cover";
import { LYRICS_LIGHT } from "./songStatus";
import { fmtSeconds, ISSUES, LYRICS_ISSUES, reviewText, type AdminSong } from "./library";

type Status = {
  canReview: boolean;
  running: boolean;
  pending: number;
  reviewed: number;
  byUser: number;
  waitingAi: number;
  /** Cuántas se pueden arreglar solas («Arreglar todas»). */
  fixable: number;
  /** «Arreglar todas» en marcha. */
  fixing: {
    total: number;
    done: number;
    fixed: number;
    current: { title: string; artist: string } | null;
    what: "shift" | "resync" | null;
  } | null;
  progress: {
    total: number;
    done: number;
    found: number;
    current: { id: string; title: string; artist: string; sinceMs: number } | null;
    waitingFor: "paused" | "singing" | "busy" | "importing" | null;
    /** La pausó alguien desde aquí. */
    paused: boolean;
    /** «Seguir ya»: no espera a que la compu se desocupe. */
    ignoreBusy: boolean;
    error: string | null;
  };
};

const WAITING: Record<NonNullable<Status["progress"]["waitingFor"]>, string> = {
  paused: "En pausa: la pausaste tú. Toca «Seguir» para continuar.",
  singing: "En pausa: alguien está cantando. Sigue cuando termine.",
  busy: "Esperando a que la compu se desocupe (sigue sola en máximo 3 minutos).",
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
        // Y cada arreglo de «Arreglar todas» (al terminar también).
        const n = s.progress.done * 1000 + (s.fixing ? s.fixing.done : -1);
        if (n !== done.current) {
          if (done.current >= 0) onProgress();
          done.current = n;
        }
      })
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    const busy = st?.running || !!st?.fixing;
    const id = setInterval(load, busy ? 2000 : 15_000);
    return () => clearInterval(id);
  }, [st?.running, !!st?.fixing]);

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
  /** «Arreglar todas»: corre las corridas y sincroniza las de otra versión con la letra correcta. */
  const fixAll = async () => {
    setError(null);
    try {
      setSt(await call<Status>("/api/admin/lyrics-review/fix-all", "POST"));
      log("info", "Biblioteca: arreglar todas las letras");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  /** Pausar / seguir, o «Seguir ya» sin esperar a que la compu se desocupe. */
  const control = async (body: { paused?: boolean; ignoreBusy?: boolean }) => {
    setError(null);
    try {
      setSt(await call<Status>("/api/admin/lyrics-review", "PATCH", body));
      log("info", "Biblioteca: revisión de letras", body);
    } catch (e) {
      setError((e as Error).message);
    }
  };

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
          <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
            {st.progress.paused ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => control({ paused: false })}
                data-testid="review-resume"
              >
                ▶ Seguir
              </button>
            ) : (
              <button type="button" className="btn btn-sm" onClick={() => control({ paused: true })} data-testid="review-pause">
                ❚❚ Pausar
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={stop}>
              Detener
            </button>
          </div>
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
          <span className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            {p.waitingFor ? WAITING[p.waitingFor] : p.current ? `Escuchando «${p.current.title}» de ${p.current.artist}` : "Preparando…"}
            {p.waitingFor === "busy" && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => control({ ignoreBusy: true })}>
                Seguir ya
              </button>
            )}
          </span>
          {p.ignoreBusy && (
            <label className="row faint" style={{ gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked onChange={() => control({ ignoreBusy: false })} />
              No espera a que la compu se desocupe (desmárcalo si la compu se pone lenta)
            </label>
          )}
          <span className="muted">
            {p.done} de {p.total} · {p.found} con algo por revisar
          </span>
        </div>
      )}
      {(st.fixing || st.fixable > 0) && (
        <div className="row review-fixall" data-testid="review-fixall">
          {st.fixing ? (
            <span aria-live="polite">
              Arreglando {st.fixing.done} de {st.fixing.total}
              {st.fixing.current && ` · ${st.fixing.what === "shift" ? "corriendo" : "sincronizando"} «${st.fixing.current.title}»`}
              {st.fixing.fixed > 0 && ` · ${st.fixing.fixed} ya quedaron bien`}
            </span>
          ) : (
            <>
              <span className="muted">
                {st.fixable} {st.fixable === 1 ? "letra se puede arreglar sola" : "letras se pueden arreglar solas"}: las que van corridas y
                las que tienen los tiempos de otra versión. No toca las que hiciste o marcaste tú.
              </span>
              <button type="button" className="btn btn-primary btn-sm" onClick={fixAll} data-testid="review-fix-all">
                Arreglar {st.fixable === 1 ? "la" : `las ${st.fixable}`}
              </button>
            </>
          )}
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
const PLAY = "M8 5.5v13l10.5-6.5z";
const STOP = "M7.5 7.5h9v9h-9z";

/** Cuánto se queda el resultado en la tarjeta antes de irse. */
const SETTLE_MS = 5000;
const LEAVE_MS = 450;

export function ReviewRow({
  s,
  n,
  onOpen,
  onChange,
  onHold,
  resolved = false,
}: {
  s: AdminSong;
  /** Su número en la lista (como en una lista de canciones). */
  n?: number;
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
  const [dialog, setDialog] = useState<null | "pick">(null);
  const timers = useRef<number[]>([]);
  const li = useRef<HTMLLIElement>(null);
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  const player = useListen(s);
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
  const canPlay = s.lyricLines > 0 && s.syncedLyrics;

  return (
    <li
      className={`review-row${canPlay ? " can-play" : ""}${done ? " done" : ""}${leaving ? (resolved ? " leaving" : " msg-leaving") : ""}`}
      data-song={s.id}
      data-testid="review-row"
      ref={li}
    >
      <span className="review-n" aria-hidden="true">
        {n ?? ""}
      </span>
      <Cover src={s.cover} label={s.title} theme={s.genre} size={40} />
      <div className="review-what">
        <b className="ellipsis">{s.title}</b>
        <span className="muted ellipsis">{s.artist}</span>
      </div>
      {msg ? (
        <span className={`review-light ${msg.err ? "red" : "green"} review-msg`} role="status" data-tip={msg.text} tabIndex={0}>
          <i />
          <span className="ellipsis">{msg.text}</span>
        </span>
      ) : (
        <span
          className={`review-light ${LYRICS_LIGHT[issue] ?? "gray"}`}
          data-tip={r ? reviewText(r) : ISSUES[issue].hint}
          tabIndex={0}
          aria-label={`${ISSUES[issue].label}: ${r ? reviewText(r) : ISSUES[issue].hint}`}
        >
          <i />
          <span className="ellipsis">{ISSUES[issue].label}</span>
        </span>
      )}
      {canPlay ? (
        <button
          type="button"
          className={`review-play${player.on ? " on" : ""}`}
          onClick={player.toggle}
          aria-pressed={player.on}
          aria-expanded={player.on}
          aria-label={player.on ? `Parar ${s.title}` : `Escuchar ${s.title} con su letra`}
          data-tip={player.on ? "Parar" : "Escuchar con la letra"}
        >
          <Icon d={player.on ? STOP : PLAY} size={16} />
        </button>
      ) : null}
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
        <button
          type="button"
          className="icon-btn"
          data-tip="Editar letra"
          aria-label="Editar letra"
          onClick={() => openLyricsEditor({ songId: s.id, title: s.title, onClose: (saved) => saved && settle("Letra guardada") })}
        >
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
      <div className={`review-player${player.on ? " open" : ""}`} aria-hidden={!player.on}>
        <div>{player.on && <ListenPanel s={s} p={player} />}</div>
      </div>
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

export type Listen = ReturnType<typeof useListen>;

/** Escuchar con la letra al ritmo, desde un poco antes de donde falla. */
export function useListen(s: AdminSong) {
  const [on, setOn] = useState(false);
  const [lines, setLines] = useState<LyricLine[] | null>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(s.durationS * 1000);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => stop(), []);
  // Fino mientras suena (timeupdate llega pocas veces por segundo).
  useEffect(() => {
    if (!on) return;
    let raf = 0;
    const tick = () => {
      if (audio.current) setT(audio.current.currentTime * 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on]);
  function stop() {
    audio.current?.pause();
    audio.current = null;
    if (playing?.id === s.id) playing = null;
    setOn(false);
  }
  const toggle = () => {
    if (on) return stop();
    playing?.stop();
    stopPreview();
    const from = Math.max(0, ((s.review?.firstBadMs ?? 0) - 2000) / 1000);
    const a = new Audio(`/api/songs/${encodeURIComponent(s.id)}/audio#t=${from}`);
    audio.current = a;
    playing = { id: s.id, stop };
    setOn(true);
    setT(from * 1000);
    a.onloadedmetadata = () => Number.isFinite(a.duration) && setDur(a.duration * 1000);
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
  const seek = (ms: number) => {
    if (!audio.current) return;
    audio.current.currentTime = Math.max(0, ms / 1000);
    setT(ms);
  };
  return { on, t, dur, lines, toggle, seek };
}

/** El reproductor chiquito que se abre debajo de la fila: la barra de la canción y la letra al ritmo. */
export function ListenPanel({ s, p }: { s: AdminSong; p: Listen }) {
  const bar = useRef<HTMLDivElement>(null);
  const lines = p.lines ?? [];
  let i = -1;
  for (const [k, l] of lines.entries()) if (l.tMs <= p.t) i = k;
  const pct = (ms: number) => `${Math.min(100, Math.max(0, (ms / Math.max(1, p.dur)) * 100))}%`;
  const seekAt = (e: React.PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    p.seek(((e.clientX - r.left) / r.width) * p.dur);
  };
  const bad = s.review?.firstBadMs;
  return (
    <div className="listen-panel">
      <div className="listen-bar-row">
        <span className="clock">{fmtClock(p.t)}</span>
        <div
          ref={bar}
          className="listen-bar"
          role="slider"
          aria-label="Ir a otra parte de la canción"
          aria-valuemin={0}
          aria-valuemax={Math.round(p.dur / 1000)}
          aria-valuenow={Math.round(p.t / 1000)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekAt(e);
          }}
          onPointerMove={(e) => e.buttons === 1 && seekAt(e)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              p.seek(p.t + (e.key === "ArrowLeft" ? -5000 : 5000));
            }
          }}
        >
          <span className="fill" style={{ width: pct(p.t) }} />
          {lines.map((l, k) => (
            <span key={k} className="tick" style={{ left: pct(l.tMs) }} />
          ))}
          {bad != null && <span className="tick bad" style={{ left: pct(bad) }} data-tip="Desde aquí falla" />}
          <span className="knob" style={{ left: pct(p.t) }} />
        </div>
        <span className="clock">{fmtClock(p.dur)}</span>
      </div>
      <div className="listen-lyric" aria-live="polite" data-testid="listen-lyric">
        <span className="prev">{lines[i - 1]?.text ?? ""}</span>
        <b key={i}>{i >= 0 ? lines[i]?.text || "♪" : p.lines ? "…" : "Cargando la letra…"}</b>
        <span className="next">{lines[i + 1]?.text ?? ""}</span>
      </div>
    </div>
  );
}

function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
