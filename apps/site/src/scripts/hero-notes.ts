// El logo «taki.» hecho de puntos que se deshace en notas al bajar, y la estela de notas
// que deja el cursor. Es canvas 2D a propósito: corre igual en una compu vieja y no pelea
// con el 3D de la historia. Solo lo carga boot.ts cuando el aparato lo aguanta.
//
// Cada cuadro tiene que salir en pocos milisegundos o el scroll se traba: por eso las notas
// se dibujan desde sprites hechos una sola vez (cambiar `font` y llamar a `fillText` por cada
// nota en cada cuadro era lo que trababa), y los puntos van juntos en un trazo por color.
import { color } from "@taki/design-tokens";

interface Particle {
  x: number;
  y: number;
  tx: number;
  ty: number;
  // Índice en PALETTE del color que toma al moverse.
  c: number;
  rot: number;
  s: number;
  ph: number;
  // Sprite de la nota (solo las que se vuelven nota).
  g: number;
  // Si sale del «.» del logo, que siempre va rosado.
  dot: boolean;
}

interface TrailNote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  sprite: number;
  s: number;
  rot: number;
}

interface Sprite {
  img: HTMLCanvasElement;
  // Dónde cae el origen de `fillText` dentro del sprite, en px de CSS al tamaño base.
  ox: number;
  oy: number;
  w: number;
  h: number;
}

const PALETTE = [color.brand, color["brand-3"], color["brand-2"], color.lime, color.gold];
// Los puntos del logo usan solo los tres primeros; la estela, todos.
const LOGO_COLORS = 3;
const GLYPHS = ["♪", "♫"] as const;
const DPR_MAX = 2;
const RESIZE_DEBOUNCE_MS = 150;
const TRAIL_MAX = 80;
// Una nota por cada tanto de pantalla: en la compu se llena el cielo; en el celular, sin tapar todo.
const PX_PER_NOTE = 2000;
// Tamaño al que se pintan los sprites: la nota más grande (la estela con pulso) mide ~40 px,
// así que nunca se agranda un sprite, solo se achica.
const SPRITE_PX = 48;
// Tope de puntos según el área de la pantalla: con más, el logo no se ve mejor y el
// celular ya no llega a los 60 cuadros.
const PARTS_PER_PX = 0.002;
const PARTS_MIN = 1200;
const PARTS_MAX = 2500;
// Al terminar el hero las notas no se van: se quedan de fondo, transparentes, en toda la
// página. Más apagadas al centro (donde va el texto) y más vivas en los bordes.
const AMBIENT_ALPHA = 0.32;
const AMBIENT_CENTER = 0.55;
const AMBIENT_EDGE = 1.15;
// De fondo se mueven tan despacio que 30 cuadros por segundo se ven igual y cuestan la mitad.
const AMBIENT_FRAME_MS = 30;
// Y si nadie toca nada en este rato, el vaivén se para (la página no gasta batería sola);
// el scroll o el puntero lo despiertan.
const AMBIENT_IDLE_MS = 10_000;
// Fuera de pantalla no se pinta: muchas notas terminan más allá del borde.
const CULL_PX = 40;

// Lo que empuja un golpe fuerte: los puntos crecen ~10 % y las notas ~15 %, y se apaga solo.
const BEAT_PULSE = 0.4;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const spriteIndex = (glyph: number, c: number) => glyph * PALETTE.length + c;

let pulse = 0;

// Cada golpe de la música empuja el pulso y los puntos laten. Sin música, el pulso se queda
// en 0 y no cambia nada.
export function setPulse(v: number): void {
  pulse = clamp01(v);
  wake?.();
}

let wake: (() => void) | undefined;

