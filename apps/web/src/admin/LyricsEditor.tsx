// Editor de la letra en la Biblioteca, a pantalla completa. Arriba la onda de
// la canción (horizontal); abajo la letra sobre una línea de tiempo vertical:
// cada línea va a la altura de su tiempo, unida a la regla con una guía, y se
// arrastra para moverla (la onda va a ese instante mientras se arrastra). Se
// pueden elegir varias (Ctrl/⌘ o Shift), mover también las siguientes,
// duplicar, deshacer y rehacer, sincronizar con el audio o elegir otra letra.
// Al guardar queda como «hecha a mano» y Taki ya no la toca sola.
import type { LyricLine } from "@taki/protocol";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { useModalOpen } from "../ui/modalOpen";
import { layoutRows, movingKeys, moveRows, pickRows, ROW_H, type Row } from "./editorModel";
import { useHistory } from "./history";
import { VerticalWave } from "./VerticalWave";
import { PickLyricsDialog } from "./LyricsTools";
import { Waveform } from "./Waveform";
import { nextStep } from "./wavePeaks";
import { Icon } from "../ui/bits";
import {
  FOLLOW,
  KEYBOARD,
  LIST,
  MIC,
  NOTE,
  PAUSE,
  PLAY,
  REDO,
  SAVE,
  SEARCH,
  SHIFT,
  UNDO,
  VOICES,
  WAVE,
  TUNE_ICON,
  WAVE_H_ICON,
  WAVE_V_ICON,
} from "./icons";
import { usePhone } from "./usePhone";
import { SpeedSlider } from "./SpeedSlider";
import { HelpTip } from "./HelpTip";

/** 83400 → «1:23.4» */
export function fmtLineTime(ms: number): string {
  const t = Math.max(0, Math.round(ms / 100));
  const m = Math.floor(t / 600);
  const s = Math.floor((t % 600) / 10);
  return `${m}:${String(s).padStart(2, "0")}.${t % 10}`;
}

/** «1:23.4», «83.4» o «83,4» → 83400. `null` si no se entiende. */
export function parseLineTime(v: string): number | null {
  const s = v.trim().replace(",", ".");
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(s);
  if (!m) return null;
  return Math.round(((m[1] ? Number(m[1]) * 60 : 0) + Number(m[2])) * 1000);
}

let nextKey = 1;
/** `parts`: quién canta cada línea (si no calza con la letra, se ignora). */
const toRows = (lines: LyricLine[], parts: number[] = []): Row[] =>
  lines.map((l, i) => ({ key: nextKey++, tMs: l.tMs, text: l.text, part: parts.length === lines.length ? parts[i] : -1 }));
const snapshot = (rows: Row[]) => JSON.stringify([...rows].sort((a, b) => a.tMs - b.tMs).map((r) => [r.tMs, r.text, r.part ?? -1]));
type VoicesData = { voices: string[]; parts: number[] };
const MAX_VOICES = 4;

/** Píxeles por segundo de la línea de tiempo vertical. */
const SCALES = [12, 24, 40, 64, 100];
/** Hasta dónde llega el gesto de zoom (los botones van por SCALES). */
const MIN_PX_S = 6;
const MAX_PX_S = 240;
/** La columna de la izquierda: los minutos, la onda vertical y las guías hasta cada línea. */
type Geo = { LABEL_W: number; WAVE_W: number; RULER_W: number; LINK_W: number; LINES_LEFT: number };
/** En el celular la columna es más angosta: la letra necesita el ancho. */
function geoOf(phone: boolean): Geo {
  const LABEL_W = phone ? 34 : 44;
  const WAVE_W = phone ? 48 : 120;
  const LINK_W = phone ? 12 : 36;
  const RULER_W = LABEL_W + WAVE_W;
  return { LABEL_W, WAVE_W, RULER_W, LINK_W, LINES_LEFT: RULER_W + LINK_W + 4 };
}
const PAD = 24;
/** En el celular se ve una sola onda: la horizontal o la vertical (se recuerda). */
const VIEW_KEY = "taki.editor.view";

type SongData = { lyrics: LyricLine[]; audioUrl: string; vocalsUrl: string | null };

