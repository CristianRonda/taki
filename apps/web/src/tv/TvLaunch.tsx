import type { ServerInfo } from "@taki/protocol";
import { useEffect, useState } from "react";
import { errorText, getJson, postJson } from "../lib/api";
import { trayPlace } from "../lib/desktop";
import { log } from "../lib/logger";
import { GenreBackdrop } from "../ui/bits";
import { Logo } from "../ui/common";

// Solo en la app de escritorio, después del Doctor: la TV puede ir en esta ventana,
// en el navegador de la compu o en una TV con navegador (Android TV) por la WiFi.
// Cerrar la ventana no apaga Taki: queda en la bandeja del sistema.

function useTvUrl() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    getJson<ServerInfo>("/api/info")
      .then((i) => setUrl(i.tvUrl))
      .catch(() => {});
  }, []);
  return url;
}

/** Pide al servidor que abra la TV en el navegador de esta compu. */
async function openBrowser(): Promise<string | null> {
  try {
    await postJson("/api/open-tv");
    log("info", "TV: abierta en el navegador");
    return null;
  } catch (e) {
    return errorText(e);
  }
}

function TvOnNetwork({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <section className="launch-net">
      <span className="eyebrow">¿Tu TV tiene navegador? Android TV, Smart TV…</span>
      <p className="soft">Ábrelo y entra a esta dirección. Sin cables: la TV solo tiene que estar en la misma WiFi.</p>
      <code className="launch-url" data-testid="launch-tv-url">
        {url.replace(/^http:\/\//, "")}
      </code>
    </section>
  );
}

export function TvLaunch({ onHere, onBrowser }: { onHere: () => void; onBrowser: () => void }) {
  const url = useTvUrl();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Enter" && !busy && onHere();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onHere, busy]);
  const browser = async () => {
    setBusy(true);
    setErr(null);
    const e = await openBrowser();
    setBusy(false);
    if (e) setErr(e);
    else onBrowser();
  };
  return (
    <main className="tv launch" data-testid="launch">
      <GenreBackdrop genre="neon" />
      <div className="launch-body">
        <Logo size={44} />
        <h1 className="tv-hero">¿Dónde va la TV?</h1>
        <div className="launch-picks">
          <button type="button" className="launch-pick" onClick={onHere} data-testid="launch-here">
            <span className="launch-ic" aria-hidden="true">
              <WindowIcon />
            </span>
            <b>Aquí, en esta ventana</b>
            <span className="soft">Conecta la compu a la TV con un cable HDMI o compártela por AirPlay.</span>
            <span className="launch-go">Seguir aquí</span>
          </button>
          <button type="button" className="launch-pick" onClick={browser} disabled={busy} data-testid="launch-browser">
            <span className="launch-ic" aria-hidden="true">
              <GlobeIcon />
            </span>
            <b>En el navegador</b>
            <span className="soft">Chrome, Safari o Edge, en pantalla completa. Puedes cerrar esta ventana.</span>
            <span className="launch-go">{busy ? "Abriendo…" : "Abrir en el navegador"}</span>
          </button>
        </div>
        {err && (
          <p role="alert" className="launch-err">
            {err}
          </p>
        )}
        <TvOnNetwork url={url} />
        <p className="tv-hint">Si cierras esta ventana, Taki sigue corriendo {trayPlace()}.</p>
      </div>
    </main>
  );
}

/** La ventana mientras la TV corre en el navegador: Taki sigue vivo aquí. */
export function TvRunning({ onHere }: { onHere: () => void }) {
  const url = useTvUrl();
  const [err, setErr] = useState<string | null>(null);
  return (
    <main className="tv launch running" data-testid="running">
      <GenreBackdrop genre="neon" />
      <div className="launch-body">
        <div className="run-logo" aria-hidden="true">
          <i />
          <i />
          <i />
          <Logo size={96} />
        </div>
        <div className="run-eq" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} style={{ animationDelay: `${i * -0.17}s` }} />
          ))}
        </div>
        <h1 className="tv-title">Taki está corriendo</h1>
        <p className="soft run-sub">La TV está en el navegador. Los celulares entran con el código de la pantalla.</p>
        <div className="row" style={{ gap: 12, justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={async () => setErr(await openBrowser())} data-testid="running-browser">
            Abrir el navegador otra vez
          </button>
          <button type="button" className="btn" onClick={onHere} data-testid="running-here">
            Mejor aquí, en esta ventana
          </button>
        </div>
        {err && (
          <p role="alert" className="launch-err">
            {err}
          </p>
        )}
        <TvOnNetwork url={url} />
        <p className="tv-hint">Puedes cerrar esta ventana: Taki sigue corriendo {trayPlace()}.</p>
      </div>
    </main>
  );
}

function WindowIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}
