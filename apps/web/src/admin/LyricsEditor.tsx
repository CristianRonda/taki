// Editor de la letra en la Biblioteca: se escucha la canción con la letra
// resaltada y se puede cambiar el texto, mover cada línea (o toda la letra),
// agregar y borrar líneas. Al guardar queda como «hecha a mano» y Taki ya no
// la toca sola.
import type { LyricLine } from "@taki/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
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
  const markSelected = () => {
    const i = rows.findIndex((r) => r.key === sel);
    if (i < 0) return;
    set(rows[i].key, { tMs: nowMs() });
    // Sigue con la de abajo: así se marca la canción entera con un solo botón.
    if (rows[i + 1]) setSel(rows[i + 1].key);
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
          Toca una línea y luego <b>«Aquí»</b> justo cuando empieza a cantarse: toma el tiempo de la canción y pasa a la siguiente. ▶
          escucha desde esa línea.
        </span>
      </div>

      <ol className="editor-lines" ref={list} aria-label="Líneas de la letra">
        {rows.map((r, i) => (
          <li
            key={r.key}
            data-key={r.key}
            className={[r.key === current ? "now" : "", r.key === sel ? "sel" : "", i > 0 && r.tMs < rows[i - 1].tMs ? "bad" : ""].join(
              " ",
            )}
            onClick={() => setSel(r.key)}
          >
            <button type="button" className="icon-btn" onClick={() => play(r.tMs)} aria-label={`Escuchar desde la línea ${i + 1}`}>
              ▶
            </button>
            <TimeField ms={r.tMs} onChange={(tMs) => set(r.key, { tMs })} label={`Tiempo de la línea ${i + 1}`} />
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => set(r.key, { tMs: Math.max(0, r.tMs - 100) })}
              aria-label="Antes"
            >
              −
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => set(r.key, { tMs: r.tMs + 100 })} aria-label="Después">
              +
            </button>
            <input
              className="field line-text"
              value={r.text}
              placeholder="♪ (pausa)"
              onChange={(e) => set(r.key, { text: e.target.value })}
              onFocus={() => setSel(r.key)}
              aria-label={`Texto de la línea ${i + 1}`}
            />
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => addAfter(i)} aria-label="Agregar una línea debajo">
              ＋
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost danger"
              onClick={() => remove(r.key)}
              aria-label={`Borrar la línea ${i + 1}`}
            >
              ✕
            </button>
          </li>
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

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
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
