import { useEffect } from "react";
import { Icon } from "../ui/bits";

const LIBRARY_ICON = "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z";

/**
 * Entrada a la biblioteca (`/admin`) desde la TV. Va en la misma ventana porque la app
 * de escritorio no abre ventanas nuevas; el admin tiene «Volver a la TV» y la sala
 * sigue abierta (se recuerda en la pestaña).
 */
export function AdminLink() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === "a") location.assign("/admin");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return (
    <a className="btn btn-ghost btn-sm tv-admin" href="/admin" data-testid="tv-admin">
      <Icon d={LIBRARY_ICON} size={16} />
      Biblioteca
    </a>
  );
}