function makeSprites(dpr: number): Sprite[] {
  const sprites: Sprite[] = [];
  const font = `${SPRITE_PX}px system-ui, sans-serif`;
  for (const glyph of GLYPHS) {
    for (const fill of PALETTE) {
      const img = document.createElement("canvas");
      const g = img.getContext("2d");
      if (!g) continue;
      g.font = font;
      const m = g.measureText(glyph);
      const pad = 2;
      const left = Math.ceil(m.actualBoundingBoxLeft) + pad;
      const top = Math.ceil(m.actualBoundingBoxAscent) + pad;
      const w = left + Math.ceil(m.actualBoundingBoxRight) + pad;
      const h = top + Math.ceil(m.actualBoundingBoxDescent) + pad;
      img.width = Math.ceil(w * dpr);
      img.height = Math.ceil(h * dpr);
      // Al cambiar el tamaño del canvas se pierde la fuente: hay que ponerla otra vez.
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = font;
      g.fillStyle = fill;
      g.fillText(glyph, left, top);
      sprites.push({ img, ox: left, oy: top, w, h });
    }
  }
  return sprites;
}

export function startHeroNotes(opts: { cursorNotes: boolean }): void {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-testid='hero-canvas']");
  const hero = document.querySelector<HTMLElement>("[data-hero]");
  const logo = document.querySelector<HTMLElement>("[data-hero-logo]");
  const word = logo?.querySelector<HTMLElement>("[data-hero-word]");
  const hint = hero?.querySelector<HTMLElement>(".hero-hint");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !hero || !logo || !word || !ctx) return;

  // W y H son el tamaño del canvas (en iOS, el alto grande, sin la barra de direcciones);
  // viewH es el alto visible, el que cuenta para el recorrido del scroll.
  let W = 0;
  let H = 0;
  let viewH = 0;
  let dpr = 1;
  // Dónde quedó el logo al armar: si un cambio de tamaño no lo mueve, las notas no se sortean de nuevo.
  let logoKey = "";
  let lastInput = 0;
  let off = false;
  let heroTop = 0;
  let travel = 0;
  // Los puntos que se quedan como punto, por color (índice en PALETTE) y si son del «.»;
  // las notas aparte. Así cada grupo se pinta de un solo trazo.
  let dots: Particle[] = [];
  let brandDots: Particle[] = [];
  let notes: Particle[] = [];
  let sprites: Sprite[] = [];
  let dotSize = 1.6;
  const trail: TrailNote[] = [];
  let running = false;
  let lastHint = -1;
  let drewStill = false;
  let lastDraw = 0;

  // Los puntos salen de un texto dibujado fuera de pantalla con la misma letra, tamaño y
  // lugar que el logo fijo del HTML, así el cambio de uno al otro no se nota.
  // El canvas se mide a sí mismo y no con window.inner*: en iOS el CSS lo estira al alto
  // grande (100lvh) y innerHeight es el visible, así que el logo salía estirado.
  function sizeCanvas(): void {
    dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    W = canvas!.clientWidth || window.innerWidth;
    H = canvas!.clientHeight || window.innerHeight;
    canvas!.width = Math.round(W * dpr);
    canvas!.height = Math.round(H * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // El hero queda pegado arriba mientras dura su recorrido: la posición del logo relativa
  // al bloque pegado es la misma que tendrá en la pantalla.
  function logoBox(): { left: number; top: number; width: number; height: number } {
    const pin = hero!.querySelector<HTMLElement>(".pin") ?? hero!;
    const box = word!.getBoundingClientRect();
    return { left: box.left, top: box.top - pin.getBoundingClientRect().top, width: box.width, height: box.height };
  }
  const keyOf = (b: ReturnType<typeof logoBox>) => [b.left, b.top, b.width, b.height, W, dpr].map((v) => v.toFixed(1)).join();

  function build(): void {
    sizeCanvas();
    sprites = makeSprites(dpr);
    measure();

    const style = getComputedStyle(word!);
    const size = parseFloat(style.fontSize);
    const font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
    const box = logoBox();
    logoKey = keyOf(box);
    const { left, top } = box;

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
    const solid = (x: number, y: number) => (data[(y * off.width + x) * 4 + 3] ?? 0) > 128;
    const countAt = (s: number) => {
      let n = 0;
      for (let y = 0; y < off.height; y += s) for (let x = 0; x < off.width; x += s) if (solid(x, y)) n++;
      return n;
    };
    // Con el paso de siempre y, si salen demasiados puntos, más separados y más grandes:
    // el logo se lee igual y hay menos que mover.
    const cap = Math.min(PARTS_MAX, Math.max(PARTS_MIN, W * H * PARTS_PER_PX));
    let step = Math.max(3, Math.round(size / 62));
    while (countAt(step) > cap) step++;
    dotSize = step * 0.3;

    const cx = left + box.width / 2;
    const cy = top + box.height / 2;
    const reach = Math.max(W, H) * 0.6;
    // En una pantalla chica las notas se achican.
    const noteSize = Math.min(1, Math.max(0.6, W / 1000));
    const all: Particle[] = [];
    for (let y = 0; y < off.height; y += step) {
      for (let x = 0; x < off.width; x += step) {
        if (!solid(x, y)) continue;
        const px = left + x - pad;
        const py = top + y - pad;
        const a = Math.random() * Math.PI * 2;
        const r = (0.35 + Math.random() * 0.9) * reach;
        const c = Math.floor((px / W) * 3 + Math.random() * 0.6) % LOGO_COLORS;
        const ph = Math.random() * 6;
        all.push({
          x: px,
          y: py,
          tx: cx + Math.cos(a) * r,
          ty: cy + Math.sin(a) * r - H * 0.2,
          dot: x >= dotFrom,
          c,
          rot: (Math.random() - 0.5) * 3,
          s: (12 + Math.random() * 18) * noteSize,
          ph,
          g: spriteIndex(ph > 3 ? 0 : 1, c),
        });
      }
    }
    // En el celular el fondo se ve ralo (pantalla chica y muchas notas caen fuera): se suman más.
    const small = W <= 760;
    const noteChance = Math.min(small ? 0.4 : 0.28, (W * H) / (small ? PX_PER_NOTE / 1.8 : PX_PER_NOTE) / Math.max(1, all.length));
    dots = [];
    brandDots = [];
    notes = [];
    for (const q of all) {
      if (Math.random() < noteChance) notes.push(q);
      else if (q.dot) brandDots.push(q);
      else dots.push(q);
    }
    // Agrupados por color, para cambiar `fillStyle` solo tres veces por cuadro.
    dots.sort((a, b) => a.c - b.c);
    drewStill = false;
  }

  // Se leen al armar y cuando el hero cambia de tamaño, no en cada cuadro: leer medidas del
  // DOM mientras se baja obliga al navegador a recalcular la página.
  function measure(): void {
    viewH = window.innerHeight;
    heroTop = hero!.offsetTop;
    travel = hero!.offsetHeight - viewH;
  }

  function progress(): number {
    if (travel <= 0) return 1;
    return clamp01((window.scrollY - heroTop) / travel);
  }

  // Un cuadradito por punto, todos en un solo trazo: un `fill` por color en vez de miles de `fillRect`.
  function rects(list: Particle[], from: number, to: number, t: number, e: number, wobK: number, r: number): void {
    ctx!.beginPath();
    for (let i = from; i < to; i++) {
      const q = list[i] as Particle;
      const x = q.x + (q.tx - q.x) * e;
      const y = q.y + (q.ty - q.y) * e + (wobK && Math.sin(t / 600 + q.ph) * wobK);
      ctx!.rect(x - r, y - r, r * 2, r * 2);
    }
    ctx!.fill();
  }

  function drawLogo(t: number, p: number): void {
    const e = ease(p);
    const pp = 1 + pulse * 0.25;
    const fade = 1 - clamp01(p * 2.2);
    const noteScale = clamp01((p - 0.12) * 3);
    // 0 mientras el logo se deshace; 1 cuando las notas ya son el fondo de la página.
    const amb = clamp01((p - 0.7) / 0.3);
    const wobK = 1.5 * Math.min(1, p * 20);
    const r = dotSize * pp;

    if (fade > 0) {
      ctx!.globalAlpha = fade;
      // Quieto, el logo es el de la marca: blanco con el punto rosado. Al moverse, cada
      // punto toma su color.
      if (p < 0.02) {
        ctx!.fillStyle = color.ink;
        rects(dots, 0, dots.length, t, e, wobK, r);
      } else {
        let from = 0;
        while (from < dots.length) {
          const c = (dots[from] as Particle).c;
          let to = from;
          while (to < dots.length && (dots[to] as Particle).c === c) to++;
          ctx!.fillStyle = PALETTE[c] as string;
          rects(dots, from, to, t, e, wobK, r);
          from = to;
        }
      }
      ctx!.fillStyle = color.brand;
      rects(brandDots, 0, brandDots.length, t, e, wobK, r);
    }

    // Antes de crecer, las que serán notas son puntos que no se apagan.
    if (p < 0.12) {
      ctx!.globalAlpha = 1;
      // El -1 es el «.», rosado desde el principio.
      for (let c = -1; c < LOGO_COLORS; c++) {
        ctx!.fillStyle = c < 0 ? color.brand : p < 0.02 ? color.ink : (PALETTE[c] as string);
        ctx!.beginPath();
        for (const q of notes) {
          if ((q.dot ? -1 : q.c) !== c) continue;
          const x = q.x + (q.tx - q.x) * e;
          const y = q.y + (q.ty - q.y) * e + (wobK && Math.sin(t / 600 + q.ph) * wobK);
          ctx!.rect(x - r, y - r, r * 2, r * 2);
        }
        ctx!.fill();
      }
      return;
    }
    const midX = W / 2;
    const midY = H / 2;
    const half = Math.hypot(midX, midY);
    for (const q of notes) {
      // De fondo flotan y giran despacito, cada una a su ritmo.
      const x = q.x + (q.tx - q.x) * e + Math.cos(t / 4200 + q.ph) * 5 * amb;
      const y = q.y + (q.ty - q.y) * e + Math.sin(t / 600 + q.ph) * wobK * (1 - amb) + Math.sin(t / 3100 + q.ph * 1.7) * 8 * amb;
      if (x < -CULL_PX || x > W + CULL_PX || y < -CULL_PX || y > H + CULL_PX) continue;
      if (amb > 0) {
        const edge = AMBIENT_CENTER + (AMBIENT_EDGE - AMBIENT_CENTER) * Math.min(1, Math.hypot(x - midX, y - midY) / half);
        ctx!.globalAlpha = Math.min(1, 1 + (AMBIENT_ALPHA * edge - 1) * amb);
      } else ctx!.globalAlpha = 1;
      drawSprite(q.g, x, y, q.rot * e + Math.sin(t / 5200 + q.ph) * 0.18 * amb, (4 + q.s * noteScale) * pp);
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Deja el transform cambiado: quien llama lo vuelve a poner al terminar la tanda.
  function drawSprite(index: number, x: number, y: number, rot: number, px: number): void {
    const sp = sprites[index];
    if (!sp) return;
    const k = (px / SPRITE_PX) * dpr;
    const cos = Math.cos(rot) * k;
    const sin = Math.sin(rot) * k;
    ctx!.setTransform(cos, sin, -sin, cos, x * dpr, y * dpr);
    ctx!.drawImage(sp.img, -sp.ox, -sp.oy, sp.w, sp.h);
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
      drawSprite(n.sprite, n.x, n.y, n.rot + Math.sin(n.life * 6) * 0.3, n.s * (1 + pulse * 0.4));
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function frame(t: number): void {
    if (document.hidden) {
      running = false;
      return;
    }
    const p = progress();
    // El aviso de «baja» se apaga en el primer cuarto del recorrido (lo lee el CSS). Se
    // escribe en el aviso y no en el hero, y solo cuando cambia, para no recalcular los
    // estilos de todo el hero en cada cuadro.
    const h = Math.round(Math.min(p, 0.25) * 100) / 100;
    if (h !== lastHint) {
      hint?.style.setProperty("--hero-p", String(h));
      lastHint = h;
    }
    const still = p === 0 && trail.length === 0 && pulse === 0;
    if (p >= 1 && trail.length === 0 && pulse === 0 && t - lastInput > AMBIENT_IDLE_MS) {
      running = false;
      return;
    }
    // Arriba del todo el logo está quieto: con un cuadro basta hasta que algo se mueva.
    if (still && drewStill) {
      running = false;
      return;
    }
    // Ya de fondo, el scroll no mueve las notas (el canvas está fijo): solo cuenta el vaivén,
    // que va a 30 cuadros mientras no haya estela ni pulso.
    if (p >= 1 && trail.length === 0 && pulse === 0 && t - lastDraw < AMBIENT_FRAME_MS) {
      requestAnimationFrame(frame);
      return;
    }
    lastDraw = t;
    ctx!.clearRect(0, 0, W, H);
    drawLogo(t, p);
    drawTrail();
    ctx!.globalAlpha = 1;
    drewStill = still;
    pulse *= 0.9;
    if (pulse < 0.001) pulse = 0;
    requestAnimationFrame(frame);
  }

  wake = () => {
    if (running || off || document.hidden) return;
    running = true;
    requestAnimationFrame(frame);
  };

  // La música (scripts/music.ts) avisa cada golpe; aquí late suave, como un pulso y no un flash.
  window.addEventListener("taki:beat", (e) => {
    if (off) return;
    const strength = (e as CustomEvent<{ strength: number }>).detail?.strength ?? 0;
    setPulse(BEAT_PULSE * strength);
  });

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
          sprite: spriteIndex(Math.random() < 0.5 ? 0 : 1, Math.floor(Math.random() * PALETTE.length)),
          s: 14 + Math.random() * 14,
          rot: Math.random() - 0.5,
        });
        drewStill = false;
        wake?.();
      },
      { passive: true },
    );
  }

  // Despierta el vaivén de fondo y le cuenta que alguien está mirando.
  const poke = () => {
    lastInput = performance.now();
    drewStill = false;
    wake?.();
  };

  // En iOS la barra de direcciones que aparece y se va al bajar dispara resize: si el logo no
  // se movió, solo se ajusta el canvas, sin volver a sortear las notas (saltaban de lugar).
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (off) return;
      sizeCanvas();
      if (keyOf(logoBox()) !== logoKey) build();
      else measure();
      poke();
    }, RESIZE_DEBOUNCE_MS);
  });
  // Si algo cambia el alto de la página sin cambiar la ventana (una imagen o una fuente que
  // llega tarde), el progreso se corre: se vuelve a medir el hero.
  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(() => {
      // Antes del primer armado no hay alto de ventana guardado: build() mide entonces.
      if (H === 0) return;
      measure();
      drewStill = false;
      wake?.();
    });
    ro.observe(hero);
    ro.observe(document.body);
  }
  window.addEventListener("scroll", poke, { passive: true });
  window.addEventListener("pointermove", poke, { passive: true });
  document.addEventListener("visibilitychange", poke);

  // Si piden movimiento reducido con la página abierta, el logo de notas se apaga y vuelve el fijo.
  const reducedMq = matchMedia("(prefers-reduced-motion: reduce)");
  reducedMq.addEventListener("change", () => {
    if (!reducedMq.matches) return;
    off = true;
    running = false;
    trail.length = 0;
    ctx.clearRect(0, 0, W, H);
    delete document.documentElement.dataset.heroLive;
  });

  // Se arma cuando la fuente ya cargó: con la de respaldo, los puntos dibujarían otras letras.
  // data-hero-live va antes de armar: con él se ve el canvas y así se puede medir.
  void document.fonts.ready.then(() => {
    if (off) return;
    document.documentElement.dataset.heroLive = "";
    build();
    poke();
  });
}
