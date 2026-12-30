// La historia fija de la landing: mientras la sección se queda pegada, el scroll mueve la
// TV y el celular entre cuatro poses clave. Todo es matemática pura para poder probarla
// sin navegador; `story3d.ts` solo la aplica a la escena.
export const STEPS = 3;

export interface Pose {
  tv: { x: number; y: number; z: number; ry: number; rx: number; opacity: number };
  phone: { x: number; y: number; z: number; ry: number; rz: number; opacity: number };
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

// Cúbica de salida: arranca rápido y se asienta, así cada pose "llega" y se queda un momento.
export function ease(t: number): number {
  return 1 - (1 - clamp01(t)) ** 3;
}

// Avance 0..1 mientras la sección fija recorre su alto menos una ventana (lo que dura pegada).
// Si la sección no es más alta que la ventana no hay recorrido: se da por terminada.
export function storyProgress(scrollY: number, top: number, height: number, viewport: number): number {
  const travel = height - viewport;
  if (travel <= 0) return 1;
  return clamp01((scrollY - top) / travel);
}

export function storyStep(progress: number): 0 | 1 | 2 {
  const step = Math.floor(clamp01(progress) * STEPS);
  return Math.min(step, STEPS - 1) as 0 | 1 | 2;
}

// Unidades en metros y radianes de la escena 3D. La opacidad llega a 1 en la pose del paso
// donde cada objeto ya debe verse completo; así no queda "a medias" en medio de la historia.
export const KEYFRAMES: readonly Pose[] = [
  {
    tv: { x: 0, y: 0, z: -3, ry: -0.65, rx: 0.28, opacity: 0.2 },
    phone: { x: 3, y: -0.2, z: 0.6, ry: 0.9, rz: 0.2, opacity: 0 },
  },
  {
    tv: { x: 0, y: 0, z: -0.4, ry: -0.18, rx: 0.06, opacity: 1 },
    phone: { x: 1.6, y: -0.2, z: 0.6, ry: 0.5, rz: 0.1, opacity: 1 },
  },
  {
    tv: { x: -0.7, y: 0.05, z: -1, ry: -0.1, rx: 0.03, opacity: 1 },
    phone: { x: 0.9, y: -0.15, z: 1, ry: 0.15, rz: -0.07, opacity: 1 },
  },
  {
    tv: { x: 0, y: 0, z: 0.4, ry: 0, rx: 0, opacity: 1 },
    phone: { x: 1.4, y: -0.3, z: 1, ry: 0, rz: 0, opacity: 1 },
  },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function mix<T extends Record<string, number>>(a: T, b: T, t: number): T {
  const out: Record<string, number> = {};
  for (const k of Object.keys(a)) out[k] = lerp(a[k]!, b[k]!, t);
  return out as T;
}

// Se interpola dentro de cada tramo con `ease`: en las poses clave la velocidad es casi
// cero por la izquierda y distinta de cero por la derecha, pero la posición coincide, así
// que no hay saltos al cruzar de un paso a otro.
export function storyPose(progress: number): Pose {
  const p = clamp01(progress) * (KEYFRAMES.length - 1);
  const i = Math.min(Math.floor(p), KEYFRAMES.length - 2);
  const t = ease(p - i);
  const a = KEYFRAMES[i]!;
  const b = KEYFRAMES[i + 1]!;
  return { tv: mix(a.tv, b.tv, t), phone: mix(a.phone, b.phone, t) };
}
