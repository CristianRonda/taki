import { log } from "./logger";

/** Error de la API: `message` es el texto amable que mandó el servidor (o el HTTP crudo). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    let msg = "";
    try {
      msg = (JSON.parse(body) as { error?: string }).error ?? "";
    } catch {
      /* no era JSON */
    }
    super(msg || `HTTP ${status}: ${body.slice(0, 200)}`);
  }
}

/** El texto para mostrar de un error cualquiera. */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const t = performance.now();
  try {
    const r = await fetch(url, init);
    if (!r.ok) {
      const body = await r.text();
      throw new ApiError(r.status, body);
    }
    return (await r.json()) as T;
  } catch (e) {
    log("warn", `Falló ${init?.method ?? "GET"} ${url}`, { error: String(e), ms: Math.round(performance.now() - t) });
    throw e;
  }
}

export const postJson = <T>(url: string, body?: unknown) =>
  getJson<T>(
    url,
    body === undefined
      ? { method: "POST" }
      : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
