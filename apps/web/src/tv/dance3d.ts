// Baile orgánico de los personajes 3D: la coreografía (según el género de la
// canción) da un objetivo con curvas suaves, y cada parte del cuerpo lo sigue con
// un resorte amortiguado. La cadera responde primero, el torso después y la cabeza
// y los brazos al final: así el peso pasa por el cuerpo en vez de moverse todo a la
// vez como gelatina. Sin three.js aquí, para poder probarlo.

export type DanceStyle = "rock" | "regg" | "balada" | "salsa" | "cumbia" | "pop";

/** Del género de la biblioteca (id de tema) al estilo de baile. */
export function danceStyle(genre?: string | null): DanceStyle {
  switch (genre) {
    case "rock":
      return "rock";
    case "urbano":
    case "rap":
      return "regg";
    case "balada":
      return "balada";
    case "salsa":
      return "salsa";
    case "tropical":
    case "andina":
    case "regional":
      return "cumbia";
    default:
      return "pop";
  }
}

export type Spring = { v: number; d: number };
/** SmoothDamp críticamente amortiguado: llega sin rebotar ni pasarse. */
export function damp(st: Record<string, Spring>, key: string, target: number, time: number, dt: number) {
  const s = st[key] ?? (st[key] = { v: target, d: 0 });
  const w = 2 / Math.max(0.001, time);
  const x = w * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const c = s.v - target;
  const tmp = (s.d + w * c) * dt;
  s.d = (s.d - w * tmp) * e;
  s.v = target + (c + tmp) * e;
  return s.v;
}

export type Pose = {
  hipX: number;
  hipY: number;
  hipZ: number;
  rz: number;
  ry: number;
  /** Cabeceo (x) y ladeo (z) de la cabeza. */
  hp: number;
  hr: number;
  /** Brazo libre: adelante (x) y de lado (z). */
  ax: number;
  az: number;
  footL: number;
  footR: number;
  /** Empezar una vuelta (salsa, en el coro). */
  spin: boolean;
};

const TAU = Math.PI * 2;
/** 0 en el golpe, 1 a medio tiempo, sin esquinas. */
const wave = (x: number) => 0.5 - 0.5 * Math.cos(TAU * x);

export const idlePose = (t: number, seed: number): Pose => ({
  hipX: 0,
  hipY: Math.sin(t * 1.6 + seed) * 0.006,
  hipZ: 0,
  rz: Math.sin(t * 0.9 + seed) * 0.02,
  ry: 0,
  hp: 0,
  hr: Math.sin(t * 0.7 + seed) * 0.03,
  ax: -0.15,
  az: -0.18,
  footL: 0,
  footR: 0,
  spin: false,
});

