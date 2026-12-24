import type { ClientMsg } from "./generated/ClientMsg";
import type { ClientRole } from "./generated/ClientRole";
import type { ServerMsg } from "./generated/ServerMsg";

export type ClientState = "connecting" | "open" | "closed";

/** Cada cuánto el cliente avisa que sigue ahí (el servidor corta a los 25 s). */
export const PING_MS = 10_000;

type Logger = (level: "debug" | "info" | "warn" | "error", msg: string, ctx?: Record<string, unknown>) => void;

export interface ClientOptions {
  url: string;
  role: ClientRole;
  /** Token guardado del jugador (para volver a entrar tras recargar). */
  getToken?: () => string | null;
  log?: Logger;
  /** Para tests. */
  WebSocketImpl?: typeof WebSocket;
}

/**
 * WebSocket con reconexión automática (espera creciente hasta 5 s) y
 * `hello` en cada conexión, así el celular recupera su lugar solo.
 */
export class TakiClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<(m: ServerMsg) => void>();
  private stateListeners = new Set<(s: ClientState) => void>();
  private retries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private away = false;
  private queue: ClientMsg[] = [];
  state: ClientState = "connecting";

  constructor(private opts: ClientOptions) {}

  connect() {
    this.stopped = false;
    const WS = this.opts.WebSocketImpl ?? WebSocket;
    this.setState("connecting");
    const ws = new WS(this.opts.url);
    this.ws = ws;
    ws.onopen = () => {
      if (this.retries > 0) this.opts.log?.("info", "WebSocket reconectado", { retries: this.retries });
      this.retries = 0;
      this.setState("open");
      this.rawSend({ type: "hello", role: this.opts.role, token: this.opts.getToken?.() ?? null });
      for (const m of this.queue.splice(0)) this.rawSend(m);
      // El servidor corta a quien pasa 25 s callado: un latido cada 10 s.
      this.pingTimer = setInterval(() => this.rawSend({ type: "ping" }), PING_MS);
    };
    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch (e) {
        this.opts.log?.("error", "Mensaje del servidor ilegible", { data: String(ev.data).slice(0, 200) });
        return;
      }
      if (msg.type === "error") this.opts.log?.("warn", `Servidor: ${msg.message}`, { code: msg.code });
      for (const l of this.listeners) l(msg);
    };
    ws.onclose = (ev) => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      if (this.ws !== ws) return; // una conexión vieja que se cerró tarde
      this.setState("closed");
      if (this.stopped || this.away) return;
      const wait = Math.min(5000, 300 * 2 ** this.retries++);
      this.opts.log?.(this.retries > 3 ? "warn" : "info", "WebSocket cerrado; reintentando", {
        code: ev.code,
        wait,
        retries: this.retries,
      });
      this.timer = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => this.opts.log?.("debug", "error de WebSocket");
  }

  /**
   * La página quedó oculta (pantalla apagada, otra app): se suelta la conexión
   * para que la sala no cuente a esta persona mientras no está. `back()` vuelve.
   */
  goAway() {
    if (this.away || this.stopped) return;
    this.away = true;
    if (this.timer) clearTimeout(this.timer);
    this.opts.log?.("info", "La página quedó oculta: se suelta la conexión");
    this.ws?.close();
  }

  back() {
    if (!this.away) return;
    this.away = false;
    this.retries = 0;
    this.opts.log?.("info", "La página volvió: reconectando");
    this.connect();
  }

  close() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close();
  }

  /** Si no hay conexión, el mensaje espera y sale al reconectar. */
  send(m: ClientMsg) {
    if (this.state === "open") this.rawSend(m);
    else if (m.type !== "ping") this.queue.push(m);
  }

  on(fn: (m: ServerMsg) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onState(fn: (s: ClientState) => void) {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  private rawSend(m: ClientMsg) {
    this.ws?.send(JSON.stringify(m));
  }

  private setState(s: ClientState) {
    this.state = s;
    for (const l of this.stateListeners) l(s);
  }
}
