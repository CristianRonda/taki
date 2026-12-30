// El celular de «Cómo funciona»: un teléfono grande y moderno (proporción de uno de 6,9″, unos
// 9:19,5), de marco fino y canto metálico. Las medidas viven aquí, en fracciones del ancho del
// aparato, porque lo dibujan dos: el de CSS (Story.astro las pasa a variables) y el de Three.js
// (story3d.ts). Lo que va encima del clip (la isla, la barra de estado y la del navegador) es
// una lista de figuras que se vuelve SVG en el CSS y se pinta en un canvas en la 3D.
import { color } from "@taki/design-tokens";
import { CLIPS } from "./clips";

type Token = keyof typeof color;

// Un color de los tokens: `a`, mezclado con `b` en la parte `t` (en sRGB, como color-mix) y con
// transparencia `alpha`.
export interface Paint {
  a: Token;
  b?: Token;
  t?: number;
  alpha?: number;
}

export type Figure =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r: number; fill: Paint }
  // Un degradado vertical de `from` (arriba) a `to` (abajo).
  | { kind: "fade"; x: number; y: number; w: number; h: number; from: Paint; to: Paint }
  | { kind: "text"; x: number; y: number; size: number; weight: number; anchor: "start" | "middle" | "end"; fill: Paint; text: string };

const CLIP_ASPECT = CLIPS.phoneJoin.height / CLIPS.phoneJoin.width;

// Cuerpo, en fracciones del ancho del aparato.
const ASPECT = 2.08;
const EDGE = 0.014;
const BEZEL = 0.024;
const RADIUS = 0.15;
const INSET = EDGE + BEZEL;
const SCREEN_W = 1 - INSET * 2;
const SCREEN_H = ASPECT - INSET * 2;

// Pantalla, en fracciones de su ancho. El clip (406×682) es más ancho que la pantalla: se agranda
// apenas (se pierden 2,5 % por lado, que es margen del clip) y baja hasta debajo de la isla, para
// que no tape el encabezado. Arriba queda la barra de estado y abajo la del navegador, como en
// el celular de un invitado que entró con el QR.
const CLIP_SCALE = 1.05;
const CLIP_TOP = 0.115;
const SH = SCREEN_H / SCREEN_W;
const CLIP_H = CLIP_SCALE * CLIP_ASPECT;
const CLIP_BOTTOM = CLIP_TOP + CLIP_H;
// El tono de arriba de los clips (la atmósfera rosada de Taki), para que la barra de estado
// siga al clip sin una raya.
const BAND: Paint = { a: "surface-0", b: "brand", t: 0.14 };
const NIGHT: Paint = { a: "surface-0" };

export const PHONE_LOOK = {
  aspect: ASPECT,
  edge: EDGE,
  bezel: BEZEL,
  radius: RADIUS,
  inset: INSET,
  screen: { w: SCREEN_W, h: SCREEN_H, r: RADIUS - INSET },
  // El clip, en fracciones del ancho de la pantalla, desde su esquina de arriba a la izquierda.
  clip: { x: -(CLIP_SCALE - 1) / 2, y: CLIP_TOP, w: CLIP_SCALE, h: CLIP_H },
  // Botones de los costados, en fracciones del alto desde arriba: acción y volumen a la
  // izquierda; encendido y el de la cámara a la derecha. Sobresalen `depth` del ancho.
  buttons: {
    depth: 0.011,
    left: [
      [0.165, 0.2],
      [0.235, 0.3],
      [0.32, 0.385],
    ],
    right: [
      [0.255, 0.355],
      [0.53, 0.585],
    ],
  },
} as const;

