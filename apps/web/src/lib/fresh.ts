// La TV puede quedar abierta días. Si la compu se actualizó (hay una web nueva),
// la página se recarga sola cuando no molesta (nadie está cantando).
import { useEffect, useRef } from "react";
import { log } from "./logger";

const EVERY_MS = 20_000;

/** El JS principal que cargó esta página (`/assets/index-HASH.js`); en desarrollo (Vite) no hay. */
export function currentBundle(doc: Document = document): string | null {
  for (const s of doc.querySelectorAll<HTMLScriptElement>("script[type=module][src]")) {
    const p = new URL(s.src, location.href).pathname;
    if (p.startsWith("/assets/")) return p;
  }
  return null;
}

/** El JS principal que pide el HTML que sirve hoy la compu. */
export function bundleIn(html: string): string | null {
  return html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+\.js)"/)?.[1] ?? null;
}

export function useFreshBuild(busy: boolean) {
  const isBusy = useRef(busy);
  isBusy.current = busy;
  useEffect(() => {
    const mine = currentBundle();
    if (!mine) return;
    const id = setInterval(async () => {
      if (isBusy.current) return;
      try {
        const res = await fetch(location.pathname, { cache: "no-store" });
        const now = bundleIn(await res.text());
        if (now && now !== mine) {
          log("info", "Hay una versión nueva de Taki: recargando", { antes: mine, ahora: now });
          location.reload();
        }
      } catch {
        // Sin conexión: el aviso de reconexión ya lo muestra.
      }
    }, EVERY_MS);
    return () => clearInterval(id);
  }, []);
}