export function LyricsEditor({ songId, title, onClose }: { songId: string; title: string; onClose: (saved: boolean) => void }) {
  const hist = useHistory<Row[] | null>(null);
  const rows = hist.value;
  const [original, setOriginal] = useState("");
  /** Las voces de la canción (dúo, grupo): el nombre de cada una. */
  const [voices, setVoices] = useState<string[]>([]);
  /** El panel de atajos de teclado y la búsqueda en la letra (⌘K). */
  const [keys, setKeys] = useState(false);
  const [finding, setFinding] = useState(false);
  const [origVoices, setOrigVoices] = useState<string[]>([]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [vocalsUrl, setVocalsUrl] = useState<string | null>(null);
  const [waveOf, setWaveOf] = useState<"vocals" | "mix">("vocals");
  const [durationMs, setDurationMs] = useState(0);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [follow, setFollow] = useState(true);
  const [rate, setRate] = useState(1);
  const [sel, setSel] = useState<Set<number>>(new Set());
  /** La última línea tocada: «Aquí», ⌘D y el ancla para elegir con Shift. */
  const [focus, setFocus] = useState<number | null>(null);
  /** Mover también las siguientes (además de las elegidas). */
  const [following, setFollowing] = useState(false);
  const [pxPerS, setPxPerS] = useState(SCALES[2]);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [askClose, setAskClose] = useState(false);
  const [picking, setPicking] = useState(false);
  const phone = usePhone();
  const geo = geoOf(phone);
  const [view, setViewState] = useState<"h" | "v">(() => (localStorage.getItem(VIEW_KEY) === "h" ? "h" : "v"));
  const [more, setMore] = useState(false);
  const setView = (v: "h" | "v") => {
    localStorage.setItem(VIEW_KEY, v);
    setViewState(v);
  };
  /** La letra cambió en el servidor (sincronizar, elegir otra): al cerrar, que se vea. */
  const serverChanged = useRef(false);
  const audio = useRef<HTMLAudioElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const pxPerMs = pxPerS / 1000;

  // Pellizcar (o Ctrl/⌘ + rueda) sobre la línea de tiempo: acerca o aleja y el
  // instante bajo el mouse se queda en su lugar.
  const anchor = useRef<{ ms: number; y: number } | null>(null);
  const pxRef2 = useRef(pxPerS);
  pxRef2.current = pxPerS;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const y = e.clientY - el.getBoundingClientRect().top;
      const px = pxRef2.current;
      anchor.current = { ms: ((el.scrollTop + y - PAD) / px) * 1000, y };
      setPxPerS(Math.max(MIN_PX_S, Math.min(MAX_PX_S, px * Math.exp(-e.deltaY * 0.01))));
    };
    // En el celular: pellizcar con dos dedos. El instante entre los dedos se queda ahí.
    let pinch: { d: number; px: number } | null = null;
    const dist = (t: TouchList) => Math.max(20, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY));
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: dist(e.touches), px: pxRef2.current };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const y = (e.touches[0].clientY + e.touches[1].clientY) / 2 - el.getBoundingClientRect().top;
      const px = pxRef2.current;
      anchor.current = { ms: ((el.scrollTop + y - PAD) / px) * 1000, y };
      setPxPerS(Math.max(MIN_PX_S, Math.min(MAX_PX_S, (pinch.px * dist(e.touches)) / pinch.d)));
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
    // El scroll aparece cuando ya hay letra.
  }, [rows != null]);
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = scroller.current;
    if (!a || !el) return;
    anchor.current = null;
    el.scrollTop = PAD + a.ms * pxPerMs - a.y;
  }, [pxPerMs]);

  const load = useCallback(
    (asStep: boolean) =>
      Promise.all([
        getJson<SongData>(`/api/songs/${songId}`),
        getJson<VoicesData>(`/api/admin/songs/${songId}/voices`).catch(() => ({ voices: [], parts: [] }) as VoicesData),
      ]).then(([d, v]) => {
        const r = toRows(d.lyrics, v.voices.length >= 2 ? v.parts : []);
        setVoices(v.voices);
        setOrigVoices(v.voices);
        if (asStep) hist.commit(r);
        else hist.reset(r);
        setOriginal(snapshot(r));
        setAudioUrl(d.audioUrl);
        setVocalsUrl(d.vocalsUrl);
        return r;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [songId],
  );
  useEffect(() => {
    load(false).catch(() => setMsg({ text: "No se pudo cargar la canción", err: true }));
  }, [load]);

  // El tiempo de la canción, fino (timeupdate llega solo ~4 veces por segundo).
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (audio.current) setNow(audio.current.currentTime * 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
  }, [rate, audioUrl]);

  const list = useMemo(() => rows ?? [], [rows]);
  const ys = useMemo(() => layoutRows(list, pxPerMs, PAD), [list, pxPerMs]);
  const height = Math.max(durationMs * pxPerMs + PAD * 2, (ys[ys.length - 1] ?? 0) + ROW_H + PAD * 4);
  const current = useMemo(() => {
    let k: number | null = null;
    let best = -1;
    for (const r of list) if (r.tMs <= now && r.tMs >= best) [k, best] = [r.key, r.tMs];
    return k;
  }, [list, now]);
  const dirty = rows != null && (snapshot(rows) !== original || JSON.stringify(voices) !== JSON.stringify(origVoices));
  const voiceNames = useMemo(() => (voices.length >= 2 ? voices.map((v, i) => v.trim() || `Voz ${i + 1}`) : []), [voices]);
  const outOfOrder = list.some((r, i) => i > 0 && r.tMs < list[i - 1].tMs);

  /** Que se vea el instante `ms` en la línea de tiempo vertical. */
  const reveal = (ms: number, at = 0.3) => {
    const s = scroller.current;
    if (!s) return;
    const y = PAD + ms * pxPerMs;
    if (y < s.scrollTop + s.clientHeight * 0.12 || y > s.scrollTop + s.clientHeight * 0.85) s.scrollTop = y - s.clientHeight * at;
  };
  // La vertical va adonde va la canción: mientras suena (si «Seguir» está
  // activado) y al saltar desde la onda de arriba, las flechas o «▶». Mientras se
  // arrastra una línea en la vertical no: se movería debajo del mouse.
  useEffect(() => {
    if (drag.current?.moved) return;
    if (playing && !follow) return;
    reveal(now, playing ? 0.3 : 0.45);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, follow, playing, pxPerMs]);

  // ---- acciones (siempre con lo último: las usan las líneas, el teclado y la onda) ----
  const seekTo = (ms: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, ms / 1000);
    setNow(a.currentTime * 1000);
  };
  const playFrom = (ms: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, ms / 1000 - 0.3);
    setNow(a.currentTime * 1000);
    void a.play();
  };
  const toggle = () => {
    const a = audio.current;
    if (a) void (a.paused ? a.play() : a.pause());
  };
  const nowMs = () => Math.round((audio.current?.currentTime ?? 0) * 1000);
  const show = (key: number) =>
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-key="${key}"]`)?.scrollIntoView({ block: "nearest" }));

  const act = {
    setText: (key: number, text: string) =>
      rows &&
      hist.commit(
        rows.map((r) => (r.key === key ? { ...r, text } : r)),
        `text:${key}`,
      ),
    setTime: (key: number, tMs: number) => rows && hist.commit(rows.map((r) => (r.key === key ? { ...r, tMs } : r))),
    /** Quién canta la línea; si es una de las elegidas, cambian todas las elegidas. */
    setPart: (key: number, part: number) => {
      if (!rows) return;
      const keys = sel.has(key) ? sel : new Set([key]);
      hist.commit(rows.map((r) => (keys.has(r.key) ? { ...r, part } : r)));
    },
    /** Corre las elegidas (y las siguientes si está activado). */
    nudge: (d: number) => {
      if (!rows || !sel.size) return;
      hist.commit(moveRows(rows, movingKeys(rows, sel, following), d), "nudge");
    },
    shiftAll: (d: number) => rows && hist.commit(moveRows(rows, new Set(rows.map((r) => r.key)), d), "all"),
    select: (key: number, mod: { toggle?: boolean; range?: boolean } = {}) => {
      if (!rows) return;
      setSel(pickRows(rows, sel, focus, key, mod));
      if (!mod.range) setFocus(key);
    },
    selectAll: () => rows && setSel(new Set(rows.map((r) => r.key))),
    play: playFrom,
    /** Una línea nueva, vacía, justo en `tMs` (el «+» de la onda vertical). */
    addAt: (tMs: number) => {
      if (!rows) return;
      const t = Math.max(0, Math.round(tMs / 10) * 10);
      const i = rows.findIndex((r) => r.tMs > t);
      const at = i < 0 ? rows.length : i;
      const row = { key: nextKey++, tMs: t, text: "" };
      hist.commit([...rows.slice(0, at), row, ...rows.slice(at)]);
      setSel(new Set([row.key]));
      setFocus(row.key);
      requestAnimationFrame(() => scroller.current?.querySelector<HTMLInputElement>(`[data-key="${row.key}"] .line-text`)?.focus());
    },
    addAfter: (key: number | null) => {
      if (!rows) return;
      const i = key == null ? -1 : rows.findIndex((r) => r.key === key);
      const prev = rows[i];
      const next = rows[i + 1];
      const t = prev ? (next ? Math.round((prev.tMs + next.tMs) / 2) : prev.tMs + 2000) : nowMs();
      const row = { key: nextKey++, tMs: t, text: "" };
      hist.commit([...rows.slice(0, i + 1), row, ...rows.slice(i + 1)]);
      setSel(new Set([row.key]));
      setFocus(row.key);
      requestAnimationFrame(() => scroller.current?.querySelector<HTMLInputElement>(`[data-key="${row.key}"] .line-text`)?.focus());
    },
    duplicate: (key: number, where: "above" | "below") => {
      if (!rows) return;
      const i = rows.findIndex((r) => r.key === key);
      if (i < 0) return;
      const r = rows[i];
      // Entre la línea y su vecina: después se ajusta con «Aquí», arrastrando o en la onda.
      const t =
        where === "above"
          ? rows[i - 1]
            ? Math.round((rows[i - 1].tMs + r.tMs) / 2)
            : Math.max(0, r.tMs - 2000)
          : rows[i + 1]
            ? Math.round((r.tMs + rows[i + 1].tMs) / 2)
            : r.tMs + 2000;
      const row = { key: nextKey++, tMs: t, text: r.text };
      const at = where === "above" ? i : i + 1;
      hist.commit([...rows.slice(0, at), row, ...rows.slice(at)]);
      setSel(new Set([row.key]));
      setFocus(row.key);
      show(row.key);
    },
    remove: (key: number) => {
      if (!rows) return;
      // Si es una de las elegidas, se borran todas las elegidas.
      const gone = sel.has(key) ? sel : new Set([key]);
      hist.commit(rows.filter((r) => !gone.has(r.key)));
      setSel(new Set());
    },
    /** «Aquí»: la línea tocada empieza ahora y se pasa a la siguiente. */
    mark: () => {
      if (!rows || focus == null) return;
      const i = rows.findIndex((r) => r.key === focus);
      if (i < 0) return;
      hist.commit(rows.map((r) => (r.key === focus ? { ...r, tMs: nowMs() } : r)));
      const next = rows[i + 1];
      if (next) {
        setFocus(next.key);
        setSel(new Set([next.key]));
        show(next.key);
      }
    },
    /** Empieza a arrastrar una línea (y las que se mueven con ella). */
    dragStart: (key: number, e: React.PointerEvent) => {
      if (!rows) return;
      const mod = { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey };
      // Ctrl/⌘ + arrastrar: se mueve con todas las de abajo (como «Mover también las
      // siguientes»). Ctrl/⌘ + clic sin mover sigue eligiendo varias.
      if (mod.toggle && !mod.range) {
        drag.current = {
          key,
          y0: e.clientY,
          base: rows,
          keys: movingKeys(rows, sel.has(key) ? sel : new Set([key]), true),
          moved: false,
          single: null,
          toggle: pickRows(rows, sel, focus, key, mod),
        };
        return;
      }
      // Tocar una de varias elegidas sin teclas: se arrastran todas.
      const keep = !mod.toggle && !mod.range && sel.has(key) && sel.size > 1;
      const picked = keep ? sel : pickRows(rows, sel, focus, key, mod);
      setSel(picked);
      if (!mod.range) setFocus(key);
      if (mod.toggle && !picked.has(key)) return;
      drag.current = {
        key,
        y0: e.clientY,
        base: rows,
        keys: movingKeys(rows, picked, following || e.altKey),
        moved: false,
        single: keep ? key : null,
      };
    },
  };
  const actRef = useRef(act);
  actRef.current = act;
  /** Para las líneas: estable (no se vuelven a dibujar por esto) y con lo último. */
  const stable = useMemo<RowActions>(
    () => ({
      setText: (k, t) => actRef.current.setText(k, t),
      setTime: (k, t) => actRef.current.setTime(k, t),
      setPart: (k, p) => actRef.current.setPart(k, p),
      select: (k, m) => actRef.current.select(k, m),
      play: (ms) => actRef.current.play(ms),
      addAfter: (k) => actRef.current.addAfter(k),
      duplicate: (k, w) => actRef.current.duplicate(k, w),
      remove: (k) => actRef.current.remove(k),
      dragStart: (k, e) => actRef.current.dragStart(k, e),
    }),
    [],
  );

  // ---- arrastrar (en toda la ventana, para no perderlo si el mouse sale de la línea) ----
  const drag = useRef<{
    key: number;
    y0: number;
    base: Row[];
    keys: Set<number>;
    moved: boolean;
    single: number | null;
    /** Ctrl/⌘: si no se mueve, es un clic que elige varias (esta selección). */
    toggle?: Set<number>;
  } | null>(null);
  const pxRef = useRef(pxPerMs);
  pxRef.current = pxPerMs;
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dy = e.clientY - d.y0;
      if (!d.moved && Math.abs(dy) < 4) return;
      // Con Ctrl/⌘ se ven elegidas todas las que se van a mover.
      if (!d.moved && d.toggle) {
        setSel(new Set(d.keys));
        setFocus(d.key);
      }
      d.moved = true;
      document.body.classList.add("dragging-line");
      const dMs = Math.round(dy / pxRef.current / 10) * 10;
      const next = moveRows(d.base, d.keys, dMs);
      hist.live(next);
      // La onda va al instante donde quedaría la línea.
      const r = next.find((x) => x.key === d.key);
      if (r && audio.current?.paused) {
        audio.current.currentTime = r.tMs / 1000;
        setNow(r.tMs);
      }
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      document.body.classList.remove("dragging-line");
      if (!d) return;
      if (d.moved) hist.endLive();
      else if (d.toggle) {
        setSel(d.toggle);
        setFocus(d.key);
      }
      // Un toque (sin mover) sobre una de varias elegidas: queda solo esa.
      else if (d.single != null) setSel(new Set([d.single]));
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- teclado ----
  const live = useRef({ rows, sel, focus, durationMs, act });
  live.current = { rows, sel, focus, durationMs, act };
  const hold = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") &&
        (el as HTMLInputElement).type !== "checkbox";
      const a = audio.current;
      const { rows: r, sel: s, focus: f, act: x } = live.current;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (document.querySelector("[data-testid='pick-lyrics']")) return; // otro modal encima
      if (document.querySelector("[data-testid='lyrics-find']")) return; // el buscador maneja sus teclas
      if (e.key === "Escape" && typing) {
        e.preventDefault();
        el!.blur();
        return;
      }
      // Buscar en la letra (también escribiendo).
      if (mod && k === "k") {
        e.preventDefault();
        e.stopPropagation();
        setFinding(true);
        return;
      }
      // Deshacer / rehacer (también escribiendo: el historial es el del editor).
      if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) hist.redo();
        else hist.undo();
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        hist.redo();
        return;
      }
      if (mod && k === "d") {
        if (f == null) return;
        e.preventDefault();
        x.duplicate(f, e.shiftKey ? "above" : "below");
        return;
      }
      if (mod && k === "s") {
        e.preventDefault();
        void saveRef.current();
        return;
      }
      if (typing) return;
      if (mod && k === "a") {
        e.preventDefault();
        x.selectAll();
        return;
      }
      if (mod) return;
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        // Mover las elegidas: ⌥↑ antes, ⌥↓ después (con Shift, medio segundo).
        e.preventDefault();
        x.nudge((e.key === "ArrowUp" ? -1 : 1) * (e.shiftKey ? 500 : 100));
        return;
      }
      if (e.altKey) return;
      if (e.key === " ") {
        e.preventDefault();
        if (a) void (a.paused ? a.play() : a.pause());
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (!a) return;
        e.preventDefault();
        hold.current = e.repeat ? hold.current + 1 : 0;
        const step = (e.shiftKey ? 5 : 1) * Math.min(1 + hold.current / 4, 5);
        const max = live.current.durationMs / 1000 || a.duration || 0;
        a.currentTime = Math.max(0, Math.min(max, a.currentTime + (e.key === "ArrowLeft" ? -1 : 1) * step));
        setNow(a.currentTime * 1000);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        if (!r?.length) return;
        e.preventDefault();
        const i = r.findIndex((y) => y.key === f);
        const j = i < 0 ? 0 : Math.max(0, Math.min(r.length - 1, i + (e.key === "ArrowUp" ? -1 : 1)));
        x.select(r[j].key, { range: e.shiftKey });
        if (e.shiftKey) setFocus(r[j].key);
        show(r[j].key);
      } else if (e.key === "Enter" && !(el && el.tagName === "BUTTON")) {
        e.preventDefault();
        x.mark();
      } else if ((e.key === "Delete" || e.key === "Backspace") && s.size) {
        e.preventDefault();
        x.remove([...s][0]);
      }
    };
    // En captura: antes que el Esc que cierra el editor.
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- servidor ----
  const save = async () => {
    if (!rows || !dirty || saving) return;
    setSaving(true);
    setMsg(null);
    try {
      const sorted = [...rows].sort((a, b) => a.tMs - b.tMs);
      const lines = sorted.map((r) => ({ tMs: r.tMs, text: r.text.trim() }));
      const names = voices.map((v, i) => v.trim() || `Voz ${i + 1}`);
      const parts = names.length >= 2 ? sorted.map((r) => (r.part != null && r.part < names.length ? r.part : -1)) : [];
      const r = await fetch(`/api/admin/songs/${songId}/lyrics`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines, voices: names.length >= 2 ? names : [], parts }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      log("info", "Biblioteca: letra editada a mano", { id: songId, lines: lines.length });
      // Se queda abierto: se sigue afinando. Al cerrar, la biblioteca se entera.
      serverChanged.current = true;
      setOriginal(snapshot(rows));
      setOrigVoices(voices);
      setMsg({ text: "Letra guardada ✓" });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setSaving(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  /** «Sincronizar con el audio»: el servidor la ubica y la guarda; aquí entra como un paso (se puede deshacer). */
  const resync = async () => {
    setBusy("resync");
    setMsg({ text: "Escuchando la canción… (puede tardar medio minuto)" });
    try {
      const r = await fetch(`/api/admin/songs/${songId}/lyrics/resync`, { method: "POST" });
      const d = (await r.json().catch(() => ({}))) as { saved?: boolean; message?: string; error?: string };
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      if (d.saved) {
        serverChanged.current = true;
        await load(true);
      }
      setMsg({ text: `${d.message ?? "Listo"}${d.saved ? " · ⌘Z vuelve a la de antes" : ""}`, err: !d.saved });
      log("info", "Editor de letra: sincronizada con el audio", { id: songId, saved: d.saved });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };

  /** «Sacar la letra del audio»: la IA escucha la voz y escribe la letra con tiempos.
   *  Igual que sincronizar: el servidor la guarda y aquí entra como un paso (⌘Z vuelve). */
  const fromAudio = async () => {
    setBusy("audio");
    setMsg({ text: "Escuchando lo que se canta… (unos 40 segundos)" });
    try {
      const r = await fetch(`/api/admin/songs/${songId}/lyrics/from-audio`, { method: "POST" });
      const d = (await r.json().catch(() => ({}))) as { saved?: boolean; message?: string; error?: string };
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      if (d.saved) {
        serverChanged.current = true;
        await load(true);
      }
      setMsg({ text: `${d.message ?? "Listo"}${d.saved ? " · ⌘Z vuelve a la de antes" : ""}`, err: !d.saved });
      log("info", "Editor de letra: letra sacada del audio", { id: songId, saved: d.saved });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };

  const close = () => (dirty ? setAskClose(true) : onClose(serverChanged.current));

  if (!rows)
    return (
      <Shell onClose={() => onClose(false)} title={title}>
        {msg ? <span className="err-text">{msg.text}</span> : <span className="muted">Cargando la letra…</span>}
      </Shell>
    );

  const many = sel.size > 1;
  return (
    <Shell
      onClose={close}
      title={title}
      className={phone ? `on-phone view-${view}${sel.size ? " has-sel" : ""}` : ""}
      tools={
        <>
          <span className="head-break" aria-hidden="true" />
          <button
            type="button"
            className="tool-btn tip-below"
            onClick={() => setFinding(true)}
            data-tip="Buscar en la letra (⌘K)"
            aria-label="Buscar en la letra (⌘K)"
            data-testid="editor-find"
          >
            <Icon d={SEARCH} size={18} />
          </button>
          <button
            type="button"
            className="tool-btn tip-below kb-btn"
            onClick={() => setKeys((v) => !v)}
            aria-pressed={keys}
            data-tip="Teclado"
            aria-label="Teclado"
          >
            <Icon d={KEYBOARD} size={18} />
          </button>
          <span className="tool-sep" />
          <button
            type="button"
            className="tool-btn tip-below"
            onClick={hist.undo}
            disabled={!hist.canUndo}
            data-tip="Deshacer (⌘Z)"
            aria-label="Deshacer (⌘Z)"
          >
            <Icon d={UNDO} size={18} />
          </button>
          <button
            type="button"
            className="tool-btn tip-below"
            onClick={hist.redo}
            disabled={!hist.canRedo}
            data-tip="Rehacer (⇧⌘Z)"
            aria-label="Rehacer (⇧⌘Z)"
          >
            <Icon d={REDO} size={18} />
          </button>
          <span className="tool-sep" />
          <button
            type="button"
            className="tool-btn tip-below"
            onClick={resync}
            disabled={busy != null}
            data-tip="Sincronizar con el audio"
            aria-label="Sincronizar con el audio"
            data-testid="editor-resync"
          >
            {busy === "resync" ? <span className="spin" /> : <Icon d={WAVE} size={18} />}
          </button>
          <button
            type="button"
            className="tool-btn tip-below"
            onClick={fromAudio}
            disabled={busy != null}
            data-tip="Sacar la letra del audio"
            aria-label="Sacar la letra del audio"
            data-testid="editor-from-audio"
          >
            {busy === "audio" ? <span className="spin" /> : <Icon d={MIC} size={18} />}
          </button>
          <button
            type="button"
            className="tool-btn tip-below"
            onClick={() => setPicking(true)}
            disabled={busy != null}
            aria-haspopup="dialog"
            data-tip="Elegir otra letra"
            aria-label="Elegir otra letra"
          >
            <Icon d={LIST} size={18} />
          </button>
          <span className="tool-sep" />
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={save}
            disabled={!dirty || saving || rows.length === 0}
            data-testid="save-lyrics"
          >
            <Icon d={SAVE} size={16} />
            {saving ? "Guardando…" : "Guardar letra"}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={close}>
            Cerrar
          </button>
        </>
      }
    >
      <div className="editor-player">
        {audioUrl && (
          <audio
            ref={audio}
            src={audioUrl}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onSeeked={(e) => setNow(e.currentTarget.currentTime * 1000)}
            onLoadedMetadata={(e) => setDurationMs(e.currentTarget.duration * 1000)}
            onTimeUpdate={(e) => !playing && setNow(e.currentTarget.currentTime * 1000)}
          />
        )}
        <div className={`row editor-bar${more ? " more-open" : ""}`}>
          <button
            type="button"
            className="tool-btn primary play-btn"
            onClick={toggle}
            aria-label={playing ? "Pausa" : "Escuchar"}
            data-tip={playing ? "Pausa (Espacio)" : "Escuchar (Espacio)"}
          >
            <Icon d={playing ? PAUSE : PLAY} size={18} width={2.2} />
          </button>
          <span className="editor-clock">
            {fmtLineTime(now)} / {fmtLineTime(durationMs)}
          </span>
          {phone && (
            <button
              type="button"
              className="tool-btn more-btn"
              aria-expanded={more}
              aria-pressed={more}
              onClick={() => setMore(!more)}
              aria-label="Más controles: velocidad, seguir la canción y correr toda la letra"
            >
              <Icon d={TUNE_ICON} size={18} />
            </button>
          )}
          {phone && (
            <div className="view-switch" role="radiogroup" aria-label="Cómo se ve la onda" data-testid="editor-view">
              {(["h", "v"] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}>
                  <Icon d={v === "h" ? WAVE_H_ICON : WAVE_V_ICON} size={16} />
                  {v === "h" ? "Horizontal" : "Vertical"}
                </button>
              ))}
            </div>
          )}
          <SpeedSlider value={rate} onChange={setRate} />
          <span className="tool-sep" />
          <button
            type="button"
            className="tool-btn"
            aria-pressed={follow}
            onClick={() => setFollow(!follow)}
            aria-label="Seguir la canción"
            data-tip={follow ? "Sigue la canción: toca para dejarla quieta" : "Seguir la canción"}
          >
            <Icon d={FOLLOW} size={18} />
          </button>
          {vocalsUrl && (
            <div className="tool-group" role="radiogroup" aria-label="Qué sonido se dibuja">
              {(["vocals", "mix"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  role="radio"
                  aria-checked={waveOf === w}
                  aria-pressed={waveOf === w}
                  className="tool-btn"
                  onClick={() => setWaveOf(w)}
                  aria-label={w === "vocals" ? "Solo la voz" : "Canción completa"}
                  data-tip={w === "vocals" ? "Dibujar solo la voz" : "Dibujar la canción completa"}
                >
                  <Icon d={w === "vocals" ? MIC : NOTE} size={18} />
                </button>
              ))}
            </div>
          )}
          <span className="grow" />
          <div className="nudge-all" role="group" aria-label="Correr toda la letra">
            <span className="nudge-ic" data-tip="Correr toda la letra" aria-hidden="true">
              <Icon d={SHIFT} size={16} />
            </span>
            {[-500, -100, 100, 500].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => act.shiftAll(d)}
                aria-label={`Correr toda la letra ${d / 1000} s`}
                data-tip={`Toda la letra ${d > 0 ? "después" : "antes"}`}
              >
                {d > 0 ? "+" : "−"}
                {Math.abs(d / 1000).toLocaleString("es")}
              </button>
            ))}
          </div>
        </div>
        {audioUrl && durationMs > 0 && (
          <Waveform
            url={waveOf === "vocals" && vocalsUrl ? vocalsUrl : audioUrl}
            nowMs={now}
            durationMs={durationMs}
            marks={rows}
            selected={focus}
            current={current}
            follow={follow}
            height={phone && view === "h" ? 240 : undefined}
            onSeek={seekTo}
            onSelect={(k) => act.select(k)}
            onMove={(key, tMs) => {
              const r = rows.find((x) => x.key === key);
              if (!r) return;
              const keys = movingKeys(rows, sel.has(key) ? sel : new Set([key]), following);
              hist.commit(moveRows(rows, keys, tMs - r.tMs), `wave:${key}`);
              // La línea se ve moverse también en la vertical, justo en ese instante.
              if (!sel.has(key)) setSel(new Set([key]));
              setFocus(key);
              reveal(tMs, 0.45);
            }}
          />
        )}
      </div>

      {finding && rows && (
        <LyricsFind
          rows={rows}
          onClose={() => setFinding(false)}
          onPick={(r) => {
            setFinding(false);
            act.select(r.key);
            setFocus(r.key);
            show(r.key);
            if (audio.current) audio.current.currentTime = r.tMs / 1000;
            setNow(r.tMs);
          }}
        />
      )}
      {keys && (
        <>
          <section className="col shortcuts keys-pop" style={{ gap: 4 }} aria-label="Atajos de teclado">
            <b>Teclado</b>
            <span>
              <kbd>⌘K</kbd> buscar en la letra
            </span>
            <span>
              <kbd>Espacio</kbd> escuchar o pausa
            </span>
            <span>
              <kbd>←</kbd> <kbd>→</kbd> 1 s · con <kbd>Shift</kbd> 5 s · apretada, más rápido
            </span>
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> otra línea · <kbd>Shift</kbd> varias
            </span>
            <span>
              <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + clic: elegir varias
            </span>
            <span>
              <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + arrastrar: mover con todas las de abajo
            </span>
            <span>
              <kbd>⌥↑</kbd> <kbd>⌥↓</kbd> mover las elegidas 0,1 s
            </span>
            <span>
              <kbd>Enter</kbd> «Aquí» · <kbd>⌘D</kbd> duplicar (<kbd>⇧</kbd> arriba)
            </span>
            <span>
              <kbd>⌘Z</kbd> deshacer · <kbd>⇧⌘Z</kbd> rehacer · <kbd>⌘S</kbd> guardar
            </span>
            <span>
              <kbd>Supr</kbd> borrar · <kbd>Esc</kbd> salir del texto
            </span>
            <span>
              Pellizca o <kbd>Ctrl</kbd> + rueda sobre una onda para acercar
            </span>
            <span>
              Pasa el mouse por la onda vertical y toca <b>+</b> para una línea nueva ahí
            </span>
          </section>
        </>
      )}
      <div className="editor-body">
        <div className="tl-scroll" ref={scroller} aria-label="Líneas de la letra en el tiempo">
          <div className="tl" style={{ height }}>
            {audioUrl && (
              <VerticalWave
                url={waveOf === "vocals" && vocalsUrl ? vocalsUrl : audioUrl}
                scroller={scroller}
                pxPerMs={pxPerMs}
                pad={PAD}
                left={geo.LABEL_W}
                width={geo.WAVE_W}
                nowMs={now}
              />
            )}
            <AddHere geo={geo} pxPerMs={pxPerMs} onAdd={(ms) => act.addAt(ms)}>
              <Ruler
                geo={geo}
                height={height}
                pxPerMs={pxPerMs}
                rows={list}
                ys={ys}
                sel={sel}
                current={current}
                onSeek={(ms) => seekTo(ms)}
              />
            </AddHere>
            <ol className="editor-lines" style={{ left: geo.LINES_LEFT }} aria-label="Líneas de la letra">
              {list.map((r, i) => (
                <LineRow
                  key={r.key}
                  row={r}
                  n={i + 1}
                  y={ys[i]}
                  isNow={r.key === current}
                  isSel={sel.has(r.key)}
                  isFocus={r.key === focus}
                  bad={i > 0 && r.tMs < list[i - 1].tMs}
                  voices={voiceNames}
                  act={stable}
                />
              ))}
            </ol>
            <div className="tl-now" style={{ transform: `translateY(${PAD + now * pxPerMs}px)` }} aria-hidden="true" />
            {list.length === 0 && (
              <button type="button" className="btn btn-sm tl-empty" onClick={() => act.addAfter(null)}>
                Agregar la primera línea
              </button>
            )}
          </div>
        </div>

        <aside className="editor-side" aria-label="Mover líneas">
          <section className="col side-voices" style={{ gap: 8 }} data-testid="editor-voices">
            <b className="row" style={{ gap: 6 }}>
              <Icon d={VOICES} size={16} />
              <span className="grow">Voces</span>
              <HelpTip
                text={
                  voices.length >= 2
                    ? "Toca el color de una línea para cambiar quién la canta. Con varias elegidas, cambian todas."
                    : "Una sola voz. Si la cantan varios (un dúo, un «feat.»), agrega sus voces."
                }
              />
            </b>
            {voices.map((v, i) => (
              <div className="row" key={i} style={{ gap: 6 }}>
                <span className={`voice-dot v${i}`} aria-hidden="true" />
                <input
                  className="field"
                  value={v}
                  placeholder={`Voz ${i + 1}`}
                  onChange={(e) => setVoices(voices.map((x, k) => (k === i ? e.target.value : x)))}
                  aria-label={`Nombre de la voz ${i + 1}`}
                  style={{ minHeight: 0, height: 34, fontSize: 14, flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost voice-x"
                  data-tip="Quitar esta voz"
                  aria-label={`Quitar la voz ${v || i + 1}`}
                  onClick={() => {
                    setVoices(voices.filter((_, k) => k !== i));
                    // Sus líneas pasan a «Todos» y las de las voces siguientes corren un lugar.
                    if (rows)
                      hist.commit(
                        rows.map((r) => ({ ...r, part: r.part === i ? -1 : r.part != null && r.part > i ? r.part - 1 : r.part })),
                      );
                  }}
                >
                  <Icon d="M6 6l12 12M18 6L6 18" size={14} />
                </button>
              </div>
            ))}
            {voices.length < MAX_VOICES && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setVoices(voices.length === 0 ? ["", ""] : [...voices, ""])}
                data-testid="editor-add-voice"
              >
                + {voices.length === 0 ? "Es un dúo o grupo" : "Agregar voz"}
              </button>
            )}
          </section>
          <section className="col side-move" style={{ gap: 8 }}>
            <b className="row" style={{ gap: 6 }}>
              <span className="grow">{many ? `${sel.size} líneas elegidas` : sel.size ? "1 línea elegida" : "Ninguna línea elegida"}</span>
              <HelpTip text="Arrastra una línea hacia arriba o abajo para cambiar su tiempo. Con Ctrl (⌘ en la Mac) o ⌥ mientras arrastras, se mueven también todas las de abajo." />
            </b>
            <div className="nudge-all side" role="group" aria-label="Correr las elegidas">
              {[-500, -100, 100, 500].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => act.nudge(d)}
                  disabled={!sel.size}
                  aria-label={`Correr las elegidas ${d / 1000} s`}
                >
                  {d > 0 ? "+" : "−"}
                  {Math.abs(d / 1000).toLocaleString("es")} s
                </button>
              ))}
            </div>
            <label className="row side-switch">
              <span className="grow">Mover también las siguientes</span>
              <input
                type="checkbox"
                role="switch"
                className="mini-sw"
                checked={following}
                onChange={(e) => setFollowing(e.target.checked)}
                data-testid="move-following"
              />
            </label>
          </section>
          <section className="col side-scale" style={{ gap: 8 }}>
            <b>Escala</b>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setPxPerS((v) => nextStep(SCALES, v, -1))}
                disabled={pxPerS <= SCALES[0]}
                aria-label="Alejar la línea de tiempo"
              >
                −
              </button>
              <span className="muted" style={{ minWidth: 70, textAlign: "center" }}>
                {Math.round(pxPerS)} px/s
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setPxPerS((v) => nextStep(SCALES, v, 1))}
                disabled={pxPerS >= SCALES[SCALES.length - 1]}
                aria-label="Acercar la línea de tiempo"
              >
                +
              </button>
            </div>
          </section>
          {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}
          {outOfOrder && <span className="muted">Hay líneas fuera de orden (en rojo): al guardar se ordenan por tiempo.</span>}
        </aside>
      </div>

      {askClose ? (
        <div className="row editor-foot" style={{ gap: 10 }}>
          <span className="grow">¿Salir sin guardar los cambios?</span>
          <button type="button" className="btn btn-ghost danger" onClick={() => onClose(serverChanged.current)}>
            Salir sin guardar
          </button>
          <button type="button" className="btn" onClick={() => setAskClose(false)}>
            Seguir editando
          </button>
        </div>
      ) : (
        <div className="row editor-foot" style={{ gap: 10 }}>
          <button type="button" className="btn btn-primary grow" onClick={act.mark} disabled={focus == null}>
            Aquí
          </button>
          <HelpTip
            text="Toca una línea y luego «Aquí» (o Enter) justo cuando empieza a cantarse: toma el tiempo de la canción y pasa a la siguiente."
            up
          />
        </div>
      )}

      {picking && (
        <PickLyricsDialog
          songId={songId}
          title={title}
          durationS={Math.round(durationMs / 1000)}
          onClose={(text) => {
            setPicking(false);
            if (!text) return;
            serverChanged.current = true;
            void load(true).then(() => setMsg({ text: `${text} · ⌘Z vuelve a la de antes` }));
          }}
        />
      )}
    </Shell>
  );
}

type RowActions = {
  setText: (key: number, text: string) => void;
  setPart: (key: number, part: number) => void;
  setTime: (key: number, tMs: number) => void;
  select: (key: number, mod?: { toggle?: boolean; range?: boolean }) => void;
  play: (ms: number) => void;
  addAfter: (key: number | null) => void;
  duplicate: (key: number, where: "above" | "below") => void;
  remove: (key: number) => void;
  dragStart: (key: number, e: React.PointerEvent) => void;
};

/**
 * Al pasar el mouse por la onda vertical aparece una guía con su tiempo y un
 * «+» para crear una línea justo ahí. El estado vive aquí: moverse por la onda
 * no vuelve a dibujar el editor.
 */
function AddHere({ geo, pxPerMs, onAdd, children }: { geo: Geo; pxPerMs: number; onAdd: (ms: number) => void; children: React.ReactNode }) {
  const { RULER_W, LINK_W } = geo;
  const [y, setY] = useState<number | null>(null);
  const ms = y == null ? 0 : Math.max(0, (y - PAD) / pxPerMs);
  return (
    <div
      className="tl-gutter"
      style={{ width: RULER_W + LINK_W }}
      onPointerMove={(e) => {
        if (document.body.classList.contains("dragging-line")) return setY(null);
        const r = e.currentTarget.getBoundingClientRect();
        setY(e.clientX - r.left <= RULER_W + 14 ? e.clientY - r.top : null);
      }}
      onPointerLeave={() => setY(null)}
    >
      {children}
      {y != null && y >= PAD && (
        <>
          <div className="tl-hover" style={{ transform: `translateY(${y}px)`, width: RULER_W }} aria-hidden="true">
            <span>{fmtLineTime(ms)}</span>
          </div>
          <button
            type="button"
            className="tl-add"
            style={{ transform: `translate(${RULER_W - 12}px, ${y - 12}px)` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onAdd(ms)}
            aria-label={`Agregar una línea en ${fmtLineTime(ms)}`}
            data-tip={`Línea nueva en ${fmtLineTime(ms)}`}
          >
            +
          </button>
        </>
      )}
    </div>
  );
}

/** La regla de tiempo vertical y las guías que unen cada línea con su instante. */
const Ruler = memo(function Ruler({
  geo,
  height,
  pxPerMs,
  rows,
  ys,
  sel,
  current,
  onSeek,
}: {
  geo: Geo;
  height: number;
  pxPerMs: number;
  rows: Row[];
  ys: number[];
  sel: Set<number>;
  current: number | null;
  onSeek: (ms: number) => void;
}) {
  const { LABEL_W, RULER_W, LINK_W } = geo;
  const pxPerS = pxPerMs * 1000;
  const every = pxPerS >= 40 ? 5 : pxPerS >= 20 ? 10 : 30;
  const ticks: React.ReactNode[] = [];
  const total = Math.floor((height - PAD) / pxPerS);
  for (let s = 0; s <= total; s++) {
    const y = PAD + s * pxPerS;
    const big = s % every === 0;
    if (!big && pxPerS < 10) continue;
    ticks.push(
      <line
        key={`t${s}`}
        x1={big ? LABEL_W - 6 : LABEL_W - 3}
        x2={big ? RULER_W : LABEL_W + 3}
        y1={y}
        y2={y}
        className={big ? "big" : ""}
      />,
    );
    if (big)
      ticks.push(
        <text key={`l${s}`} x={LABEL_W - 8} y={y + 4}>
          {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
        </text>,
      );
  }
  return (
    <svg
      className="tl-ruler"
      width={RULER_W + LINK_W}
      height={height}
      onPointerDown={(e) => {
        if (e.nativeEvent.offsetX > RULER_W) return;
        onSeek(Math.max(0, (e.nativeEvent.offsetY - PAD) / pxPerMs));
      }}
      aria-label="Línea de tiempo: toca para ir a ese momento"
    >
      <line x1={RULER_W} x2={RULER_W} y1={0} y2={height} className="axis" />
      {ticks}
      {rows.map((r, i) => {
        const yt = PAD + r.tMs * pxPerMs;
        const yr = ys[i] + ROW_H / 2;
        const bad = i > 0 && r.tMs < rows[i - 1].tMs;
        const cls = bad ? "bad" : sel.has(r.key) ? "sel" : r.key === current ? "now" : "";
        return (
          <g key={r.key} className={`link ${cls}`}>
            <circle cx={RULER_W} cy={yt} r={3} />
            <path d={`M${RULER_W},${yt} C${RULER_W + LINK_W / 2},${yt} ${RULER_W + LINK_W / 2},${yr} ${RULER_W + LINK_W},${yr}`} />
          </g>
        );
      })}
    </svg>
  );
});

/** Una línea de la letra. `memo`: al escribir o mientras suena solo se vuelve a dibujar la que cambió. */
const LineRow = memo(function LineRow({
  row: r,
  n,
  y,
  isNow,
  isSel,
  isFocus,
  bad,
  voices,
  act,
}: {
  row: Row;
  n: number;
  y: number;
  isNow: boolean;
  isSel: boolean;
  isFocus: boolean;
  bad: boolean;
  /** Con dos o más voces, cada línea dice quién la canta (y se cambia tocándola). */
  voices: string[];
  act: RowActions;
}) {
  const part = r.part != null && r.part < voices.length ? r.part : -1;
  /** Dónde va el menú (fijo en la pantalla: dentro de la lista con scroll se cortaba). */
  const [menu, setMenu] = useState<false | { right: number; top?: number; bottom?: number }>(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) =>
      !menuRef.current?.contains(e.target as Node) && !popRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setMenu(false);
    };
    // Si la lista se desplaza, el menú sigue a su botón (cerrarlo al primer scroll lo hacía imposible de usar).
    const follow = () => btnRef.current && setMenu(place(btnRef.current));
    addEventListener("pointerdown", out, true);
    addEventListener("keydown", esc, true);
    addEventListener("scroll", follow, true);
    return () => {
      removeEventListener("pointerdown", out, true);
      removeEventListener("keydown", esc, true);
      removeEventListener("scroll", follow, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!menu]);
  const pick = (f: () => void) => () => {
    setMenu(false);
    f();
  };
  const copy = () => {
    void navigator.clipboard?.writeText(r.text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  };
  const interactive = (t: EventTarget) => (t as HTMLElement).closest("input, button, select, .line-menu-pop");
  return (
    <li
      data-key={r.key}
      className={[
        isNow ? "now" : "",
        isSel ? "sel" : "",
        isFocus ? "focus" : "",
        bad ? "bad" : "",
        voices.length ? `voiced v${part}` : "",
      ].join(" ")}
      style={{ transform: `translateY(${y}px)` }}
      onPointerDown={(e) => {
        if (e.button !== 0 || interactive(e.target)) return;
        // Con el dedo, la línea se arrastra solo desde la agarradera: en el resto
        // se desliza la lista (si no, en el celular no habría cómo recorrerla).
        if (e.pointerType === "touch" && !(e.target as HTMLElement).closest(".grip")) return;
        e.preventDefault();
        act.dragStart(r.key, e);
      }}
    >
      <span className="grip" aria-hidden="true">
        ⠿
      </span>
      <button type="button" className="icon-btn" onClick={() => act.play(r.tMs)} aria-label={`Escuchar desde la línea ${n}`}>
        ▶
      </button>
      <TimeField ms={r.tMs} onChange={(tMs) => act.setTime(r.key, tMs)} label={`Tiempo de la línea ${n}`} />
      {voices.length > 0 && (
        <button
          type="button"
          className={`voice-chip v${part}`}
          onClick={() => act.setPart(r.key, part + 1 >= voices.length ? -1 : part + 1)}
          data-tip={`${part < 0 ? "Todos" : voices[part]} · toca para cambiar`}
          aria-label={`Quién canta la línea ${n}: ${part < 0 ? "todos" : voices[part]}. Toca para cambiar`}
          data-testid="line-voice"
        >
          <span className="voice-dot" aria-hidden="true" />
          <span className="ellipsis">{part < 0 ? "Todos" : voices[part]}</span>
        </button>
      )}
      <input
        className="field line-text"
        value={r.text}
        placeholder="♪ (pausa)"
        onChange={(e) => act.setText(r.key, e.target.value)}
        onFocus={() => !isSel && act.select(r.key)}
        onPointerDown={(e) =>
          (e.metaKey || e.ctrlKey || e.shiftKey) && act.select(r.key, { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey })
        }
        aria-label={`Texto de la línea ${n}`}
      />
      <div className="line-menu" ref={menuRef}>
        <button
          ref={btnRef}
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={(e) => {
            e.stopPropagation();
            const b = e.currentTarget;
            setMenu((m) => (m ? false : place(b)));
          }}
          aria-label={`Más opciones de la línea ${n}`}
          aria-expanded={!!menu}
          aria-haspopup="menu"
        >
          {copied ? "✓" : "⋯"}
        </button>
        {menu &&
          // Al editor (o al <body>) con un portal: la línea se ubica con `transform`
          // y eso haría que el `position: fixed` del menú se mida contra la línea.
          createPortal(
            <div ref={popRef} className="line-menu-pop" style={menu} role="menu" aria-label={`Opciones de la línea ${n}`}>
              <button type="button" role="menuitem" onClick={pick(() => act.duplicate(r.key, "above"))}>
                Duplicar arriba <kbd>⇧⌘D</kbd>
              </button>
              <button type="button" role="menuitem" onClick={pick(() => act.duplicate(r.key, "below"))}>
                Duplicar abajo <kbd>⌘D</kbd>
              </button>
              <button type="button" role="menuitem" onClick={pick(copy)}>
                Copiar el texto
              </button>
              <button type="button" role="menuitem" onClick={pick(() => act.addAfter(r.key))}>
                Agregar una vacía debajo
              </button>
              <button type="button" role="menuitem" className="danger" onClick={pick(() => act.remove(r.key))}>
                {isSel ? "Borrar las elegidas" : "Borrar la línea"} <kbd>Supr</kbd>
              </button>
            </div>,
            document.querySelector("[data-testid='lyrics-editor']") ?? document.body,
          )}
      </div>
    </li>
  );
});

/** Dónde va el menú de una línea: debajo de su botón o, si abajo no hay lugar, encima. */
function place(btn: HTMLElement) {
  const b = btn.getBoundingClientRect();
  const right = innerWidth - b.right;
  return innerHeight - b.bottom < 260 ? { right, bottom: innerHeight - b.top + 4 } : { right, top: b.bottom + 4 };
}

function Shell({
  title,
  onClose,
  tools,
  className = "",
  children,
}: {
  title: string;
  className?: string;
  onClose: () => void;
  tools?: React.ReactNode;
  children: React.ReactNode;
}) {
  useModalOpen();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" &&
      !e.defaultPrevented &&
      !document.querySelector("[data-testid='pick-lyrics'], [data-testid='lyrics-find']") &&
      onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  // Va al <body> con un portal: el panel de la canción es de vidrio
  // (backdrop-filter) y eso haría que el `position: fixed` se mida contra el
  // panel y no contra la pantalla.
  return createPortal(
    <div className="sheet-bg admin-sheet editor-full">
      <section className={`lyrics-editor ${className}`} role="dialog" aria-label="Editar letra" data-testid="lyrics-editor">
        <header className="row editor-head">
          <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
            <span className="eyebrow">Editar letra</span>
            <b className="ellipsis" style={{ fontSize: 20 }}>
              {title}
            </b>
          </div>
          {tools}
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
}

/** El tiempo de una línea, escrito a mano («1:23.4»). Se aplica al salir del campo. */
function TimeField({ ms, onChange, label }: { ms: number; onChange: (ms: number) => void; label: string }) {
  const [v, setV] = useState(fmtLineTime(ms));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setV(fmtLineTime(ms));
    setBad(false);
  }, [ms]);
  const commit = () => {
    const t = parseLineTime(v);
    if (t == null) return setBad(true);
    if (t !== ms) onChange(t);
    else setV(fmtLineTime(ms));
  };
  return (
    <input
      className={`field time${bad ? " invalid" : ""}`}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      aria-label={label}
      aria-invalid={bad}
      inputMode="decimal"
    />
  );
}

/** Sin tildes ni mayúsculas, para buscar «corazon» y hallar «Corazón». */
const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** ⌘K: busca en la letra y lleva a la línea elegida. */
function LyricsFind({ rows, onPick, onClose }: { rows: Row[]; onPick: (r: Row) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const hits = useMemo(() => {
    const f = fold(q.trim());
    const sorted = [...rows].sort((a, b) => a.tMs - b.tMs);
    return f ? sorted.filter((r) => fold(r.text).includes(f)) : sorted;
  }, [q, rows]);
  useEffect(() => setAt(0), [q]);
  // Esc cierra el buscador aunque el foco no esté en el campo.
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  /** El texto con lo buscado resaltado. */
  const mark = (text: string) => {
    const f = fold(q.trim());
    const i = f ? fold(text).indexOf(f) : -1;
    if (i < 0) return text || "♪";
    return (
      <>
        {text.slice(0, i)}
        <mark>{text.slice(i, i + f.length)}</mark>
        {text.slice(i + f.length)}
      </>
    );
  };
  return (
    <div className="find-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="find-box" role="dialog" aria-label="Buscar en la letra" data-testid="lyrics-find">
        <div className="find-input">
          <Icon d={SEARCH} size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Busca una palabra de la letra…"
            aria-label="Buscar en la letra"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((v) => Math.min(hits.length - 1, v + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((v) => Math.max(0, v - 1));
              } else if (e.key === "Enter" && hits[at]) {
                e.preventDefault();
                onPick(hits[at]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
          />
          <span className="faint">{q.trim() ? `${hits.length} ${hits.length === 1 ? "línea" : "líneas"}` : ""}</span>
        </div>
        <ol ref={list} className="find-list">
          {hits.map((r, i) => (
            <li key={r.key}>
              <button type="button" data-i={i} aria-selected={i === at} onPointerEnter={() => setAt(i)} onClick={() => onPick(r)}>
                <span className="faint t">{fmtClock(r.tMs)}</span>
                <span className="ellipsis">{mark(r.text)}</span>
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="faint find-none">Ninguna línea dice «{q.trim()}».</li>}
        </ol>
        <span className="faint find-help">
          <kbd>↑</kbd> <kbd>↓</kbd> elegir · <kbd>Enter</kbd> ir a la línea · <kbd>Esc</kbd> cerrar
        </span>
      </div>
    </div>
  );
}

const fmtClock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms / 1000) % 60)).padStart(2, "0")}`;
