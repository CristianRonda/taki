import { Component, useEffect, useState, type ReactNode } from "react";
import type { ClientState } from "@taki/protocol";
import { log } from "../lib/logger";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo" style={{ fontSize: size }}>
      tak<b>i</b>
    </span>
  );
}

export function ConnBadge({ state }: { state: ClientState }) {
  // Solo se muestra si la conexión se cae más de un segundo.
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (state === "open") return setShow(false);
    const t = setTimeout(() => setShow(true), 1000);
    return () => clearTimeout(t);
  }, [state]);
  return show ? (
    <div className="conn" role="status">
      Reconectando…
    </div>
  ) : null;
}

/** Mensaje temporal. Cambiar `msg.at` lo vuelve a mostrar. */
export function Toast({ msg, kind = "info" }: { msg: { message: string; at: number } | null; kind?: "info" | "err" }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!msg) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 3500);
    return () => clearTimeout(t);
  }, [msg?.at]);
  if (!msg || !visible) return null;
  return (
    <div className={`toast ${kind === "err" ? "err" : ""}`} role={kind === "err" ? "alert" : "status"}>
      {msg.message}
    </div>
  );
}

/** Si algo explota al dibujar, se registra y se muestra cómo reportarlo. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    log("error", `La pantalla falló: ${error.message}`, { componentStack: info.componentStack }, error.stack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash col">
        <h2>Ups, algo falló en esta pantalla</h2>
        <p className="soft">Ya quedó registrado. Recarga para seguir; si vuelve a pasar, abre Debug y copia el reporte.</p>
        <pre>{this.state.error.message}</pre>
        <div className="row">
          <button className="btn btn-primary" onClick={() => location.reload()}>
            Recargar
          </button>
          <a className="btn" href="/debug">
            Abrir Debug
          </a>
        </div>
      </div>
    );
  }
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