/** Objetivo del baile en la fase `ph` (en tiempos), con fuerza `E` (0–1,5). */
export function choreo(style: DanceStyle, ph: number, E: number, hype: boolean, singing: boolean): Pose {
  const n = Math.floor(ph);
  const p = ph - n;
  const o: Pose = { hipX: 0, hipY: 0, hipZ: 0, rz: 0, ry: 0, hp: 0, hr: 0, ax: -0.2, az: -0.2, footL: 0, footR: 0, spin: false };
  if (style === "rock") {
    // Cabeceo: baja con el bombo y sube despacio.
    o.hp = (0.06 + 0.22 * (1 - wave(p))) * E;
    o.hipY = -0.035 * (1 - wave(p)) * E;
    o.hr = Math.sin((TAU * ph) / 4) * 0.06 * E;
    o.rz = Math.sin((TAU * ph) / 8) * 0.04 * E;
    o.az = -1.0;
    o.ax = -0.65 + Math.sin(TAU * ph) * 0.3 * E; // guitarra de aire
    if (hype) o.hipY += Math.sin(Math.PI * p) * 0.12 * E;
  } else if (style === "regg") {
    // Cadera a medio tiempo; el torso contrarresta.
    const s = Math.sin(Math.PI * ph);
    o.hipX = s * 0.07 * E;
    o.rz = s * 0.08 * E;
    o.ry = Math.sin(Math.PI * ph + 0.9) * 0.16 * E;
    o.hipY = -0.025 * (1 - wave(p)) * E;
    o.hr = -o.rz * 0.6;
    o.az = hype ? -2.3 + Math.sin((TAU * ph) / 2) * 0.12 : -0.45 + s * 0.18;
    o.ax = -0.3;
  } else if (style === "balada") {
    const sw = Math.sin((Math.PI * ph) / 2);
    o.rz = sw * 0.06 * E;
    o.hipX = sw * 0.05 * E;
    o.hr = Math.sin((Math.PI * ph) / 2 - 0.5) * 0.09 * E;
    o.hipY = Math.sin((TAU * ph) / 2) * 0.008;
    if (hype) [o.az, o.ax] = [-2.1 + Math.sin((TAU * ph) / 4) * 0.12, -0.3];
    else if (singing)
      [o.az, o.ax] = [-0.4, -1.15]; // mano al pecho
    else [o.az, o.ax] = [-0.3 + sw * 0.1, -0.2];
  } else if (style === "salsa") {
    // Básico: adelante en 1-2-3, atrás en 5-6-7, con transiciones suaves.
    const c8 = ((n % 8) + 8) % 8;
    const f = (c8 + p) / 8;
    o.hipZ = Math.sin(TAU * f) * 0.08 * E;
    o.footL = Math.sin(TAU * f) * 0.12;
    o.footR = -Math.sin(TAU * f - 0.6) * 0.05;
    o.rz = Math.sin(Math.PI * ph) * 0.06 * E;
    o.ry = Math.sin(TAU * f) * 0.1 * E;
    o.hipY = -0.02 * (1 - wave(p)) * E;
    o.az = -1.1 + Math.sin(Math.PI * ph) * 0.12;
    o.ax = -0.7;
    o.spin = hype && c8 === 6;
  } else if (style === "cumbia") {
    // Paso atrás alternado: cada dos tiempos un pie, el cuerpo se balancea con él.
    const side = Math.sin((TAU * ph) / 2);
    o.footL = -Math.max(0, side) * 0.14;
    o.footR = -Math.max(0, -side) * 0.14;
    o.hipZ = -Math.abs(side) * 0.04 * E;
    o.hipX = side * 0.04 * E;
    o.rz = side * 0.05 * E;
    o.hr = side * 0.04 * E;
    o.hipY = -0.02 * (1 - wave(p)) * E;
    o.ax = -0.2 + side * 0.45 * E;
    o.az = -0.45;
  } else {
    o.hipY = Math.sin(Math.PI * p) * 0.045 * E; // rebote redondo
    o.rz = Math.sin((TAU * ph) / 2) * 0.04 * E;
    o.hr = Math.sin((TAU * ph) / 2 - 0.6) * 0.05 * E;
    o.az = -2.2 + Math.sin((TAU * ph) / 2) * 0.25 * E;
    o.ax = -0.2;
    if (hype) o.hipY += Math.sin(Math.PI * ((ph / 2) % 1)) * 0.08 * E;
  }
  return o;
}

/** Tiempos de reacción (s) de cada parte: el peso pasa de la cadera a la cabeza. */
export const LAG = { hips: 0.09, torso: 0.16, head: 0.22, arm: 0.26, slow: 0.45 };

/** Vocal de la letra en ese punto (para la forma de la boca). */
export function vowelAt(text: string | undefined, progress: number): "a" | "e" | "i" | "o" | "u" | null {
  if (!text) return null;
  const s = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const i = Math.min(s.length - 1, Math.max(0, Math.floor(progress * s.length)));
  for (let k = i; k < s.length; k++) if ("aeiou".includes(s[k])) return s[k] as "a";
  for (let k = i; k >= 0; k--) if ("aeiou".includes(s[k])) return s[k] as "a";
  return null;
}
