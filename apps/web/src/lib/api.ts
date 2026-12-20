import { log } from "./logger";

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const t = performance.now();
  try {
    const r = await fetch(url, init);
    if (!r.ok) {
      const body = await r.text();
      throw new Error(`HTTP ${r.status}: ${body.slice(0, 200)}`);
    }
    return (await r.json()) as T;
  } catch (e) {
    log("warn", `Falló ${init?.method ?? "GET"} ${url}`, { error: String(e), ms: Math.round(performance.now() - t) });
    throw e;
  }
}

export const postJson = <T>(url: string) => getJson<T>(url, { method: "POST" });
