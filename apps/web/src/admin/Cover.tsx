import { useState, type CSSProperties } from "react";
import { themeVars } from "../lib/genre";

/** Portada de la canción (o del grupo). Si no hay, o no carga, va el degradado
 *  del ritmo: es un dato que falta, no un error, así que se ve bonito igual.
 *  Sin ritmo: el tema por defecto (Neón Taki). */
export function Cover({
  src,
  label,
  theme,
  round,
  genre,
  size,
}: {
  src: string | null;
  label: string;
  theme?: string | null;
  round?: boolean;
  genre?: boolean;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  // Con tamaño fijo (las filas), la letra va a escala para no salirse.
  const box = size ? ({ width: size, height: size, fontSize: Math.round(size * 0.48) } as CSSProperties) : {};
  if (src && !genre && !broken)
    return <img className={`cover ${round ? "round" : ""}`} src={src} alt="" style={box} loading="lazy" onError={() => setBroken(true)} />;
  // En la vista de géneros el tema ya viene del contenedor; si no, el de la canción.
  const vars = genre ? {} : (themeVars(theme) as CSSProperties);
  return (
    <span className={`cover blank ${round ? "round" : ""}`} style={{ ...vars, ...box }} aria-hidden="true">
      {label.trim().charAt(0).toUpperCase() || "♪"}
    </span>
  );
}
