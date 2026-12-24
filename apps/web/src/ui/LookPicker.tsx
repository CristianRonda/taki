// Elegir cómo te ves: color (los 12 de Taki o uno propio) y personaje. Se usa
// al entrar a la sala y al cambiar el avatar después.
import { playerColors } from "@taki/design-tokens";
import type { Character } from "@taki/protocol";
import { useState } from "react";
import { CHARACTERS, CharacterArt } from "./characters";

/** Un color vivo a partir del tono (0–359): siempre se ve sobre el fondo oscuro. */
export function hueColor(h: number): string {
  const s = 1;
  const l = 0.66;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`.toUpperCase();
}

/** El arcoíris de los colores que se pueden elegir (para pintar el selector). */
const STOPS = Array.from({ length: 13 }, (_, i) => hueColor(i * 30)).join(", ");
const SPECTRUM = {
  "--spectrum-conic": `conic-gradient(from 0deg, ${STOPS})`,
  "--spectrum-line": `linear-gradient(90deg, ${STOPS})`,
} as React.CSSProperties;

/** El tono (0–359) de un color `#RRGGBB`. */
function hueOf(c: string): number {
  const n = parseInt(c.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

/** El primer color libre: uno de los 12 o, si están todos, uno propio. */
export function freeColor(taken: Set<string>): string {
  const p = playerColors.find((c) => !taken.has(c));
  if (p) return p;
  for (let h = 15; h < 360; h += 23) {
    const c = hueColor(h);
    if (!taken.has(c)) return c;
  }
  return playerColors[0];
}

export function ColorPicker({ value, onChange, taken }: { value: string; onChange: (c: string) => void; taken: Set<string> }) {
  const own = !playerColors.some((c) => c === value.toUpperCase());
  const [open, setOpen] = useState(own);
  const [hue, setHue] = useState(() => (own ? hueOf(value) : 200));
  return (
    <div className="col" style={{ gap: 10, ...SPECTRUM }}>
      <div className="colors" role="radiogroup" aria-label="Color">
        {playerColors.map((c) => (
          <button
            type="button"
            key={c}
            role="radio"
            aria-checked={value.toUpperCase() === c}
            aria-label={c}
            className="color"
            disabled={taken.has(c)}
            style={{ background: c, color: c }}
            onClick={() => {
              setOpen(false);
              onChange(c);
            }}
          />
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={own}
          aria-label="Otro color"
          title="Otro color"
          className="color color-own"
          style={own ? { background: value, color: value } : undefined}
          onClick={() => {
            setOpen(true);
            const c = hueColor(hue);
            if (!taken.has(c)) onChange(c);
          }}
          data-testid="color-own"
        />
      </div>
      {open && (
        <label className="col hue-pick" style={{ gap: 6 }}>
          <span className="muted" style={{ fontSize: 13 }}>
            Mueve para elegir tu propio color
          </span>
          <input
            type="range"
            min={0}
            max={359}
            value={hue}
            aria-label="Tono de tu color"
            className="hue-range"
            onChange={(e) => {
              const h = Number(e.target.value);
              setHue(h);
              const c = hueColor(h);
              if (!taken.has(c)) onChange(c);
            }}
            data-testid="hue-range"
          />
        </label>
      )}
    </div>
  );
}

export function CharacterPicker({ value, onChange, color }: { value: Character; onChange: (c: Character) => void; color: string }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="chars" role="radiogroup" aria-label="Personaje">
        {CHARACTERS.map((c) => (
          <button
            type="button"
            key={c.id}
            role="radio"
            aria-checked={value === c.id}
            className="char"
            style={{ "--c": color } as React.CSSProperties}
            onClick={() => onChange(c.id)}
            data-testid={`char-${c.id}`}
          >
            <CharacterArt kind={c.id} color={color} size={120} bust />
            <b>{c.name}</b>
          </button>
        ))}
      </div>
      <span className="muted" style={{ fontSize: 13 }}>
        {CHARACTERS.find((c) => c.id === value)?.trait}
      </span>
    </div>
  );
}
