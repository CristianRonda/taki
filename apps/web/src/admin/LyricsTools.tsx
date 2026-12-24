// Herramientas de la letra en la Biblioteca: sincronizarla con el audio (IA),
// sacarla de lo que se canta, elegir otra versión de LRCLIB o editarla a mano.
import { Icon } from "../ui/bits";
import { LIST, MIC, PENCIL, WAVE } from "./icons";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import { useModalOpen } from "../ui/modalOpen";
import { fmtTime } from "../ui/common";
import { openLyricsEditor } from "./editorHost";

type Candidate = {
  id: number;
  artist: string;
  title: string;
  album: string | null;
  durationS: number | null;
  synced: boolean;
  preview: string[];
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

export function LyricsTools({
  songId,
  title,
  hasLyrics,
  durationS,
  onChange,
}: {
  songId: string;
  title: string;
  hasLyrics: boolean;
  durationS: number;
  onChange: () => void;
}) {
  const [mode, setMode] = useState<null | "pick">(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  const resync = async () => {
    setBusy(true);
    setMsg({ text: "Escuchando la canción… (puede tardar medio minuto)" });
    try {
      const r = await call<{ saved: boolean; message: string }>(`/api/admin/songs/${songId}/lyrics/resync`, "POST");
      setMsg({ text: r.message, err: !r.saved });
      log("info", "Biblioteca: letra sincronizada con el audio", { id: songId, saved: r.saved });
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  const fromAudio = async () => {
    setBusy(true);
    setMsg({ text: "Escuchando lo que se canta… (unos 40 segundos)" });
    try {
      const r = await call<{ saved: boolean; message: string }>(`/api/admin/songs/${songId}/lyrics/from-audio`, "POST");
      setMsg({ text: r.message, err: !r.saved });
      log("info", "Biblioteca: letra sacada del audio", { id: songId, saved: r.saved });
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="col" style={{ gap: 8 }} data-testid="lyrics-tools">
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="tool-btn primary"
          data-tip={hasLyrics ? "Editar letra" : "Escribir la letra"}
          aria-label={hasLyrics ? "Editar letra" : "Escribir la letra"}
          onClick={() =>
            openLyricsEditor({
              songId,
              title,
              onClose: (saved) => {
                if (!saved) return;
                setMsg({ text: "Letra guardada ✓" });
                onChange();
              },
            })
          }
          data-testid="edit-lyrics"
        >
          <Icon d={PENCIL} size={18} />
        </button>
        {hasLyrics && (
          <button
            type="button"
            className="tool-btn"
            data-tip="Sincronizar con el audio"
            aria-label="Sincronizar con el audio"
            onClick={resync}
            disabled={busy}
            data-testid="resync-lyrics"
          >
            <Icon d={WAVE} size={18} />
          </button>
        )}
        <button
          type="button"
          className="tool-btn"
          data-tip="Sacar la letra del audio"
          aria-label="Sacar la letra del audio"
          onClick={fromAudio}
          disabled={busy}
          data-testid="lyrics-from-audio"
        >
          {busy ? <span className="spin" /> : <Icon d={MIC} size={18} />}
        </button>
        <button
          type="button"
          className="tool-btn"
          data-tip={hasLyrics ? "Elegir otra letra" : "Buscar la letra"}
          aria-label={hasLyrics ? "Elegir otra letra" : "Buscar la letra"}
          onClick={() => setMode("pick")}
          aria-haspopup="dialog"
        >
          <Icon d={LIST} size={18} />
        </button>
      </div>
      {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}
      {mode === "pick" && (
        <PickLyricsDialog
          songId={songId}
          title={title}
          durationS={durationS}
          onClose={(text) => {
            setMode(null);
            if (text) {
              setMsg({ text });
              onChange();
            }
          }}
        />
      )}
    </div>
  );
}

/** «Elegir otra letra» en un modal, como el editor. `text`: lo que cambió (si eligió una). */
export function PickLyricsDialog({
  songId,
  title,
  durationS,
  onClose,
}: {
  songId: string;
  title: string;
  durationS: number;
  onClose: (text?: string) => void;
}) {
  useModalOpen();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="sheet-bg admin-sheet" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="pick-lyrics" role="dialog" aria-label="Elegir otra letra" data-testid="pick-lyrics">
        <header className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <div className="col" style={{ gap: 2 }}>
            <span className="eyebrow">Elegir otra letra</span>
            <b style={{ fontSize: 20 }}>{title}</b>
            <span className="muted" style={{ fontSize: 14 }}>
              Versiones de LRCLIB, las de duración más parecida al video primero.
            </span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onClose()}>
            Cerrar
          </button>
        </header>
        <PickLyrics songId={songId} durationS={durationS} onDone={(text) => onClose(text)} />
      </section>
    </div>,
    document.body,
  );
}

/** Las versiones de la letra en LRCLIB, las de duración más parecida primero. */
function PickLyrics({ songId, durationS, onDone }: { songId: string; durationS: number; onDone: (msg: string) => void }) {
  const [list, setList] = useState<Candidate[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  useEffect(() => {
    getJson<{ candidates: Candidate[] }>(`/api/admin/songs/${songId}/lyrics/candidates`)
      .then((r) => setList(r.candidates))
      .catch(() => setErr("No se pudo buscar en LRCLIB"));
  }, [songId]);
  const pick = async (c: Candidate) => {
    setBusy(c.id);
    try {
      const r = await call<{ message: string }>(`/api/admin/songs/${songId}/lyrics/pick`, "POST", { lrclibId: c.id });
      onDone(r.message);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };
  if (err) return <span className="err-text">{err}</span>;
  if (!list) return <span className="muted">Buscando versiones…</span>;
  if (!list.length) return <span className="muted">LRCLIB no tiene otras versiones de esta canción.</span>;
  return (
    <ul className="candidates" aria-label="Versiones de la letra">
      {list.map((c) => {
        const diff = c.durationS == null ? null : Math.round(c.durationS - durationS);
        return (
          <li key={c.id}>
            <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
              <b className="ellipsis">
                {c.artist} — {c.title}
              </b>
              <span className="faint" style={{ fontSize: 13 }}>
                {c.durationS ? fmtTime(c.durationS) : "sin duración"}
                {diff != null && (diff === 0 ? " · igual al video" : ` · ${diff > 0 ? "+" : ""}${diff} s vs. el video`)}
                {c.synced ? " · con tiempos" : " · sin tiempos"}
                {c.album ? ` · ${c.album}` : ""}
              </span>
              <span className="muted ellipsis" style={{ fontSize: 13 }}>
                {c.preview.join(" / ")}
              </span>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => pick(c)} disabled={busy != null}>
              {busy === c.id ? "Usando…" : "Usar esta"}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
