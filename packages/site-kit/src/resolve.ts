// Qué archivo de dist-site/ sirve una ruta, con las mismas reglas que usa Cloudflare
// para archivos estáticos: /x/ → x/index.html, /x → x.html o x/index.html.
// Lo usan el revisor de enlaces y el servidor de pruebas, para que coincidan.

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
