// Los cuatro personajes de Taki en 2D (para el celular y las listas de la TV),
// del color de cada jugador. Mismas formas que los de 3D: cabeza grande, cuerpo
// delgado y un rasgo propio. En tamaño grande llevan textura de peluche.
import type { Character } from "@taki/protocol";
import { color as tok } from "@taki/design-tokens";
import { useId } from "react";

export const CHARACTERS: { id: Character; name: string; trait: string }[] = [
  { id: "oso", name: "Oso", trait: "Con sus anteojos de oso andino" },
  { id: "alpaca", name: "Alpaca", trait: "Cuello largo y copete de lana" },
  { id: "monstruo", name: "Monstruo", trait: "Un ojo más grande que el otro" },
  { id: "zorro", name: "Zorro", trait: "Orejas en punta y cola enorme" },
];

const CREAM = "var(--avatar-cream)";
const INK = "var(--avatar-ink)";
const GEAR = "var(--avatar-gear)";

/** Mezcla dos colores #RRGGBB (los de jugador vienen así). */
export function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const x = p(a);
  const y = p(b);
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i] - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const limb = (x1: number, y1: number, x2: number, y2: number, w: number, c: string) =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
const eye = (x: number, y: number, r: number, iris: string, dx = 0) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--avatar-eye)"/><circle cx="${x + dx}" cy="${y + r * 0.1}" r="${r * 0.62}" fill="${iris}"/><circle cx="${x + dx}" cy="${y + r * 0.1}" r="${r * 0.32}" fill="${INK}"/><circle cx="${x + dx + r * 0.25}" cy="${y - r * 0.2}" r="${r * 0.2}" fill="var(--avatar-eye)"/>`;
const blush = (x: number, y: number) => `<ellipse cx="${x}" cy="${y}" rx="9" ry="5" fill="var(--avatar-blush)" opacity=".55"/>`;
const mouth = (x: number, y: number, w: number, h: number) =>
  `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="var(--avatar-mouth)"/><ellipse cx="${x}" cy="${y + h * 0.45}" rx="${w * 0.55}" ry="${h * 0.45}" fill="var(--avatar-tongue)"/>`;
const mic = (x: number, y: number, hx: number, hy: number) =>
  `${limb(x, y, hx, hy, 6, GEAR)}<circle cx="${x}" cy="${y}" r="9" fill="var(--avatar-mic)"/>`;
const phones = (cx: number, cy: number, r: number, c: string) =>
  `<path d="M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}" stroke="${GEAR}" stroke-width="8" fill="none" stroke-linecap="round"/>` +
  [-1, 1]
    .map(
      (s) =>
        `<rect x="${cx + s * r - 11}" y="${cy - 19}" width="22" height="38" rx="10" fill="${GEAR}"/><ellipse cx="${cx + s * (r + 6)}" cy="${cy}" rx="4" ry="15" fill="none" stroke="${c}" stroke-width="3.5"/>`,
    )
    .join("");

