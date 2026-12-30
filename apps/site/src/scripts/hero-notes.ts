// El logo «taki.» hecho de puntos que se deshace en notas al bajar, y la estela de notas
// que deja el cursor. Es canvas 2D a propósito: corre igual en una compu vieja y no pelea
// con el 3D de la historia. Solo lo carga boot.ts cuando el aparato lo aguanta.
import { color } from "@taki/design-tokens";

interface Particle {
  x: number;
  y: number;
  tx: number;
  ty: number;
  note: boolean;
  dot: boolean;
  c: string;
  rot: number;
  s: number;
  ph: number;
}

interface TrailNote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  c: string;
  g: string;
  s: number;
  rot: number;
}

const PALETTE = [color.brand, color["brand-3"], color["brand-2"], color.lime, color.gold];
const DPR_MAX = 2;
const RESIZE_DEBOUNCE_MS = 150;
const TRAIL_MAX = 80;
// Una nota por cada tanto de pantalla: en la compu se llena el cielo; en el celular, sin tapar todo.
const PX_PER_NOTE = 2000;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)] as T;

let pulse = 0;

// Para la música de la Fase 2d: cada golpe empuja el pulso y los puntos laten. Si nadie
// la llama, el pulso se queda en 0 y no cambia nada.
export function setPulse(v: number): void {
  pulse = clamp01(v);
  wake?.();
}

let wake: (() => void) | undefined;

