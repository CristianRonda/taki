// La historia fija de la landing: mientras la sección se queda pegada, el scroll mueve la
// TV y el celular entre cuatro poses clave. Todo es matemática pura para poder probarla
// sin navegador; `story3d.ts` solo la aplica a la escena.
export const STEPS = 3;

export interface Pose {
  tv: { x: number; y: number; z: number; ry: number; rx: number; s: number; opacity: number };
  phone: { x: number; y: number; z: number; ry: number; rz: number; s: number; opacity: number };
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

// Unidades en metros y radianes de la escena 3D; `s` es la escala. La opacidad llega a 1 en
// la pose del paso donde cada objeto ya debe verse completo; así no queda "a medias".
// Las poses 1 a 3 copian a la TV y el celular de CSS en cada paso (story.css): la TV a la
// izquierda, girada hacia el centro, y el celular adelante, montado en su esquina de abajo.
// La entrada (pose 0 a 1) solo cambia escala, opacidad y el corrido del celular, porque eso
// lo puede repetir el CSS con las mismas cuentas (`entryStyle`): así, cuando el canvas aparece
// encima de la versión sin 3D, en cualquier punto del scroll, los aparatos no saltan.
export const KEYFRAMES: readonly Pose[] = [
  {
    tv: { x: -0.17, y: 0.315, z: -0.4, ry: -0.38, rx: -0.14, s: 0.78, opacity: 0.2 },
    phone: { x: 0.982, y: -0.245, z: 0.4, ry: -0.42, rz: -0.1, s: 1, opacity: 0 },
  },
  {
    tv: { x: -0.17, y: 0.315, z: -0.4, ry: -0.38, rx: -0.14, s: 1, opacity: 1 },
    phone: { x: 0.712, y: -0.245, z: 0.4, ry: -0.42, rz: -0.1, s: 1, opacity: 1 },
  },
  {
    tv: { x: -0.175, y: 0.29, z: 0, ry: -0.17, rx: -0.07, s: 1, opacity: 1 },
    phone: { x: 0.677, y: -0.229, z: 0.4, ry: -0.24, rz: 0.05, s: 1, opacity: 1 },
  },
  {
    tv: { x: -0.19, y: 0.29, z: -0.12, ry: -0.07, rx: -0.035, s: 1, opacity: 1 },
    phone: { x: 0.672, y: -0.205, z: 0.4, ry: -0.1, rz: 0.017, s: 1, opacity: 1 },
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

// Lo que la TV y el celular de CSS necesitan para hacer la misma entrada que la 3D. Fuera del
// primer tramo vale lo de la pose 1 (todo visible y sin corrimiento). `phoneDx` va en metros
// respecto de la pose 1; story.css lo pasa a píxeles con el mismo ancho de cuadro que la cámara.
export interface EntryStyle {
  tvScale: number;
  tvOpacity: number;
  phoneOpacity: number;
  phoneDx: number;
}

export function entryStyle(progress: number): EntryStyle {
  const p = storyPose(Math.min(clamp01(progress), 1 / (KEYFRAMES.length - 1)));
  return { tvScale: p.tv.s, tvOpacity: p.tv.opacity, phoneOpacity: p.phone.opacity, phoneDx: p.phone.x - KEYFRAMES[1]!.phone.x };
}
