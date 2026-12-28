// ¿La página corre en la ventana de la app de escritorio (Tauri)? La app abre
// `/tv?app=1`; se guarda en la pestaña porque al ir a la biblioteca y volver
// («Volver a la TV» abre `/tv` sin nada) se perdería.

const KEY = "taki.app";

export function inDesktopApp(search: string = location.search, store: Pick<Storage, "getItem" | "setItem"> = sessionStorage): boolean {
  if (new URLSearchParams(search).get("app") === "1") store.setItem(KEY, "1");
  return store.getItem(KEY) === "1";
}

/** Dónde dice la app que sigue corriendo cuando se cierra la ventana. */
export function trayPlace(userAgent: string = navigator.userAgent): string {
  return /Mac/i.test(userAgent) ? "en la barra de menú, arriba a la derecha" : "junto al reloj, en la barra de tareas";
}