export function startHeroNotes(opts: { cursorNotes: boolean }): void {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-testid='hero-canvas']");
  const hero = document.querySelector<HTMLElement>("[data-hero]");
  const logo = document.querySelector<HTMLElement>("[data-hero-logo]");
  const word = logo?.querySelector<HTMLElement>("[data-hero-word]");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !hero || !logo || !word || !ctx) return;

  let W = 0;
  let H = 0;
  let parts: Particle[] = [];
  let dotSize = 1.6;
  const trail: TrailNote[] = [];
  let running = false;
  let lastP = -1;

  // Los puntos salen de un texto dibujado fuera de pantalla con la misma letra, tamaño y
  // lugar que el logo fijo del HTML, así el cambio de uno al otro no se nota.
  function build(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas!.width = Math.round(W * dpr);
    canvas!.height = Math.round(H * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

    const style = getComputedStyle(word!);
    const size = parseFloat(style.fontSize);
    const font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
    // El hero queda pegado arriba mientras dura su recorrido: la posición del logo relativa
    // al bloque pegado es la misma que tendrá en la pantalla.
    const pin = hero!.querySelector<HTMLElement>(".pin") ?? hero!;
    const pinTop = pin.getBoundingClientRect().top;
    const box = word!.getBoundingClientRect();
    const left = box.left;
    const top = box.top - pinTop;

    const off = document.createElement("canvas");
    const pad = Math.ceil(size * 0.2);
    off.width = Math.ceil(box.width) + pad * 2;
    off.height = Math.ceil(box.height) + pad * 2;
    const g = off.getContext("2d", { willReadFrequently: true });
    if (!g) return;
    g.font = font;
    // El logo del HTML va con las letras un poco juntas; el canvas tiene que juntarlas igual.
    if ("letterSpacing" in g) g.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
    g.textBaseline = "alphabetic";
    g.fillStyle = color.ink;
    const m = g.measureText("taki");
    // El borde de arriba de la caja del texto en el DOM es la línea base menos el ascenso
    // de la fuente; con eso la línea base cae en el mismo píxel en los dos.
    const baseline = pad + m.fontBoundingBoxAscent;
    g.fillText("taki.", pad, baseline);
    const dotFrom = pad + m.width;

    const data = g.getImageData(0, 0, off.width, off.height).data;
    const step = Math.max(3, Math.round(size / 62));
    dotSize = step * 0.3;
    const cx = left + box.width / 2;
    const cy = top + box.height / 2;
    const reach = Math.max(W, H) * 0.6;
    // En una pantalla chica las notas se achican.
    const noteSize = Math.min(1, Math.max(0.6, W / 1000));
    parts = [];
    for (let y = 0; y < off.height; y += step) {
      for (let x = 0; x < off.width; x += step) {
        if ((data[(y * off.width + x) * 4 + 3] ?? 0) <= 128) continue;
        const px = left + x - pad;
        const py = top + y - pad;
        const a = Math.random() * Math.PI * 2;
        const r = (0.35 + Math.random() * 0.9) * reach;
        parts.push({
          x: px,
          y: py,
          tx: cx + Math.cos(a) * r,
          ty: cy + Math.sin(a) * r - H * 0.2,
          note: false,
          dot: x >= dotFrom,
          c: PALETTE[Math.floor((px / W) * 3 + Math.random() * 0.6) % 3] as string,
          rot: (Math.random() - 0.5) * 3,
          s: (12 + Math.random() * 18) * noteSize,
          ph: Math.random() * 6,
        });
      }
    }
    const noteChance = Math.min(0.28, (W * H) / PX_PER_NOTE / Math.max(1, parts.length));
    for (const q of parts) q.note = Math.random() < noteChance;
  }

  function progress(): number {
    const travel = hero!.offsetHeight - window.innerHeight;
    if (travel <= 0) return 1;
    return clamp01((window.scrollY - hero!.offsetTop) / travel);
  }

  function drawLogo(t: number, p: number): void {
    const e = ease(p);
    const pp = 1 + pulse * 0.25;
    const fade = 1 - clamp01(p * 2.2);
    const noteScale = clamp01((p - 0.12) * 3);
    const noteAlpha = 1 - clamp01((p - 0.7) / 0.3);
    for (const q of parts) {
      const wob = Math.sin(t / 600 + q.ph) * 1.5 * Math.min(1, p * 20);
      const x = q.x + (q.tx - q.x) * e;
      const y = q.y + (q.ty - q.y) * e + wob;
      if (p < 0.12 || !q.note) {
        const a = q.note ? 1 : fade;
        if (a <= 0) continue;
        ctx!.globalAlpha = a;
        // Quieto, el logo es el de la marca: blanco con el punto rosado. Al moverse, cada
        // punto toma su color.
        ctx!.fillStyle = q.dot ? color.brand : p < 0.02 ? color.ink : q.c;
        const r = dotSize * pp;
        ctx!.fillRect(x - r, y - r, r * 2, r * 2);
      } else {
        ctx!.globalAlpha = noteAlpha;
        ctx!.save();
        ctx!.translate(x, y);
        ctx!.rotate(q.rot * e);
        ctx!.fillStyle = q.c;
        ctx!.font = `${(4 + q.s * noteScale) * pp}px system-ui, sans-serif`;
        ctx!.fillText(q.ph > 3 ? "♪" : "♫", 0, 0);
        ctx!.restore();
      }
    }
  }

  function drawTrail(): void {
    for (let i = trail.length - 1; i >= 0; i--) {
      const n = trail[i] as TrailNote;
      n.x += n.vx;
      n.y += n.vy;
      n.life -= 0.014;
      if (n.life <= 0) {
        trail.splice(i, 1);
        continue;
      }
      ctx!.globalAlpha = n.life;
      ctx!.save();
      ctx!.translate(n.x, n.y);
      ctx!.rotate(n.rot + Math.sin(n.life * 6) * 0.3);
      ctx!.fillStyle = n.c;
      ctx!.font = `${n.s * (1 + pulse * 0.4)}px system-ui, sans-serif`;
      ctx!.fillText(n.g, 0, 0);
      ctx!.restore();
    }
  }

  function frame(t: number): void {
    if (document.hidden) {
      running = false;
      return;
    }
    ctx!.clearRect(0, 0, W, H);
    const p = progress();
    if (p !== lastP) {
      // El aviso de «baja» se va apagando con el scroll (lo lee el CSS).
      hero!.style.setProperty("--hero-p", p.toFixed(3));
      lastP = p;
    }
    if (p < 1) drawLogo(t, p);
    drawTrail();
    ctx!.globalAlpha = 1;
    pulse *= 0.9;
    if (pulse < 0.001) pulse = 0;
    // Sin logo a la vista ni notas vivas no hay nada que pintar: se para hasta el próximo
    // scroll o movimiento del cursor, para no gastar batería.
    if (p >= 1 && trail.length === 0 && pulse === 0) {
      running = false;
      return;
    }
    requestAnimationFrame(frame);
  }

  wake = () => {
    if (running || document.hidden) return;
    running = true;
    requestAnimationFrame(frame);
  };

  if (opts.cursorNotes) {
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType === "touch" || Math.random() >= 0.55) return;
        if (trail.length >= TRAIL_MAX) trail.shift();
        trail.push({
          x: e.clientX,
          y: e.clientY,
          vx: (Math.random() - 0.5) * 1.4,
          vy: -1 - Math.random() * 1.5,
          life: 1,
          c: pick(PALETTE),
          g: Math.random() < 0.5 ? "♪" : "♫",
          s: 14 + Math.random() * 14,
          rot: Math.random() - 0.5,
        });
        wake?.();
      },
      { passive: true },
    );
  }

  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      build();
      wake?.();
    }, RESIZE_DEBOUNCE_MS);
  });
  window.addEventListener("scroll", () => wake?.(), { passive: true });
  document.addEventListener("visibilitychange", () => wake?.());

  // Se arma cuando la fuente ya cargó: con la de respaldo, los puntos dibujarían otras letras.
  void document.fonts.ready.then(() => {
    build();
    document.documentElement.dataset.heroLive = "";
    wake?.();
  });
}