type Draw = (g: string, c: string, f: { fur: string; shag: string }) => string;
const ART: Record<Character, { crop: string; draw: Draw }> = {
  oso: {
    crop: "34 26 172 172",
    draw: (g, c, f) => `
      <g ${f.fur}>
        ${limb(106, 258, 104, 290, 18, g)}${limb(134, 258, 136, 290, 18, g)}
        <path d="M96 180C82 198 80 248 94 266L146 266C160 248 158 198 144 180Z" fill="${g}"/>
        <ellipse cx="120" cy="228" rx="20" ry="26" fill="${CREAM}"/>
        ${limb(96, 196, 74, 236, 15, g)}
        <circle cx="72" cy="58" r="21" fill="${g}"/><circle cx="168" cy="58" r="21" fill="${g}"/>
        <circle cx="72" cy="58" r="10" fill="${CREAM}"/><circle cx="168" cy="58" r="10" fill="${CREAM}"/>
        <circle cx="120" cy="112" r="64" fill="${g}"/>
        <ellipse cx="97" cy="116" rx="17" ry="19" fill="${CREAM}"/><ellipse cx="143" cy="116" rx="17" ry="19" fill="${CREAM}"/>
        <ellipse cx="120" cy="146" rx="24" ry="17" fill="${CREAM}"/>
        ${limb(146, 196, 150, 168, 15, g)}
      </g>
      ${eye(98, 118, 9, "var(--avatar-iris-oso)", 1.5)}${eye(142, 118, 9, "var(--avatar-iris-oso)", -1.5)}${blush(80, 140)}${blush(160, 140)}
      <ellipse cx="120" cy="138" rx="8" ry="5.5" fill="var(--avatar-thread)"/>${mouth(120, 151, 7, 5)}
      <ellipse cx="104" cy="292" rx="13" ry="6" fill="${CREAM}"/><ellipse cx="136" cy="292" rx="13" ry="6" fill="${CREAM}"/>
      ${phones(120, 108, 70, c)}${mic(140, 156, 150, 172)}`,
  },
  alpaca: {
    crop: "62 34 116 116",
    draw: (g, c, f) => {
      const w = mix(c, tok["avatar-cream"], 0.55);
      return `
      <g ${f.fur}>
        ${limb(110, 236, 108, 290, 13, g)}${limb(130, 236, 132, 290, 13, g)}
        ${limb(120, 210, 120, 124, 30, w)}
        <ellipse cx="120" cy="222" rx="33" ry="32" fill="${w}"/>
        <ellipse cx="96" cy="58" rx="7" ry="20" fill="${g}" transform="rotate(-22 96 58)"/><ellipse cx="144" cy="58" rx="7" ry="20" fill="${g}" transform="rotate(22 144 58)"/>
        <ellipse cx="120" cy="100" rx="33" ry="35" fill="${g}"/>
        <ellipse cx="120" cy="121" rx="17" ry="13" fill="${CREAM}"/>
      </g>
      <g ${f.shag}><circle cx="120" cy="66" r="19" fill="${w}"/><circle cx="103" cy="73" r="13" fill="${w}"/><circle cx="137" cy="73" r="13" fill="${w}"/></g>
      ${eye(107, 101, 7.5, "var(--avatar-iris-alpaca)", 1)}${eye(133, 101, 7.5, "var(--avatar-iris-alpaca)", -1)}
      <path d="M99 95l-4-4M100 92l-2-5M140 92l2-5M141 95l4-4" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>
      ${blush(95, 115)}${blush(145, 115)}
      <circle cx="115" cy="116" r="1.8" fill="${INK}"/><circle cx="125" cy="116" r="1.8" fill="${INK}"/>${mouth(120, 126, 5, 3.5)}
      <ellipse cx="108" cy="292" rx="8" ry="4.5" fill="${GEAR}"/><ellipse cx="132" cy="292" rx="8" ry="4.5" fill="${GEAR}"/>
      <g ${f.fur}>${limb(98, 204, 80, 236, 13, w)}<path d="M140 204Q156 180 148 150" stroke="${w}" stroke-width="13" stroke-linecap="round" fill="none"/></g>
      ${phones(120, 100, 39, c)}${mic(140, 132, 147, 150)}`;
    },
  },
  monstruo: {
    crop: "44 40 152 152",
    draw: (g, c, f) => `
      <g ${f.shag}>
        ${limb(108, 244, 106, 286, 11, g)}${limb(132, 244, 134, 286, 11, g)}
        <path d="M120 58C162 58 170 106 166 166C163 218 150 250 120 250C90 250 77 218 74 166C70 106 78 58 120 58Z" fill="${g}"/>
        ${limb(78, 160, 58, 238, 11, g)}
      </g>
      ${limb(94, 66, 86, 44, 9, CREAM)}${limb(146, 66, 154, 44, 9, CREAM)}
      ${eye(102, 106, 15, "var(--avatar-iris-monstruo)", 2)}${eye(140, 100, 20, "var(--avatar-iris-monstruo)", -3)}
      ${mouth(120, 156, 26, 17)}
      <ellipse cx="104" cy="290" rx="15" ry="7" fill="${mix(c, "#000000", 0.55)}"/><ellipse cx="136" cy="290" rx="15" ry="7" fill="${mix(c, "#000000", 0.55)}"/>
      <g ${f.shag}>${limb(162, 160, 156, 140, 11, g)}</g>
      ${phones(120, 122, 52, c)}${mic(146, 146, 156, 140)}`,
  },
  zorro: {
    crop: "40 22 160 160",
    draw: (g, c, f) => `
      <g ${f.fur}>
        <path d="M146 246C204 254 214 170 182 156C168 150 162 168 172 176C190 192 176 232 146 228Z" fill="${g}"/>
        <path d="M182 156C168 150 162 168 172 176C178 168 188 166 182 156Z" fill="${CREAM}"/>
        ${limb(110, 248, 108, 290, 13, "var(--avatar-fur-dark)")}${limb(130, 248, 132, 290, 13, "var(--avatar-fur-dark)")}
        <path d="M100 176C90 194 90 240 102 254L138 254C150 240 150 194 140 176Z" fill="${g}"/>
        <ellipse cx="120" cy="220" rx="14" ry="22" fill="${CREAM}"/>
        ${limb(100, 190, 80, 226, 11, g)}
        <path d="M74 86L80 26L114 70Z" fill="${g}"/><path d="M166 86L160 26L126 70Z" fill="${g}"/>
        <path d="M82 76L85 42L104 68Z" fill="${CREAM}"/><path d="M158 76L155 42L136 68Z" fill="${CREAM}"/>
        <path d="M120 164C88 164 66 140 66 110C66 82 90 64 120 64C150 64 174 82 174 110C174 140 152 164 120 164Z" fill="${g}"/>
        <path d="M120 164C100 164 82 152 78 130C92 128 104 120 120 120C136 120 148 128 162 130C158 152 140 164 120 164Z" fill="${CREAM}"/>
        ${limb(140, 190, 146, 162, 11, g)}
      </g>
      ${eye(102, 110, 9, "var(--avatar-iris-zorro)", 1.5)}${eye(138, 110, 9, "var(--avatar-iris-zorro)", -1.5)}
      <ellipse cx="120" cy="134" rx="7" ry="5" fill="${INK}"/>${mouth(120, 147, 6, 4)}
      ${phones(120, 106, 56, c)}${mic(138, 152, 146, 166)}`,
  },
};