// Lo que va encima del clip, en un cuadro de 1 de ancho por `SH` de alto (la pantalla).
export const SCREEN_ASPECT = SH;
export function screenFigures(): Figure[] {
  const island = { w: 0.3, h: 0.088, y: 0.024 };
  const midY = island.y + island.h / 2;
  const ink = (alpha = 1): Paint => ({ a: "ink", alpha });
  const bars = [0.42, 0.6, 0.8, 1].map((k, i): Figure => {
    const h = 0.03 * k;
    return { kind: "rect", x: 0.7 + i * 0.016, y: midY + 0.015 - h, w: 0.011, h, r: 0.003, fill: ink(i < 3 ? 1 : 0.4) };
  });
  const pill = { w: 0.78, h: 0.115, y: CLIP_BOTTOM + 0.05 };
  return [
    // Arriba la barra de estado sale del tono del clip; abajo el clip se apaga en la noche.
    { kind: "rect", x: 0, y: 0, w: 1, h: CLIP_TOP, r: 0, fill: BAND },
    { kind: "fade", x: 0, y: CLIP_TOP - 0.001, w: 1, h: 0.05, from: BAND, to: { ...BAND, alpha: 0 } },
    { kind: "fade", x: 0, y: CLIP_BOTTOM - 0.06, w: 1, h: 0.061, from: { ...NIGHT, alpha: 0 }, to: NIGHT },
    { kind: "rect", x: 0, y: CLIP_BOTTOM, w: 1, h: SH - CLIP_BOTTOM, r: 0, fill: NIGHT },
    { kind: "rect", x: 0.5 - island.w / 2, y: island.y, w: island.w, h: island.h, r: island.h / 2, fill: NIGHT },
    { kind: "text", x: 0.175, y: midY + 0.019, size: 0.052, weight: 600, anchor: "middle", fill: ink(), text: "21:30" },
    ...bars,
    { kind: "rect", x: 0.775, y: midY - 0.0145, w: 0.062, h: 0.029, r: 0.009, fill: ink(0.4) },
    { kind: "rect", x: 0.779, y: midY - 0.0105, w: 0.042, h: 0.021, r: 0.006, fill: ink() },
    { kind: "rect", x: 0.84, y: midY - 0.006, w: 0.007, h: 0.012, r: 0.003, fill: ink(0.4) },
    // La barra del navegador, flotando, y la rayita de inicio.
    { kind: "rect", x: 0.5 - pill.w / 2, y: pill.y, w: pill.w, h: pill.h, r: pill.h / 2, fill: { a: "surface-0", b: "ink", t: 0.13 } },
    {
      kind: "text",
      x: 0.5,
      y: pill.y + pill.h / 2 + 0.017,
      size: 0.047,
      weight: 500,
      anchor: "middle",
      fill: ink(0.85),
      text: "192.168.1.20",
    },
    { kind: "rect", x: 0.32, y: SH - 0.05, w: 0.36, h: 0.014, r: 0.007, fill: ink(0.75) },
  ];
}

// Para el CSS: el color como color-mix de las variables de los tokens.
export function cssPaint(p: Paint): string {
  let c = `var(--${p.a})`;
  if (p.b) c = `color-mix(in srgb, ${c}, var(--${p.b}) ${round(p.t! * 100)}%)`;
  if (p.alpha !== undefined && p.alpha < 1) c = `color-mix(in srgb, ${c} ${round(p.alpha * 100)}%, transparent)`;
  return c;
}

// Para el canvas de la 3D: el mismo color en rgba, mezclado en sRGB como color-mix.
export function rgbaPaint(p: Paint): string {
  const a = hexRgb(color[p.a]);
  const b = p.b ? hexRgb(color[p.b]) : a;
  const t = p.b ? p.t! : 0;
  const ch = a.map((v, i) => Math.round(v + (b[i]! - v) * t));
  return `rgba(${ch.join(", ")}, ${p.alpha ?? 1})`;
}

function hexRgb(hex: string): number[] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`El color ${hex} no es #rrggbb`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

// Las figuras como SVG para el celular de CSS, en un viewBox de 1000 de ancho.
export function screenSvg(): string {
  const k = 1000;
  const n = (v: number) => round(v * k);
  const defs: string[] = [];
  const body = screenFigures().map((f, i) => {
    if (f.kind === "rect")
      return `<rect x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}" rx="${n(f.r)}" style="fill:${cssPaint(f.fill)}"/>`;
    if (f.kind === "fade") {
      defs.push(
        `<linearGradient id="phone-fade-${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${cssPaint(f.from)}"/><stop offset="1" style="stop-color:${cssPaint(f.to)}"/></linearGradient>`,
      );
      return `<rect x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}" fill="url(#phone-fade-${i})"/>`;
    }
    return `<text x="${n(f.x)}" y="${n(f.y)}" font-size="${n(f.size)}" font-weight="${f.weight}" text-anchor="${f.anchor}" style="fill:${cssPaint(f.fill)}">${f.text}</text>`;
  });
  return `<svg viewBox="0 0 ${k} ${n(SH)}" preserveAspectRatio="none" aria-hidden="true"><defs>${defs.join("")}</defs>${body.join("")}</svg>`;
}

