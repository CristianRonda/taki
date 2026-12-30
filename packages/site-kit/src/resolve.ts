// Reglas de rutas de Cloudflare Workers con archivos estáticos (html_handling
// "auto-trailing-slash" y not_found_handling "404-page"), en un solo lugar.
//  - `resolvePath` responde «¿esta ruta termina sirviendo un archivo, aunque sea tras una
//    redirección?». Por eso lo usa el revisor de enlaces: un enlace a /manual sirve aunque
//    Cloudflare lo mande a /manual/.
//  - `serve` imita la respuesta exacta de Cloudflare (archivo, redirección 307 o 404) y la
//    usa el servidor de pruebas.

export function resolvePath(urlPath: string, has: (file: string) => boolean): string | null {
  let path: string;
  try {
    path = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.some((p) => p === "..")) return null;
  const rel = parts.join("/");
  const candidates = path.endsWith("/") || rel === "" ? [`${rel ? `${rel}/` : ""}index.html`] : [rel, `${rel}.html`, `${rel}/index.html`];
  return candidates.find(has) ?? null;
}

export type Served = { kind: "file"; file: string } | { kind: "redirect"; location: string } | { kind: "not-found"; file: string | null };

// La consulta se conserva en la redirección; el ancla no llega nunca al servidor.
function splitQuery(urlPath: string): { path: string; query: string } {
  const noHash = urlPath.split("#")[0];
  const i = noHash.indexOf("?");
  return i < 0 ? { path: noHash, query: "" } : { path: noHash.slice(0, i), query: noHash.slice(i) };
}

export function serve(urlPath: string, has: (file: string) => boolean): Served {
  const { path: rawPath, query } = splitQuery(urlPath);
  let path: string;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    return { kind: "not-found", file: has("404.html") ? "404.html" : null };
  }
  const parts = path.split("/").filter(Boolean);
  const rel = parts.join("/");
  const redirect = (to: string): Served => ({
    kind: "redirect",
    location: `${to.split("/").map(encodeURIComponent).join("/")}${query}`,
  });
  const notFound = (): Served => {
    // El 404.html más cercano, subiendo por las carpetas de la ruta.
    // Con «..» no se sube por carpetas: se usa el de la raíz.
    const dirs = parts.includes("..") ? [] : path.endsWith("/") ? parts : parts.slice(0, -1);
    for (let n = dirs.length; n >= 0; n--) {
      const file = [...dirs.slice(0, n), "404.html"].join("/");
      if (has(file)) return { kind: "not-found", file };
    }
    return { kind: "not-found", file: null };
  };
  if (parts.includes("..")) return notFound();

  if (path.endsWith("/") || rel === "") {
    const index = `${rel ? `${rel}/` : ""}index.html`;
    if (has(index)) return { kind: "file", file: index };
    if (rel && has(`${rel}.html`)) return redirect(`/${rel}`);
    return notFound();
  }
  if (has(rel)) {
    if (rel === "index.html" || rel.endsWith("/index.html")) return redirect(`/${rel.slice(0, -"index.html".length)}`);
    if (rel.endsWith(".html")) return redirect(`/${rel.slice(0, -".html".length)}`);
    return { kind: "file", file: rel };
  }
  if (has(`${rel}.html`)) return { kind: "file", file: `${rel}.html` };
  if (has(`${rel}/index.html`)) return redirect(`/${rel}/`);
  return notFound();
}
