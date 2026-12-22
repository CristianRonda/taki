import type { Character } from "@taki/protocol";
import type { CSSProperties } from "react";
import { themeOf, themeVars } from "../lib/genre";
import { CharacterArt } from "./characters";

/** El personaje del jugador en un círculo de vidrio con su color (o su inicial, si no hay personaje). */
export function Avatar({
  name,
  color,
  size = 40,
  glow = false,
  character,
}: {
  name: string;
  color?: string;
  size?: number;
  glow?: boolean;
  character?: Character | null;
}) {
  if (character && color?.startsWith("#"))
    return (
      <span
        className="avatar avatar-art"
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          background: `${color}33`,
          borderColor: color,
          boxShadow: glow ? `0 0 ${size / 2}px ${color}` : undefined,
        }}
      >
        <CharacterArt kind={character} color={color} size={size} bust />
      </span>
    );
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: color,
        boxShadow: glow ? `0 0 ${size / 2}px ${color}` : undefined,
      }}
    >
      {name.trim()[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

const STAR = "M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z";

export function Star({ on, size = 24, hidden = false }: { on: boolean; size?: number; hidden?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={`star ${on ? "on" : ""} ${hidden ? "hid" : ""}`}>
      <path d={STAR} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

export function Stars({ n, size = 22, hidden = false, label }: { n: number; size?: number; hidden?: boolean; label?: string }) {
  return (
    <span className="stars" role="img" aria-label={label ?? (hidden ? "Voto oculto" : `${n} de 5 estrellas`)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} on={!hidden && i <= Math.round(n)} size={size} hidden={hidden} />
      ))}
    </span>
  );
}

export function Icon({ d, size = 22, color = "currentColor", width = 2.2 }: { d: string; size?: number; color?: string; width?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export const CROWN = "M3 8l4 4 5-7 5 7 4-4-2 11H5z";

/** Fondo animado del tema de género (formas del sistema visual «Cada género tiene su propia noche»). */
export function GenreBackdrop({ genre, paused = false }: { genre: string | null | undefined; paused?: boolean }) {
  const t = themeOf(genre);
  const shapes = Array.from({ length: t.motion === "eq" ? 10 : 6 }, (_, i) => i);
  return (
    <div
      className={`gbg m-${t.motion} ${paused ? "paused" : ""}`}
      aria-hidden="true"
      data-theme={t.id}
      style={themeVars(genre) as CSSProperties}
    >
      {shapes.map((i) => (
        <i key={i} style={{ "--i": i } as CSSProperties} />
      ))}
    </div>
  );
}
