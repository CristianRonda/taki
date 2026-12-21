// Voces de una canción con varios cantantes: sus nombres, «Reconocer con IA»
// y quién canta cada línea (para corregir a mano lo que la IA hizo mal).
import type { LyricLine } from "@taki/protocol";
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";

type Data = { voices: string[]; parts: number[]; lines: LyricLine[]; canDetect: boolean };

const MAX = 4;
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms / 1000) % 60)).padStart(2, "0")}`;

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

export function VoicesEditor({ songId, onChange }: { songId: string; onChange: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [voices, setVoices] = useState<string[]>([]);
  const [parts, setParts] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<null | "detect" | "save">(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  const load = (d: Data) => {
    setData(d);
    setVoices(d.voices);
    setParts(d.parts.length === d.lines.length ? d.parts : d.lines.map(() => -1));
  };
  useEffect(() => {
    getJson<Data>(`/api/admin/songs/${songId}/voices`)
      .then(load)
      .catch(() => setMsg({ text: "No se pudieron leer las voces", err: true }));
  }, [songId]);
  if (!data) return null;

  const names = voices.map((v, i) => v.trim() || `Voz ${i + 1}`);
  const dirty = JSON.stringify(voices) !== JSON.stringify(data.voices) || JSON.stringify(parts) !== JSON.stringify(data.parts);

  const save = async () => {
    setBusy("save");
    try {
      load(await call<Data>(`/api/admin/songs/${songId}/voices`, "PUT", { voices: names.length >= 2 ? names : [], parts }));
      setMsg({ text: "Voces guardadas ✓" });
      log("info", "Biblioteca: voces corregidas", { id: songId });
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };

  const detect = async () => {
    setBusy("detect");
    setMsg(null);
    try {
      load(await call<Data>(`/api/admin/songs/${songId}/voices/detect`, "POST", { voices: names }));
      setMsg({ text: "Listo: revisa las líneas y corrige lo que haga falta" });
      setOpen(true);
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="col voices" style={{ gap: 10 }} data-testid="voices-editor">
      <span className="eyebrow">Voces</span>
      <span className="muted" style={{ fontSize: 14 }}>
        {voices.length >= 2
          ? "Cada quien elige una voz al cantar en dúo o grupo."
          : "Una sola voz. Si la cantan varios (un dúo, un «feat.»), agrega sus voces."}
      </span>
      <div className="col" style={{ gap: 6 }}>
        {voices.map((v, i) => (
          <div className="row" key={i} style={{ gap: 8 }}>
            <span className={`voice-dot v${i}`} aria-hidden="true" />
            <input
              className="field"
              value={v}
              onChange={(e) => setVoices(voices.map((x, k) => (k === i ? e.target.value : x)))}
              placeholder={`Voz ${i + 1}`}
              aria-label={`Nombre de la voz ${i + 1}`}
              style={{ minHeight: 40, fontSize: 15 }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={`Quitar la voz ${names[i]}`}
              onClick={() => {
                setVoices(voices.filter((_, k) => k !== i));
                setParts(parts.map((p) => (p === i ? -1 : p > i ? p - 1 : p)));
              }}
            >
              Quitar
            </button>
          </div>
        ))}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {voices.length < MAX && (
            <button type="button" className="btn btn-sm" onClick={() => setVoices([...voices, ""])}>
              Agregar voz
            </button>
          )}
          {voices.length >= 2 && data.lines.length > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={detect}
              disabled={!!busy || !data.canDetect}
              data-testid="detect-voices"
            >
              {busy === "detect" ? "Reconociendo…" : "Reconocer con IA"}
            </button>
          )}
          {voices.length >= 2 && data.lines.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? "Ocultar líneas" : "Quién canta cada línea"}
            </button>
          )}
        </div>
        {voices.length >= 2 && !data.canDetect && (
          <span className="faint" style={{ fontSize: 13 }}>
            Para reconocerlas con IA hace falta la separación de voz (Doctor) y que esta canción ya esté separada.
          </span>
        )}
      </div>

      {open && voices.length >= 2 && (
        <ol className="parts" aria-label="Quién canta cada línea">
          {data.lines.map((l, i) => (
            <li key={i}>
              <span className="faint t">{fmt(l.tMs)}</span>
              <span className="txt">{l.text || "♪"}</span>
              <span className="seg-mini" role="radiogroup" aria-label={`Quién canta: ${l.text}`}>
                {names.map((n, v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={parts[i] === v}
                    className={`v${v}`}
                    onClick={() => setParts(parts.map((p, k) => (k === i ? v : p)))}
                    title={n}
                  >
                    {n.slice(0, 10)}
                  </button>
                ))}
                <button
                  type="button"
                  role="radio"
                  aria-checked={parts[i] === -1}
                  className="all"
                  onClick={() => setParts(parts.map((p, k) => (k === i ? -1 : p)))}
                >
                  Todos
                </button>
              </span>
            </li>
          ))}
        </ol>
      )}

      {dirty && (
        <button type="button" className="btn btn-sm" onClick={save} disabled={!!busy} data-testid="save-voices">
          {busy === "save" ? "Guardando…" : "Guardar voces"}
        </button>
      )}
      {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}
    </section>
  );
}
