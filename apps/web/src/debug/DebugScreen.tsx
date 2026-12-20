import type { DoctorReport } from "@taki/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { deviceContext, localLogs, log } from "../lib/logger";
import { Logo } from "../ui/common";
import "./debug.css";

type Entry = { seq: number; ts: string; level: string; source: string; target: string; message: string; fields: Record<string, string> };
type Sys = { system: Record<string, any>; app: Record<string, any> | null };

const LEVELS = ["", "error", "warn", "info", "debug"];
const SOURCES = ["", "server", "doctor", "tv", "phone", "web"];

/**
 * Pantalla para nosotros (los que arreglan Taki): logs en vivo, datos del
 * sistema y un botón que copia TODO en un texto listo para mandar.
 */
export function DebugScreen() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [sys, setSys] = useState<Sys | null>(null);
  const [doctor, setDoctor] = useState<DoctorReport | null>(null);
  const [level, setLevel] = useState("");
  const [source, setSource] = useState("");
  const [q, setQ] = useState("");
  const [live, setLive] = useState(true);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState<"" | "ok" | "manual" | "busy">("");
  const [manual, setManual] = useState("");
  // "checking" al abrir; "down" guarda el motivo exacto para mostrarlo.
  const [conn, setConn] = useState<{ state: "checking" | "ok" | "down"; reason?: string; since?: number }>({ state: "checking" });
  const liveRef = useRef(live);
  liveRef.current = live;

  useEffect(() => {
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    // ¿Responde el servidor? Devuelve el motivo si no.
    const health = async (): Promise<string | null> => {
      try {
        const r = await fetch("/api/health", { cache: "no-store" });
        if (!r.ok)
          return `/api/health respondió HTTP ${r.status}${r.status >= 500 ? " (si abriste la página en :5173, Vite no llega al servidor en :7777)" : ""}`;
        const j = await r.json().catch(() => null);
        return j?.ok ? null : "/api/health no devolvió lo esperado";
      } catch (e) {
        return `no se pudo pedir /api/health (${e instanceof Error ? e.message : String(e)})`;
      }
    };

    const openStream = () => {
      es?.close();
      es = new EventSource("/api/logs/stream");
      es.onmessage = (ev) => {
        if (!liveRef.current) return;
        const e: Entry = JSON.parse(ev.data);
        setEntries((x) => (x.length > 3000 ? [...x.slice(-2500), e] : [...x, e]));
      };
      // EventSource se reconecta solo; solo marcamos caída si la salud también falla.
      es.onerror = () => void check();
    };

    const loadAll = () => {
      getJson<{ entries: Entry[] }>("/api/logs?limit=1000")
        .then((r) => setEntries(r.entries))
        .catch(() => {});
      getJson<Sys>("/api/debug/system")
        .then(setSys)
        .catch(() => {});
      getJson<DoctorReport>("/api/doctor")
        .then(setDoctor)
        .catch(() => {});
      openStream();
    };

    const check = async () => {
      if (stopped) return;
      const reason = await health();
      if (stopped) return;
      if (reason) {
        setConn((c) => {
          if (c.state !== "down") log("warn", "Debug: sin conexión con el servidor", { reason });
          return { state: "down", reason, since: c.state === "down" ? c.since : Date.now() };
        });
        es?.close();
        es = null;
        if (timer) clearTimeout(timer);
        timer = setTimeout(check, 2000);
      } else {
        setConn((c) => {
          if (c.state !== "ok") {
            if (c.state === "down") log("info", "Debug: conexión con el servidor recuperada");
            loadAll();
          }
          return { state: "ok" };
        });
      }
    };

    void check();
    return () => {
      stopped = true;
      es?.close();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const rank = (l: string) => ({ ERROR: 4, WARN: 3, INFO: 2, DEBUG: 1 })[l.toUpperCase()] ?? 0;
  const shown = useMemo(() => {
    const ql = q.toLowerCase();
    return entries
      .filter(
        (e) =>
          (!level || rank(e.level) >= rank(level)) &&
          (!source || e.source === source) &&
          (!ql || `${e.message} ${e.target} ${JSON.stringify(e.fields)}`.toLowerCase().includes(ql)),
      )
      .slice(-800)
      .reverse();
  }, [entries, level, source, q]);
  const counts = useMemo(() => entries.reduce<Record<string, number>>((a, e) => ((a[e.level] = (a[e.level] ?? 0) + 1), a), {}), [entries]);

  const buildReport = async () => {
    let server = "";
    try {
      const r = await fetch("/api/debug/report?lines=400");
      server = await r.text();
    } catch (e) {
      server = `# Reporte de Taki\n(No se pudo hablar con el servidor: ${e})\n`;
    }
    const dev = Object.entries(deviceContext())
      .map(([k, v]) => `- ${k}: ${v}`)
      .join("\n");
    const mine = localLogs()
      .slice(-60)
      .map(
        (l) =>
          `${l.ts} ${l.level.toUpperCase()} [${l.source}] ${l.message}${l.stack ? `\n    ${l.stack.split("\n").slice(0, 4).join("\n    ")}` : ""}`,
      )
      .join("\n");
    return `${server}\n## Este navegador (desde donde se copió)\n${dev}\n\n## Logs de este navegador\n\`\`\`\n${mine}\n\`\`\`\n`;
  };

  const copy = async () => {
    setCopied("busy");
    const text = await buildReport();
    log("info", "Reporte copiado desde Debug", { chars: text.length });
    try {
      // En http:// por IP (celulares) el portapapeles moderno no existe.
      if (navigator.clipboard && isSecureContext) {
        await navigator.clipboard.writeText(text);
        return setCopied("ok");
      }
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (ok) return setCopied("ok");
      throw new Error("execCommand falló");
    } catch {
      setManual(text);
      setCopied("manual");
    }
  };

  const download = async () => {
    const text = await buildReport();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    a.download = `taki-reporte-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.md`;
    a.click();
  };

  const s = sys?.system;
  return (
    <main className="dbg">
      <div className="dbg-head">
        <Logo size={28} />
        <h1 style={{ fontSize: 26 }}>Debug</h1>
        <span className="grow" />
        <button className="btn btn-primary" onClick={copy} disabled={copied === "busy"} data-testid="copy-report">
          {copied === "ok" ? "Reporte copiado ✓" : copied === "busy" ? "Armando…" : "Copiar reporte"}
        </button>
        <button className="btn" onClick={download}>
          Descargar .md
        </button>
        <a className="btn btn-ghost" href="/tv">
          TV
        </a>
      </div>
      <p className="soft" style={{ margin: 0 }}>
        Si algo falló, toca «Copiar reporte» y pégalo en el chat con el desarrollador. Incluye sistema, Doctor, sala y los últimos logs.
      </p>
      {conn.state === "down" && (
        <div role="alert" className="card col" style={{ borderColor: "var(--danger)", gap: 6 }}>
          <b style={{ color: "var(--danger)" }}>No hay conexión con el servidor de Taki. Reintentando cada 2 s…</b>
          <span className="soft">Detalle: {conn.reason}</span>
          <span className="muted">
            Revisa que la terminal donde corriste <code>scripts/dev.sh</code> siga abierta y sin errores. Mientras tanto, «Copiar reporte»
            trae los logs de este navegador. Si la página no carga, en la terminal: <code>bash scripts/report.sh</code>.
          </span>
        </div>
      )}
      {conn.state === "checking" && <p className="muted">Conectando con el servidor…</p>}
      {copied === "manual" && (
        <div className="card col">
          <b>Tu navegador no deja copiar solo. Mantén presionado el texto → Seleccionar todo → Copiar.</b>
          <textarea readOnly value={manual} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}

      <section className="card">
        <dl className="dbg-sys">
          {sys?.app && <Item k="Taki" v={`v${sys.app.app_version} · ${sys.app.build_profile} · ${sys.app.git_commit}`} />}
          {s && (
            <>
              <Item k="Sistema" v={`${s.os_name} ${s.os_version} (${s.arch})`} />
              <Item k="CPU" v={`${s.cpu_brand} · ${s.cpu_cores} núcleos · ${Math.round(s.cpu_usage_pct)}%`} />
              <Item k="RAM" v={`${s.memory_used_mb} / ${s.memory_total_mb} MB (Taki ${s.process_memory_mb} MB)`} />
              <Item k="Idioma / zona" v={`${s.locale} · ${s.timezone}`} />
              <Item k="Hora local" v={s.local_time} />
              <Item k="Equipo" v={s.hostname} />
            </>
          )}
          {sys?.app && <Item k="Carpeta de logs" v={sys.app.log_dir} />}
          {doctor && (
            <Item
              k="Doctor"
              v={
                doctor.ready
                  ? "Todo listo"
                  : `Pendiente: ${doctor.checks
                      .filter((c) => c.status === "error")
                      .map((c) => c.title)
                      .join(", ")}`
              }
            />
          )}
        </dl>
      </section>

      <div className="dbg-filters">
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Nivel">
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {l ? `≥ ${l}` : "Todos los niveles"}
            </option>
          ))}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Origen">
          {SOURCES.map((x) => (
            <option key={x} value={x}>
              {x || "Todos los orígenes"}
            </option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en los logs" />
        <label className="live">
          <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> En vivo
        </label>
        <span className="counts">
          <span className="lv-ERROR">{counts.ERROR ?? 0} errores</span>
          <span className="lv-WARN">{counts.WARN ?? 0} avisos</span>
        </span>
      </div>

      <section className="logs" data-testid="logs">
        {shown.map((e) => (
          <div
            className="log"
            key={e.seq}
            onClick={() =>
              setOpen((o) => {
                const n = new Set(o);
                n.has(e.seq) ? n.delete(e.seq) : n.add(e.seq);
                return n;
              })
            }
          >
            <span className="muted" title={e.ts}>
              {e.ts.slice(11, 23)}
            </span>
            <span className={`lv lv-${e.level}`}>{e.level}</span>
            <span className="src">{e.source}</span>
            <span className="msg">
              {e.message}
              {Object.keys(e.fields).length > 0 && (
                <span className="kv">
                  {" "}
                  {Object.entries(e.fields)
                    .filter(([k]) => k !== "context" && k !== "stack")
                    .map(([k, v]) => `${k}=${v.length > 80 ? v.slice(0, 80) + "…" : v}`)
                    .join(" ")}
                </span>
              )}
            </span>
            {open.has(e.seq) && (
              <span className="fields">
                {e.target}
                {"\n"}
                {Object.entries(e.fields)
                  .map(([k, v]) => `${k} = ${v}`)
                  .join("\n")}
              </span>
            )}
          </div>
        ))}
        {shown.length === 0 && <p className="muted">No hay logs con esos filtros.</p>}
      </section>
    </main>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
