// El editor de letra vive aquí, una sola vez en el admin, y no dentro de la
// fila o el panel que lo abre: si no, al sincronizar con el audio la lista se
// recargaba (la canción dejaba de tener problemas), la fila desaparecía y el
// editor se cerraba con ella.
import { useEffect, useState } from "react";
import { LyricsEditor } from "./LyricsEditor";

type Open = { songId: string; title: string; onClose?: (saved: boolean) => void };

let show: ((o: Open | null) => void) | null = null;

/** Abre el editor de letra de una canción. `onClose(saved)`: si cambió la letra. */
export function openLyricsEditor(o: Open) {
  show?.(o);
}

export function LyricsEditorHost() {
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    show = setOpen;
    return () => {
      show = null;
    };
  }, []);
  if (!open) return null;
  return (
    <LyricsEditor
      key={open.songId}
      songId={open.songId}
      title={open.title}
      onClose={(saved) => {
        setOpen(null);
        open.onClose?.(saved);
      }}
    />
  );
}
