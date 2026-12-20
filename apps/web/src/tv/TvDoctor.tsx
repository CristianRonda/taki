import type { Check, DoctorReport, FixOutcome } from "@taki/protocol";
import { useEffect, useState } from "react";
import { getJson, postJson } from "../lib/api";
import { log } from "../lib/logger";
import { Logo } from "../ui/common";

const ICON = { ok: "✓", warn: "!", error: "✕", info: "i" } as const;

/** Primera pantalla de la TV: revisa que todo esté listo antes de abrir la sala. */
export function TvDoctor({ onOpen }: { onOpen: () => void }) {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [out, setOut] = useState<FixOutcome | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async (fresh: boolean) => {
    setBusy("check");
    setErr(null);
    try {
      setReport(fresh ? await postJson<DoctorReport>("/api/doctor/run") : await getJson<DoctorReport>("/api/doctor"));
    } catch (e) {
      setErr("No pude hablar con el servidor de Taki. ¿Está abierto?");
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => void load(false), []);

  const fix = async (c: Check) => {
    if (!c.fix) return;
    setBusy(c.fix.id);
    setOut(null);
    log("info", `Doctor: arreglo ${c.fix.id}`);
    try {
      const r = await postJson<{ outcome: FixOutcome; report: DoctorReport }>(`/api/doctor/fix/${c.fix.id}`);
      setOut(r.outcome);
      setReport(r.report);
    } catch (e) {
      setErr(`El arreglo falló: ${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const fixable = report?.checks.filter((c) => c.fix && (c.status === "warn" || c.status === "error")) ?? [];
  return (
    <main className="tv doc">
      <div className="tv-top">
        <div className="row" style={{ gap: 20 }}>
          <Logo size={44} />
          <h1 className="tv-title">Doctor</h1>
        </div>
        <div className="row">
          {fixable.length > 1 && (
            <button
              className="btn"
              disabled={!!busy}
              onClick={async () => {
                setBusy("all");
                try {
                  const r = await postJson<{ report: DoctorReport }>("/api/doctor/fix-all");
                  setReport(r.report);
                } finally {
                  setBusy(null);
                }
              }}
            >
              Arreglar todo
            </button>
          )}
          <button className="btn" disabled={!!busy} onClick={() => load(true)}>
            {busy === "check" ? "Revisando…" : "Revisar de nuevo"}
          </button>
          <button className="btn btn-primary" disabled={!report?.ready || !!busy} onClick={onOpen} data-testid="open-room">
            Abrir la sala
          </button>
        </div>
      </div>
      <p className="tv-hint">Revisamos que la compu esté lista para la noche. Lo que falte se instala con un clic.</p>
      {err && (
        <p role="alert" style={{ color: "var(--danger)", fontSize: 20 }}>
          {err}
        </p>
      )}
      <div className="col">
        {report?.checks.map((c) => (
          <div className="doc-row" key={c.id} data-check={c.id} data-status={c.status}>
            <span className={`st st-${c.status}`} aria-label={c.status}>
              {ICON[c.status]}
            </span>
            <b>{c.title}</b>
            <span className="soft">{c.detail}</span>
            {c.fix && (c.status === "warn" || c.status === "error") ? (
              <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => fix(c)}>
                {busy === c.fix.id ? "Instalando…" : c.fix.label}
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      {out && (
        <div className="col">
          <b style={{ color: out.ok ? "var(--success)" : "var(--danger)" }}>
            {out.ok ? "Listo ✓" : "No se pudo. Copia el reporte en Debug y envíalo."}
          </b>
          <div className="doc-out">{out.output.join("\n")}</div>
        </div>
      )}
      {report && !report.ready && <p className="tv-hint">Hay que arreglar lo marcado en rojo antes de abrir la sala.</p>}
      <a className="muted" href="/debug" style={{ fontSize: 16 }}>
        Ver logs y copiar reporte (Debug)
      </a>
    </main>
  );
}
