import type { Check, DoctorReport, FixOutcome } from "@taki/protocol";
import { AdminLink } from "./AdminLink";
import { useEffect, useState } from "react";
import { errorText, getJson, postJson } from "../lib/api";
import { log } from "../lib/logger";
import { Logo } from "../ui/common";
import { TvTerms, useTerms } from "./TvTerms";
import { FeedbackButton } from "../ui/Feedback";

const ICON = { ok: "✓", warn: "!", error: "✕", info: "i" } as const;

/** Primera pantalla de la TV: revisa que todo esté listo antes de abrir la sala. */
export function TvDoctor({ onOpen }: { onOpen: () => void }) {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [out, setOut] = useState<FixOutcome | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const terms = useTerms();
  // Sin aceptar los términos no se instala nada ni se abre la sala.
  const agreed = !!terms.info?.accepted;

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
    if (!c.fix || !agreed) return;
    setBusy(c.fix.id);
    setOut(null);
    log("info", `Doctor: arreglo ${c.fix.id}`);
    try {
      const r = await postJson<{ outcome: FixOutcome; report: DoctorReport }>(`/api/doctor/fix/${c.fix.id}`);
      setOut(r.outcome);
      setReport(r.report);
    } catch (e) {
      setErr(`El arreglo falló: ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const fixable = report?.checks.filter((c) => c.fix && (c.status === "warn" || c.status === "error")) ?? [];
  const [details, setDetails] = useState(false);
  const fixAllAndOpen = async () => {
    if (!agreed) return;
    if (fixable.length) {
      setBusy("all");
      try {
        const r = await postJson<{ report: DoctorReport }>("/api/doctor/fix-all");
        setReport(r.report);
        if (!r.report.ready) return;
      } catch (e) {
        setErr(`El arreglo falló: ${errorText(e)}`);
        return;
      } finally {
        setBusy(null);
      }
    }
    onOpen();
  };
  return (
    <main className="tv doc">
      <div className="tv-top">
        <div className="row" style={{ gap: 20 }}>
          <Logo size={44} />
          <div className="col" style={{ gap: 2 }}>
            <h1 className="tv-title" style={{ margin: 0 }}>
              Doctor de Taki
            </h1>
            <span className="muted">Revisamos que todo esté listo antes de cantar · se ejecuta cada vez que abres Taki</span>
          </div>
        </div>
        <div className="row">
          {fixable.length > 0 && (
            <span className="chip" style={{ color: "var(--gold)" }}>
              {fixable.length === 1 ? "1 cosa por arreglar" : `${fixable.length} cosas por arreglar`}
            </span>
          )}
          <AdminLink />
          <button className="btn" disabled={!!busy} onClick={() => load(true)}>
            {busy === "check" ? "Revisando…" : "Revisar de nuevo"}
          </button>
          <button
            className="btn btn-primary"
            disabled={!report?.ready || !!busy || !agreed}
            title={agreed ? undefined : "Primero acepta los términos"}
            onClick={onOpen}
            data-testid="open-room"
          >
            Abrir la sala
          </button>
        </div>
      </div>
      {err && (
        <p role="alert" style={{ color: "var(--danger)", fontSize: 20 }}>
          {err}
        </p>
      )}
      {terms.info && !agreed && (
        <TvTerms info={terms.info} onAccepted={(at) => terms.setInfo({ ...terms.info!, accepted: true, acceptedAt: at })} />
      )}
      <div className="doc-grid">
        <div className="col" style={{ gap: 6 }}>
          {report?.checks.map((c) => (
            <div className={`doc-row s-${c.status}`} key={c.id} data-check={c.id} data-status={c.status}>
              <span className={`st st-${c.status}`} aria-label={c.status}>
                {ICON[c.status]}
              </span>
              <b>{c.title}</b>
              <span className="soft">
                {c.detail}
                {details && (
                  <span className="muted">
                    {" "}
                    · {c.id} · {c.ms} ms
                  </span>
                )}
              </span>
              {c.fix && c.status !== "ok" ? (
                <button
                  className={`btn btn-sm ${c.status === "info" ? "" : "btn-primary"}`}
                  disabled={!!busy || !agreed}
                  title={agreed ? undefined : "Primero acepta los términos"}
                  onClick={() => fix(c)}
                >
                  {busy === c.fix.id ? "Instalando…" : c.fix.label}
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
        <div className="col" style={{ gap: 20 }}>
          {terms.info && agreed && <TvTerms info={terms.info} onAccepted={() => {}} />}
          <GroqKey onSaved={() => load(true)} />
        </div>
      </div>
      {out && (
        <div className="col">
          <b style={{ color: out.ok ? "var(--success)" : "var(--danger)" }}>
            {out.ok ? "Listo ✓" : "No se pudo. Copia el reporte en Debug y envíalo."}
          </b>
          <div className="doc-out">{out.output.join("\n")}</div>
        </div>
      )}
      {details && report && (
        <div className="doc-out">
          {`Revisado: ${report.ranAt}\nListo para abrir: ${report.ready ? "sí" : "no"}\n`}
          {report.checks.map((c) => `${c.status.toUpperCase().padEnd(5)} ${c.id.padEnd(12)} ${c.ms} ms  ${c.detail}`).join("\n")}
        </div>
      )}
      <div className="row" style={{ marginTop: "auto" }}>
        <span className="muted grow">
          {!agreed
            ? "Acepta los términos para instalar lo que falta y abrir la sala."
            : report && !report.ready
              ? "Hay que arreglar lo marcado en rojo antes de abrir la sala."
              : "yt-dlp debe estar al día para que YouTube no falle. Lo demás puede esperar."}
        </span>
        <button className="btn btn-ghost" onClick={() => setDetails((d) => !d)}>
          {details ? "Ocultar detalles técnicos" : "Ver detalles técnicos"}
        </button>
        <a className="btn btn-ghost" href="/debug">
          Debug
        </a>
        {agreed && <FeedbackButton where="doctor" className="btn btn-ghost" />}
        {fixable.length > 0 && (
          <button className="btn btn-primary" disabled={!!busy || !agreed} onClick={fixAllAndOpen}>
            {busy === "all" ? "Arreglando…" : "Arreglar todo y empezar"}
          </button>
        )}
      </div>
    </main>
  );
}

/** Key opcional de Groq: plan B rápido para sacar letras con IA. Se guarda en el llavero del sistema. */
function GroqKey({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState("");
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  useEffect(() => {
    getJson<{ configured: boolean }>("/api/settings/groq")
      .then((r) => setConfigured(r.configured))
      .catch(() => {});
  }, []);
  const save = async (value: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/settings/groq", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: value }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setConfigured(body.configured);
      setKey("");
      setMsg({ ok: true, text: body.configured ? "¡Funciona! Quedó guardada." : "Key borrada." });
      log("info", "Key de Groq actualizada", { configured: body.configured });
      onSaved();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="tv-panel groq" aria-label="API key opcional">
      <div className="row">
        <h2 className="grow" style={{ margin: 0, fontSize: 22 }}>
          Groq API key
        </h2>
        <span className="chip">{configured ? "CONFIGURADA" : "OPCIONAL"}</span>
      </div>
      <p className="soft" style={{ margin: 0 }}>
        Sirve como plan B para sincronizar letras más rápido cuando una canción no está en LRCLIB. Sin ella, Taki lo hace en tu compu (más
        lento) si instalas whisper.cpp.
      </p>
      <ol className="soft" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
        <li>
          Entra a{" "}
          <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">
            console.groq.com
          </a>{" "}
          y crea una cuenta
        </li>
        <li>
          Ve a <b>API Keys</b> y toca <b>Create API Key</b>
        </li>
        <li>Copia la key y pégala aquí</li>
      </ol>
      {local ? (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim()) save(key);
          }}
        >
          <input
            className="field grow"
            type="password"
            placeholder="gsk_…"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="Tu key de Groq"
          />
          <button className="btn" disabled={busy || !key.trim()}>
            {busy ? "Probando…" : "Probar y guardar"}
          </button>
          {configured && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save("")}>
              Borrar
            </button>
          )}
        </form>
      ) : (
        <span className="muted">Para pegar la key abre esta pantalla en la compu donde corre Taki.</span>
      )}
      {msg && <span style={{ color: msg.ok ? "var(--success)" : "var(--danger)" }}>{msg.text}</span>}
      <span className="muted" style={{ fontSize: 14 }}>
        🔒 Se guarda en el llavero de tu sistema, no en un archivo
      </span>
    </section>
  );
}