// Las figuras en un canvas 2D de `width` px de ancho (el alto ya viene en proporción).
export function drawScreen(g: CanvasRenderingContext2D, width: number, font: string): void {
  const k = width;
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  for (const f of screenFigures()) {
    if (f.kind === "text") {
      g.font = `${f.weight} ${f.size * k}px ${font}`;
      g.textAlign = f.anchor === "middle" ? "center" : f.anchor === "end" ? "right" : "left";
      g.textBaseline = "alphabetic";
      g.fillStyle = rgbaPaint(f.fill);
      g.fillText(f.text, f.x * k, f.y * k);
      continue;
    }
    if (f.kind === "fade") {
      const grad = g.createLinearGradient(0, f.y * k, 0, (f.y + f.h) * k);
      grad.addColorStop(0, rgbaPaint(f.from));
      grad.addColorStop(1, rgbaPaint(f.to));
      g.fillStyle = grad;
      g.fillRect(f.x * k, f.y * k, f.w * k, f.h * k);
      continue;
    }
    g.fillStyle = rgbaPaint(f.fill);
    g.beginPath();
    g.roundRect(f.x * k, f.y * k, f.w * k, f.h * k, f.r * k);
    g.fill();
  }
}

// El canto metálico, claro y oscuro en diagonal como un titanio que refleja la sala. Va de la
// esquina de arriba a la izquierda (0) a la de abajo a la derecha (1).
export const TITANIUM: readonly [number, Paint][] = [
  [0, { a: "surface-0", b: "ink-muted", t: 0.62 }],
  [0.24, { a: "surface-0", b: "ink-faint", t: 0.32 }],
  [0.5, { a: "surface-0", b: "ink-soft", t: 0.66 }],
  [0.76, { a: "surface-0", b: "ink-faint", t: 0.3 }],
  [1, { a: "surface-0", b: "ink-muted", t: 0.52 }],
];
// El canto visto de lado y los botones: el tono medio del titanio.
export const TITANIUM_SIDE: Paint = { a: "surface-0", b: "ink-muted", t: 0.5 };

// Las medidas para el celular de CSS, como variables en unidades del ancho del aparato (cqw).
export function phoneCssVars(): string {
  const L = PHONE_LOOK;
  const cq = (v: number) => `${round(v * 100)}cqw`;
  const pct = (v: number) => `${round(v * 100)}%`;
  const titanium = TITANIUM.map(([at, p]) => `${cssPaint(p)} ${pct(at)}`).join(", ");
  return [
    `--ph-aspect: ${L.aspect}`,
    `--ph-edge: ${cq(L.edge)}`,
    `--ph-bezel: ${cq(L.bezel)}`,
    `--ph-radius: ${cq(L.radius)}`,
    `--ph-screen-radius: ${cq(L.screen.r)}`,
    `--ph-clip-x: ${pct(L.clip.x)}`,
    `--ph-clip-y: ${cq(L.clip.y * L.screen.w)}`,
    `--ph-clip-w: ${pct(L.clip.w)}`,
    `--ph-button: ${cq(L.buttons.depth)}`,
    `--ph-titanium: linear-gradient(to bottom right, ${titanium})`,
    `--ph-side: ${cssPaint(TITANIUM_SIDE)}`,
    `--ph-buttons-left: ${buttonMask(L.buttons.left)}`,
    `--ph-buttons-right: ${buttonMask(L.buttons.right)}`,
  ].join("; ");
}

// Los botones de un costado como una máscara vertical: opaca donde hay botón.
function buttonMask(spans: readonly (readonly [number, number])[]): string {
  const pct = (v: number) => `${round(v * 100)}%`;
  const stops = spans.flatMap(([a, b]) => [
    `transparent ${pct(a)}`,
    `var(--ink) ${pct(a)}`,
    `var(--ink) ${pct(b)}`,
    `transparent ${pct(b)}`,
  ]);
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}
