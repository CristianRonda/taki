// Editor de la letra en la Biblioteca: se escucha la canción con la letra
// resaltada y se puede cambiar el texto, mover cada línea (o toda la letra),
// agregar y borrar líneas. Al guardar queda como «hecha a mano» y Taki ya no
// la toca sola.
import type { LyricLine } from "@taki/protocol";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { useModalOpen } from "../ui/modalOpen";
import { Waveform } from "./Waveform";

type Row = { key: number; tMs: number; text: string };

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
const toRows = (lines: LyricLine[]): Row[] => lines.map((l) => ({ key: nextKey++, tMs: l.tMs, text: l.text }));

export function LyricsEditor({ songId, title, onClose }: { songId: string; title: string; onClose: (saved: boolean) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [original, setOriginal] = useState<string>("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [vocalsUrl, setVocalsUrl] = useState<string | null>(null);
  const [waveOf, setWaveOf] = useState<"vocals" | "mix">("vocals");
  const [durationMs, setDurationMs] = useState(0);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [follow, setFollow] = useState(true);
  const [rate, setRate] = useState(1);
  const [sel, setSel] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [askClose, setAskClose] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const rowActions = useRef<RowActions>(null!);
  /** Acciones estables para las líneas (siempre llaman a la versión de hoy). */
  const stable = useMemo<RowActions>(
    () => ({
      set: (k, p) => rowActions.current.set(k, p),
      play: (ms) => rowActions.current.play(ms),
      addAfter: (k) => rowActions.current.addAfter(k),
      remove: (k) => rowActions.current.remove(k),
      duplicate: (k, w) => rowActions.current.duplicate(k, w),
      select: (k) => rowActions.current.select(k),
    }),
    [],
  );

  useEffect(() => {
    getJson<{ lyrics: LyricLine[]; audioUrl: string; vocalsUrl: string | null }>(`/api/songs/${songId}`)
      .then((d) => {
        setRows(toRows(d.lyrics));
        setOriginal(JSON.stringify(d.lyrics.map((l) => [l.tMs, l.text])));
        setAudioUrl(d.audioUrl);
        setVocalsUrl(d.vocalsUrl);
      })
      .catch(() => setErr("No se pudo cargar la canción"));
  }, [songId]);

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

  const order = useMemo(() => (rows ? [...rows].sort((a, b) => a.tMs - b.tMs) : []), [rows]);
  const current = useMemo(() => {
    let k: number | null = null;
    for (const r of order) if (r.tMs <= now) k = r.key;
    return k;
  }, [order, now]);
  const dirty = rows != null && JSON.stringify(order.map((r) => [r.tMs, r.text])) !== original;
  const outOfOrder = rows != null && rows.some((r, i) => i > 0 && r.tMs < rows[i - 1].tMs);

  // La línea que suena, a la vista.
  useEffect(() => {
    if (!follow || !playing || current == null) return;
    list.current?.querySelector(`[data-key="${current}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [current, follow, playing]);

  // Lo último de cada cosa, para los atajos y las acciones de cada línea (así
  // las líneas no se vuelven a dibujar cada vez que cambia algo de afuera).
  const live = useRef({ rows, sel, durationMs });
  live.current = { rows, sel, durationMs };
  const hold = useRef(0);

  // Atajos: espacio = escuchar/pausa; ← → = atrás/adelante (1 s; con Shift 5 s;
  // si se deja apretada, cada vez salta más); ↑ ↓ = otra línea; Enter = «Aquí».
  // Dentro de un campo de texto se escribe normal; Esc sale del campo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") &&
        (el as HTMLInputElement).type !== "checkbox";
      const a = audio.current;
      if (e.key === "Escape" && typing) {
        e.preventDefault();
        el!.blur();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "d") {
        // Duplicar la línea elegida (arriba con Shift).
        const k = live.current.sel;
        if (k == null) return;
        e.preventDefault();
        actions.current.duplicate(k, e.shiftKey ? "above" : "below");
        return;
      }
      if (typing || mod || e.altKey) return;
      if (e.key === " ") {
        e.preventDefault();
        if (a) void (a.paused ? a.play() : a.pause());
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (!a) return;
        e.preventDefault();
        hold.current = e.repeat ? hold.current + 1 : 0;
        const step = (e.shiftKey ? 5 : 1) * Math.min(1 + hold.current / 4, 5);
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        const max = live.current.durationMs / 1000 || a.duration || 0;
        a.currentTime = Math.max(0, Math.min(max, a.currentTime + dir * step));
        setNow(a.currentTime * 1000);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const r = live.current.rows;
        if (!r?.length) return;
        e.preventDefault();
        const i = r.findIndex((x) => x.key === live.current.sel);
        const j = i < 0 ? 0 : Math.max(0, Math.min(r.length - 1, i + (e.key === "ArrowUp" ? -1 : 1)));
        setSel(r[j].key);
        list.current?.querySelector(`[data-key="${r[j].key}"]`)?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && !(el && el.tagName === "BUTTON")) {
        e.preventDefault();
        actions.current.mark();
      }
    };
    // En captura: antes que el Esc que cierra el editor.
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);

  const actions = useRef({
    duplicate: (_key: number, _where: "above" | "below") => {},
    mark: () => {},
  });

  if (err && !rows)
    return (
      <Shell onClose={() => onClose(false)} title={title}>
        {<span className="err-text">{err}</span>}
      </Shell>
    );
  if (!rows)
    return (
      <Shell onClose={() => onClose(false)} title={title}>
        {<span className="muted">Cargando la letra…</span>}
      </Shell>
    );

  const set = (key: number, patch: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const play = (ms: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, ms / 1000 - 0.3);
    setNow(a.currentTime * 1000);
    void a.play();
  };
  const seek = (ms: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = ms / 1000;
    setNow(ms);
  };
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };
  const nowMs = () => Math.round((audio.current?.currentTime ?? 0) * 1000);
  const shiftAll = (d: number) => setRows(rows.map((r) => ({ ...r, tMs: Math.max(0, r.tMs + d) })));
  const addAfter = (i: number) => {
    const prev = rows[i];
    const next = rows[i + 1];
    const t = prev ? (next ? Math.round((prev.tMs + next.tMs) / 2) : prev.tMs + 2000) : nowMs();
    const row = { key: nextKey++, tMs: t, text: "" };
    setRows([...rows.slice(0, i + 1), row, ...rows.slice(i + 1)]);
    setSel(row.key);
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>(`[data-key="${row.key}"] .line-text`)?.focus());
  };
  const remove = (key: number) => setRows(rows.filter((r) => r.key !== key));
  const duplicate = (key: number, where: "above" | "below") => {
    const i = rows.findIndex((r) => r.key === key);
    if (i < 0) return;
    const r = rows[i];
    // Entre la línea y su vecina: después se ajusta con «Aquí» o en la onda.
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
    setRows([...rows.slice(0, at), row, ...rows.slice(at)]);
    setSel(row.key);
    requestAnimationFrame(() => list.current?.querySelector(`[data-key="${row.key}"]`)?.scrollIntoView({ block: "nearest" }));
  };
  const markSelected = () => {
    const i = rows.findIndex((r) => r.key === sel);
    if (i < 0) return;
    set(rows[i].key, { tMs: nowMs() });
    // Sigue con la de abajo: así se marca la canción entera con un solo botón.
    if (rows[i + 1]) setSel(rows[i + 1].key);
  };

  actions.current.duplicate = duplicate;
  actions.current.mark = markSelected;
  rowActions.current = {
    set,
    play,
    addAfter: (key: number) => addAfter(rows.findIndex((r) => r.key === key)),
    remove,
    duplicate,
    select: setSel,
  };

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const lines = order.map((r) => ({ tMs: r.tMs, text: r.text.trim() }));
      const r = await fetch(`/api/admin/songs/${songId}/lyrics`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      log("info", "Biblioteca: letra editada a mano", { id: songId, lines: lines.length });
      onClose(true);
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  };
  const close = () => (dirty ? setAskClose(true) : onClose(false));

  return (
    <Shell onClose={close} title={title}>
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
            controls
          />
        )}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-sm" onClick={toggle}>
            {playing ? "Pausa" : "Escuchar"}
          </button>
          <label className="row" style={{ gap: 6 }}>
            Velocidad
            <select className="field" style={{ padding: "4px 8px" }} value={rate} onChange={(e) => setRate(Number(e.target.value))}>
              <option value={1}>Normal</option>
              <option value={0.75}>Más lenta</option>
              <option value={0.5}>La mitad</option>
            </select>
          </label>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            Seguir la canción
          </label>
          <span className="grow" />
          <span className="muted" style={{ fontSize: 14 }}>
            Toda la letra:
          </span>
          {[-500, -100, 100, 500].map((d) => (
            <button
              key={d}
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => shiftAll(d)}
              aria-label={`Correr toda la letra ${d / 1000} s`}
            >
              {d > 0 ? "+" : "−"}
              {Math.abs(d / 1000).toLocaleString("es")} s
            </button>
          ))}
        </div>
        {audioUrl && durationMs > 0 && (
          <>
            {vocalsUrl && (
              <div className="row" style={{ gap: 6 }} role="radiogroup" aria-label="Qué sonido se dibuja">
                <span className="muted" style={{ fontSize: 13 }}>
                  Sonido:
                </span>
                {(["vocals", "mix"] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={waveOf === w}
                    className={`btn btn-sm ${waveOf === w ? "" : "btn-ghost"}`}
                    onClick={() => setWaveOf(w)}
                  >
                    {w === "vocals" ? "Solo la voz" : "Canción completa"}
                  </button>
                ))}
              </div>
            )}
            <Waveform
              url={waveOf === "vocals" && vocalsUrl ? vocalsUrl : audioUrl}
              nowMs={now}
              durationMs={durationMs}
              marks={rows}
              selected={sel}
              current={current}
              follow={follow}
              onSeek={seek}
              onSelect={setSel}
              onMove={(key, tMs) => set(key, { tMs })}
            />
          </>
        )}
        <span className="faint" style={{ fontSize: 13 }}>
          Toca una línea y luego <b>«Aquí»</b> (o Enter) justo cuando empieza a cantarse: toma el tiempo de la canción y pasa a la
          siguiente. <kbd>Espacio</kbd> escucha o pausa · <kbd>←</kbd> <kbd>→</kbd> atrás y adelante (con <kbd>Shift</kbd>, 5 s; déjala
          apretada para ir más rápido) · <kbd>↑</kbd> <kbd>↓</kbd> otra línea · <kbd>⌘D</kbd> duplicar abajo (<kbd>⇧⌘D</kbd> arriba) ·{" "}
          <kbd>Esc</kbd> sale del texto.
        </span>
      </div>

      <ol className="editor-lines" ref={list} aria-label="Líneas de la letra">
        {rows.map((r, i) => (
          <LineRow
            key={r.key}
            row={r}
            n={i + 1}
            isNow={r.key === current}
            isSel={r.key === sel}
            bad={i > 0 && r.tMs < rows[i - 1].tMs}
            act={stable}
          />
        ))}
        {rows.length === 0 && (
          <li>
            <button type="button" className="btn btn-sm" onClick={() => addAfter(-1)}>
              Agregar la primera línea
            </button>
          </li>
        )}
      </ol>

      {err && <span className="err-text">{err}</span>}
      {outOfOrder && <span className="muted">Hay líneas fuera de orden (en rojo): al guardar se ordenan por tiempo.</span>}
      {askClose ? (
        <div className="row editor-foot" style={{ gap: 10 }}>
          <span className="grow">¿Salir sin guardar los cambios?</span>
          <button type="button" className="btn btn-ghost danger" onClick={() => onClose(false)}>
            Salir sin guardar
          </button>
          <button type="button" className="btn" onClick={() => setAskClose(false)}>
            Seguir editando
          </button>
        </div>
      ) : (
        <div className="row editor-foot" style={{ gap: 10 }}>
          <button type="button" className="btn btn-primary grow" onClick={markSelected} disabled={sel == null}>
            Aquí
          </button>
          <button type="button" className="btn" onClick={save} disabled={!dirty || saving || rows.length === 0} data-testid="save-lyrics">
            {saving ? "Guardando…" : "Guardar letra"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setRows(toRows(JSON.parse(original).map(([tMs, text]: [number, string]) => ({ tMs, text }))))}
            disabled={!dirty}
          >
            Deshacer cambios
          </button>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cerrar
          </button>
        </div>
      )}
    </Shell>
  );
}

type RowActions = {
  set: (key: number, patch: Partial<Row>) => void;
  play: (ms: number) => void;
  addAfter: (key: number) => void;
  remove: (key: number) => void;
  duplicate: (key: number, where: "above" | "below") => void;
  select: (key: number) => void;
};

/** Una línea de la letra. `memo`: al escribir o mientras suena la canción solo se
 *  vuelve a dibujar la que cambió (antes, todas en cada cuadro: parpadeaba). */
const LineRow = memo(function LineRow({
  row: r,
  n,
  isNow,
  isSel,
  bad,
  act,
}: {
  row: Row;
  n: number;
  isNow: boolean;
  isSel: boolean;
  bad: boolean;
  act: RowActions;
}) {
  /** Dónde va el menú (fijo en la pantalla: dentro de la lista con scroll se cortaba). */
  const [menu, setMenu] = useState<false | { right: number; top?: number; bottom?: number }>(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setMenu(false);
    };
    const close = () => setMenu(false);
    addEventListener("pointerdown", out, true);
    addEventListener("keydown", esc, true);
    addEventListener("scroll", close, true);
    return () => {
      removeEventListener("pointerdown", out, true);
      removeEventListener("keydown", esc, true);
      removeEventListener("scroll", close, true);
    };
  }, [menu]);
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
  return (
    <li data-key={r.key} className={[isNow ? "now" : "", isSel ? "sel" : "", bad ? "bad" : ""].join(" ")} onClick={() => act.select(r.key)}>
      <button type="button" className="icon-btn" onClick={() => act.play(r.tMs)} aria-label={`Escuchar desde la línea ${n}`}>
        ▶
      </button>
      <TimeField ms={r.tMs} onChange={(tMs) => act.set(r.key, { tMs })} label={`Tiempo de la línea ${n}`} />
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        onClick={() => act.set(r.key, { tMs: Math.max(0, r.tMs - 100) })}
        aria-label="Antes"
      >
        −
      </button>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => act.set(r.key, { tMs: r.tMs + 100 })} aria-label="Después">
        +
      </button>
      <input
        className="field line-text"
        value={r.text}
        placeholder="♪ (pausa)"
        onChange={(e) => act.set(r.key, { text: e.target.value })}
        onFocus={() => act.select(r.key)}
        aria-label={`Texto de la línea ${n}`}
      />
      <div className="line-menu" ref={menuRef}>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={(e) => {
            e.stopPropagation();
            // Hacia arriba si abajo no queda lugar en la pantalla.
            const b = e.currentTarget.getBoundingClientRect();
            const right = innerWidth - b.right;
            setMenu((m) =>
              m ? false : innerHeight - b.bottom < 260 ? { right, bottom: innerHeight - b.top + 4 } : { right, top: b.bottom + 4 },
            );
          }}
          aria-label={`Más opciones de la línea ${n}`}
          aria-expanded={!!menu}
          aria-haspopup="menu"
        >
          {copied ? "✓" : "⋯"}
        </button>
        {menu && (
          <div className="line-menu-pop" style={menu} role="menu" aria-label={`Opciones de la línea ${n}`}>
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
              Borrar la línea
            </button>
          </div>
        )}
      </div>
    </li>
  );
});

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useModalOpen();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  // Va al <body> con un portal: el panel de la canción es de vidrio
  // (backdrop-filter) y eso haría que el `position: fixed` se mida contra el
  // panel y no contra la pantalla (el modal salía corrido a un lado).
  return createPortal(
    <div className="sheet-bg admin-sheet">
      <section className="lyrics-editor" role="dialog" aria-label="Editar letra" data-testid="lyrics-editor">
        <header className="row" style={{ gap: 10 }}>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="eyebrow">Editar letra</span>
            <b className="ellipsis" style={{ fontSize: 20 }}>
              {title}
            </b>
          </div>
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