/**
 * Personaje dibujado. `bust` recorta a la cara (para listas y avatares chicos).
 * Con `size` ≥ 96 lleva textura de peluche (filtros SVG).
 */
export function CharacterArt({
  kind = "oso",
  color,
  size = 160,
  bust = false,
  className,
}: {
  kind?: Character | null;
  color: string;
  size?: number;
  bust?: boolean;
  className?: string;
}) {
  const k: Character = kind && ART[kind] ? kind : "oso";
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const rich = size >= 96;
  const g = `url(#g${id})`;
  const filters = rich
    ? `<filter id="f${id}" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>
       <filter id="s${id}" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="5" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="11" xChannelSelector="R" yChannelSelector="G"/></filter>`
    : "";
  const f = rich ? { fur: `filter="url(#f${id})"`, shag: `filter="url(#s${id})"` } : { fur: "", shag: "" };
  const defs = `<defs><radialGradient id="g${id}" gradientUnits="userSpaceOnUse" cx="100" cy="80" r="230"><stop offset="0" stop-color="${mix(color, "#ffffff", 0.35)}"/><stop offset=".55" stop-color="${color}"/><stop offset="1" stop-color="${mix(color, "#000000", 0.38)}"/></radialGradient>${filters}</defs>`;
  const name = CHARACTERS.find((c) => c.id === k)?.name ?? "";
  return (
    <svg
      className={className}
      viewBox={bust ? ART[k].crop : "0 0 240 320"}
      width={size}
      height={bust ? size : (size * 320) / 240}
      role="img"
      aria-label={name}
      dangerouslySetInnerHTML={{ __html: defs + ART[k].draw(g, color, f) }}
    />
  );
}
