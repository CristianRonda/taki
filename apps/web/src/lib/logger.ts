// Logger del navegador. Todo lo que pasa en la TV o el celular llega al
// servidor (POST /api/logs) y aparece en la pantalla de Debug y en el reporte.
// Captura también errores sin manejar y promesas rechazadas.

type Level = "debug" | "info" | "warn" | "error";
export type ClientLogEntry = {
  source: string;
  level: Level;
  message: string;
  ts: string;
  stack?: string;
  context: Record<string, unknown>;
};

const MAX_LOCAL = 300;
const local: ClientLogEntry[] = [];
let pending: ClientLogEntry[] = [];
let source = "web";
let extra: Record<string, unknown> = {};
let timer: ReturnType<typeof setTimeout> | null = null;

/** Datos del dispositivo que acompañan cada log de error. */
export function deviceContext(): Record<string, unknown> {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string } };
  return {
    url: location.href,
    userAgent: n.userAgent,
    language: n.language,
    languages: n.languages?.join(","),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    localTime: new Date().toString(),
    screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    viewport: `${innerWidth}x${innerHeight}`,
    cores: n.hardwareConcurrency,
    memoryGb: n.deviceMemory,
    network: n.connection?.effectiveType,
    online: n.onLine,
    visibility: document.visibilityState,
    secureContext: isSecureContext,
  };
}

export function initLogger(src: string) {
  source = src;
  window.addEventListener("error", (e) => {
    log("error", e.message || "Error sin mensaje", { file: e.filename, line: e.lineno, col: e.colno }, e.error?.stack);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    log("error", `Promesa rechazada: ${r?.message ?? String(r)}`, {}, r?.stack);
  });
  window.addEventListener("pagehide", flushBeacon);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushBeacon());
  log("info", `${src} abierta`, deviceContext());
}

/** Datos que se agregan a todos los logs (ej. jugador actual). */
export function setLogContext(ctx: Record<string, unknown>) {
  extra = { ...extra, ...ctx };
}

export function log(level: Level, message: string, context: Record<string, unknown> = {}, stack?: string) {
  const ctx = level === "error" ? { ...deviceContext(), ...extra, ...context } : { ...extra, ...context };
  const e: ClientLogEntry = { source, level, message, ts: new Date().toISOString(), stack, context: ctx };
  local.push(e);
  if (local.length > MAX_LOCAL) local.shift();
  const c = level === "debug" ? console.debug : level === "info" ? console.info : level === "warn" ? console.warn : console.error;
  c(`[taki:${source}] ${message}`, context);
  if (level === "debug" && !import.meta.env.DEV) return;
  pending.push(e);
  if (level === "error") flush();
  else if (!timer) timer = setTimeout(flush, 2000);
}

export function localLogs() {
  return [...local];
}

async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!pending.length) return;
  const batch = pending.splice(0, 100);
  try {
    const r = await fetch("/api/logs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(batch) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } catch {
    // Sin servidor: se reintenta luego, sin perder más de 300.
    pending = [...batch, ...pending].slice(-MAX_LOCAL);
    timer = setTimeout(flush, 5000);
  }
}

function flushBeacon() {
  if (!pending.length) return;
  const ok = navigator.sendBeacon?.("/api/logs", new Blob([JSON.stringify(pending)], { type: "application/json" }));
  if (ok) pending = [];
}
