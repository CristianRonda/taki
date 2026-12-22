// Marca en <body> que hay un modal abierto (`body.modal-open`): lo de atrás
// queda quieto (ver glass.css). Una clase y no `body:has(.sheet-bg)`: con :has
// Chrome volvía a revisar toda la página con cada cambio y la TV se ponía lenta.
import { useEffect } from "react";

let open = 0;

export function useModalOpen() {
  useEffect(() => {
    open++;
    document.body.classList.add("modal-open");
    return () => {
      open = Math.max(0, open - 1);
      if (open === 0) document.body.classList.remove("modal-open");
    };
  }, []);
}
