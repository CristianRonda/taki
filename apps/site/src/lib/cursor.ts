import { color } from "@taki/design-tokens";

// El cursor de la landing es un micrófono de mano: cabeza con rejilla arriba a la izquierda
// (ahí está el punto que hace clic) y el mango hacia abajo a la derecha. Se arma con los
// colores de los tokens y va como data URI en el CSS, sin archivo aparte.
// 32 px porque los navegadores ignoran cursores más grandes en algunas pantallas.

export const CURSOR_SIZE = 32;
/** El punto que hace clic: el borde de arriba de la rejilla. */
export const CURSOR_HOTSPOT = { x: 8, y: 4 } as const;

export type CursorKind = "default" | "pointer";

export function micSvg(kind: CursorKind): string {
  // Sobre un enlace o un botón, la rejilla se prende con los colores de marca y salen dos
  // ondas de sonido: «está sonando».
  const on = kind === "pointer";
  const head = on ? "url(#g)" : color["ink-soft"];
  const waves = on
    ? `<g fill="none" stroke="${color.gold}" stroke-width="1.7" stroke-linecap="round">` +
      `<path d="M17.2 2.6a9 9 0 0 1 3.1 5.3"/><path d="M19.1.3a12 12 0 0 1 4.1 7.1" opacity=".6"/></g>`
    : "";
  // El micrófono se dibuja de pie (cabeza arriba, mango abajo) y se inclina 35°: así la cabeza
  // queda arriba a la izquierda, donde está el punto de clic.
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CURSOR_SIZE}" height="${CURSOR_SIZE}" viewBox="0 0 32 32">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${color.brand}"/><stop offset="1" stop-color="${color["brand-3"]}"/></linearGradient>` +
    `<pattern id="m" width="2.2" height="2.2" patternUnits="userSpaceOnUse">` +
    `<circle cx="1.1" cy="1.1" r=".55" fill="${color["surface-0"]}" opacity=".45"/></pattern></defs>` +
    `<g transform="rotate(-35 16 16)">` +
    // Mango: más ancho junto a la cabeza y fino en la punta, oscuro con un filo claro.
    `<path d="M12 17.2h8l-1.6 12a2.4 2.4 0 0 1-2.4 2h0a2.4 2.4 0 0 1-2.4-2z" fill="${color["surface-0"]}" stroke="${color.ink}" stroke-width="1.1" stroke-linejoin="round"/>` +
    `<path d="M14.2 19.5h1.4l-.4 9h-.6z" fill="${color.brand}"/>` +
    // Anillo dorado entre la cabeza y el mango.
    `<rect x="11.2" y="14.6" width="9.6" height="3.2" rx="1.2" fill="${color.gold}" stroke="${color["surface-0"]}" stroke-width=".7"/>` +
    // Cabeza: bola con malla de puntos, borde fino y un brillo.
    `<circle cx="16" cy="8" r="7.2" fill="${head}" stroke="${color["surface-0"]}" stroke-width="1"/>` +
    `<circle cx="16" cy="8" r="6.6" fill="url(#m)"/>` +
    `<path d="M10.3 8h11.4M16 2.3v11.4" stroke="${color["surface-0"]}" stroke-width=".6" opacity=".35"/>` +
    `<path d="M11.6 5.6a5 5 0 0 1 3.4-2.6" stroke="${color.ink}" stroke-width="1.4" stroke-linecap="round" fill="none" opacity=".9"/>` +
    `</g>` +
    waves +
    `</svg>`
  );
}

/** El valor de `cursor:` en CSS, con el cursor del sistema de respaldo. */
export function micCursorCss(kind: CursorKind): string {
  const uri = `data:image/svg+xml,${encodeURIComponent(micSvg(kind))}`;
  return `url("${uri}") ${CURSOR_HOTSPOT.x} ${CURSOR_HOTSPOT.y}, ${kind === "pointer" ? "pointer" : "auto"}`;
}
