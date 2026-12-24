// «Compartir mi resultado»: arma la imagen para redes y la muestra para compartirla
// (WhatsApp, Instagram…) o guardarla. Sin HTTPS el celular no deja compartir
// archivos directo: ahí se guarda la imagen o se mantiene apretada.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { drawShareCard, type ShareSpec } from "../lib/shareCard";
import { log } from "../lib/logger";

export function ShareResult({
  spec,
  label = "Compartir mi resultado",
  compact = false,
  testId = "share-result",
}: {
  spec: ShareSpec;
  label?: string;
  /** Solo el ícono (para las filas de una lista). */
  compact?: boolean;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const icon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return (
    <>
      {compact ? (
        <button
          type="button"
          className="btn btn-sm share-btn icon"
          onClick={() => setOpen(true)}
          aria-label={label}
          title={label}
          data-testid={testId}
        >
          {icon}
        </button>
      ) : (
        <button type="button" className="btn share-btn" onClick={() => setOpen(true)} data-testid={testId}>
          {icon}
          {label}
        </button>
      )}
      {open && <SharePreview spec={spec} onClose={() => setOpen(false)} />}
    </>
  );
}

function SharePreview({ spec, onClose }: { spec: ShareSpec; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let u: string | null = null;
    drawShareCard(spec)
      .then((b) => {
        const f = new File([b], `taki-${spec.name.toLowerCase().replace(/[^a-z0-9]+/gi, "-")}.png`, { type: "image/png" });
        u = URL.createObjectURL(b);
        setFile(f);
        setUrl(u);
      })
      .catch((e) => {
        setErr(true);
        log("error", "No se pudo armar la imagen para compartir", { error: String(e) });
      });
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const canShare = !!file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  const share = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: "Taki", text: spec.headline });
    } catch (e) {
      if ((e as Error).name !== "AbortError") log("warn", "No se pudo compartir la imagen", { error: String(e) });
    }
  };
  return createPortal(
    <div className="sheet-bg share-bg" onClick={onClose}>
      <section className="sheet share-sheet" role="dialog" aria-label="Compartir tu resultado" onClick={(e) => e.stopPropagation()}>
        <b style={{ fontSize: 20 }}>Tu resultado para redes</b>
        {err ? (
          <span className="soft">No pudimos armar la imagen. Inténtalo otra vez.</span>
        ) : url ? (
          <img src={url} alt={`Resultado de ${spec.name} en Taki`} className="share-img" data-testid="share-img" />
        ) : (
          <div className="share-img share-wait" aria-label="Armando la imagen" />
        )}
        {canShare && (
          <button type="button" className="btn btn-primary" onClick={share}>
            Compartir
          </button>
        )}
        {url && file && (
          <a className={`btn ${canShare ? "" : "btn-primary"}`} href={url} download={file.name}>
            Guardar imagen
          </a>
        )}
        {!canShare && url && (
          <span className="muted" style={{ fontSize: 13, textAlign: "center" }}>
            También puedes mantener apretada la imagen para guardarla.
          </span>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
      </section>
    </div>,
    document.body,
  );
}
