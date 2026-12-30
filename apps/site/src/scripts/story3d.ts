// La historia de «Cómo funciona» en 3D: una TV y un celular de Three.js que giran con el
// scroll y pasan los clips reales de Taki en sus pantallas. Solo la carga boot.ts cuando
// el aparato aguanta efectos; si WebGL falla, se queda la versión de CSS de Story.astro.
// Las importaciones van con nombre para que Vite deje fuera lo que no se usa de Three.
import {
  AdditiveBlending,
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  LinearMipmapLinearFilter,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  VideoTexture,
  WebGLRenderer,
} from "three";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { color, fonts } from "@taki/design-tokens";
import { CLIPS, type Clip } from "../lib/clips";
import { fpsVerdict } from "../lib/enhance";
import { type Paint, PHONE_LOOK, SCREEN_ASPECT, TITANIUM, TITANIUM_SIDE, drawScreen } from "../lib/phone";
import { type Pose, storyPose, storyProgress, storyStep } from "../lib/story";

const DPR_MAX = 2;
const FOV = 30;
// La cámara mira al centro del escenario y un metro del mundo (en z = 0) mide lo mismo en
// píxeles que el ancho del escenario entre `frameW`: así las poses se leen como la versión de
// CSS de Story.astro (la TV ocupa el 80 % del ancho y el celular se monta adelante, abajo a la
// derecha) y al aparecer el canvas encima no se nota el cambio.
interface Layout {
  frameW: number;
  // Corrimientos en metros que se suman a las poses: en el celular la versión de CSS centra
  // más la TV y agranda el celular, y la 3D la copia.
  tv: [number, number];
  phone: [number, number];
  phoneScale: number;
  // El pie de CSS mide 12 px de alto y va a 10 px de la TV en cualquier ancho: en la TV
  // angosta del celular queda el doble de alto en proporción.
  stand: number;
}
const WIDE: Layout = { frameW: 2.0, tv: [0, 0], phone: [0, 0], phoneScale: 1.17, stand: 1 };
const NARROW: Layout = { frameW: 1.76, tv: [0.12, -0.09], phone: [-0.098, 0.114], phoneScale: 1.378, stand: 2 };
const FADE_MS = 350;
const REVEAL_MS = 600;

// Las medidas copian a los aparatos de CSS (story.css) en proporción al ancho: la TV con su
// marco de 10 px y esquinas de 14 px en 628 px, y un pie bajo y ancho debajo; el celular sale
// de lib/phone.ts, lo mismo que el de CSS.
const TV_W = 1.64;
const TV_BORDER = 0.026;
const TV_SCREEN_W = TV_W - TV_BORDER * 2;
const TV_SCREEN_H = (TV_SCREEN_W * 720) / 1280;
const TV = { w: TV_W, h: TV_SCREEN_H + TV_BORDER * 2, d: 0.05, r: 0.037, screenW: TV_SCREEN_W, screenH: TV_SCREEN_H };
const STAND = { w: TV_W * 0.26, h: 0.034, d: 0.05, gap: 0.026 };
const PHONE_W = 0.4;
const PHONE = {
  w: PHONE_W,
  h: PHONE_W * PHONE_LOOK.aspect,
  d: 0.04,
  r: PHONE_W * PHONE_LOOK.radius,
  edge: PHONE_W * PHONE_LOOK.edge,
  screenW: PHONE_W * PHONE_LOOK.screen.w,
  screenH: PHONE_W * PHONE_LOOK.screen.h,
  screenR: PHONE_W * PHONE_LOOK.screen.r,
};
// Lo que se pinta encima del clip del celular (isla, barras), en px de ancho del canvas.
const PHONE_CHROME_PX = 512;

const c = (name: keyof typeof color) => new Color(color[name]);

// Un rectángulo redondeado. Las esquinas del celular son arcos de círculo, como el
// border-radius del de CSS; las de la TV, curvas más cerradas (en sus esquinas chicas no se nota).
function roundedRectShape(w: number, h: number, r: number, circular = false): Shape {
  const x = -w / 2;
  const y = -h / 2;
  const s = new Shape();
  if (circular) {
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
    s.lineTo(x + w, y + h - r);
    s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
    s.lineTo(x + r, y + h);
    s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(x, y + r);
    s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
    return s;
  }
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// La pantalla con las UV de 0 a 1, para que el clip la llene sin estirarse ni salirse de las
// esquinas. Con `uv` el clip ocupa solo ese rectángulo (en coordenadas de la pantalla); fuera de
// él la textura repite su borde, que en el celular queda tapado por la barra de estado y la del
// navegador.
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
function screenGeometry(w: number, h: number, r: number, circular = false, uvRect: Rect = { x: -w / 2, y: -h / 2, w, h }): ShapeGeometry {
  const g = new ShapeGeometry(roundedRectShape(w, h, r, circular), 16);
  const uv = g.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - uvRect.x) / uvRect.w, (uv.getY(i) - uvRect.y) / uvRect.h);
  return g;
}

// El canto metálico del celular visto de frente: un anillo entre el borde y el marco negro,
// con el degradado diagonal de TITANIUM. Se arma a mano, con muchos puntos por lado, para que
// el degradado no se salte colores en los lados largos.
function ringGeometry(w: number, h: number, r: number, inset: number, stops: readonly [number, Color][]): BufferGeometry {
  const outer = roundedRectPoints(w, h, r);
  const inner = roundedRectPoints(w - inset * 2, h - inset * 2, r - inset);
  const n = outer.length;
  const pos = new Float32Array(n * 2 * 3);
  const col = new Float32Array(n * 2 * 3);
  const tmp = new Color();
  [outer, inner].forEach((pts, k) =>
    pts.forEach(([x, y], i) => {
      const at = (i * 2 + k) * 3;
      pos.set([x, y, 0], at);
      // Como «to bottom right» en CSS: 0 en la esquina de arriba a la izquierda, 1 en la de abajo a la derecha.
      gradientAt(stops, ((x + w / 2) / w + (h / 2 - y) / h) / 2, tmp);
      col.set([tmp.r, tmp.g, tmp.b], at);
    }),
  );
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c2, d] = [i * 2, i * 2 + 1, ((i + 1) % n) * 2, ((i + 1) % n) * 2 + 1];
    index.push(a, c2, b, b, c2, d);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("color", new BufferAttribute(col, 3));
  geo.setIndex(index);
  return geo;
}

// El contorno de un rectángulo con esquinas de círculo, con la misma cantidad de puntos por
// tramo en cualquier tamaño: así el contorno de afuera y el de adentro del anillo se corresponden.
function roundedRectPoints(w: number, h: number, r: number, perPiece = 24): [number, number][] {
  const [x0, x1, y0, y1] = [-w / 2 + r, w / 2 - r, -h / 2 + r, h / 2 - r];
  const pts: [number, number][] = [];
  const line = (ax: number, ay: number, bx: number, by: number) => {
    for (let i = 0; i < perPiece; i++) pts.push([ax + ((bx - ax) * i) / perPiece, ay + ((by - ay) * i) / perPiece]);
  };
  const arc = (cx: number, cy: number, from: number) => {
    for (let i = 0; i < perPiece; i++) {
      const a = from + ((Math.PI / 2) * i) / perPiece;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  line(x0, -h / 2, x1, -h / 2);
  arc(x1, y0, -Math.PI / 2);
  line(w / 2, y0, w / 2, y1);
  arc(x1, y1, 0);
  line(x1, h / 2, x0, h / 2);
  arc(x0, y1, Math.PI / 2);
  line(-w / 2, y1, -w / 2, y0);
  arc(x0, y0, Math.PI);
  return pts;
}

// El color en `t` de un degradado de varios tramos; mezcla en sRGB, como los degradados de CSS.
function gradientAt(stops: readonly [number, Color][], t: number, out: Color): Color {
  const i = stops.findIndex(([at]) => at >= Math.min(1, Math.max(0, t)));
  if (i <= 0) return out.copy(stops[Math.max(0, i)]![1]);
  const [a, ca] = stops[i - 1]!;
  const [b, cb] = stops[i]!;
  const end = cb.clone().convertLinearToSRGB();
  return out
    .copy(ca)
    .convertLinearToSRGB()
    .lerp(end, (t - a) / Math.max(1e-6, b - a))
    .convertSRGBToLinear();
}

function gradientTexture(draw: (g: CanvasRenderingContext2D, size: number) => void, size = 256): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// El brillo de color detrás de cada aparato: un degradado radial que se suma a la luz.
function glowTexture(hex: string): CanvasTexture {
  return gradientTexture((g, s) => {
    // Hacia el borde se vuelve transparente: con mezcla aditiva así no queda un cuadro.
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, hex);
    grad.addColorStop(1, "transparent");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });
}

// El reflejo del vidrio: una franja diagonal muy tenue, como la luz de una ventana.
function glareTexture(): CanvasTexture {
  return gradientTexture((g, s) => {
    const grad = g.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, "transparent");
    grad.addColorStop(0.28, color.ink);
    grad.addColorStop(0.5, "transparent");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }, 128);
}

// La isla, la barra de estado y la del navegador del celular (lib/phone.ts), en un canvas. Se
// vuelve a pintar cuando llega la letra de la página, para que el texto sea el mismo del CSS.
function phoneChromeTexture(maxAniso: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = PHONE_CHROME_PX;
  canvas.height = Math.round(PHONE_CHROME_PX * SCREEN_ASPECT);
  const g = canvas.getContext("2d")!;
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = maxAniso;
  const paint = () => {
    drawScreen(g, PHONE_CHROME_PX, fonts.sans);
    t.needsUpdate = true;
  };
  paint();
  void Promise.all([500, 600].map((w) => document.fonts?.load(`${w} 24px ${fonts.sans}`)))
    .then(paint)
    .catch(() => undefined);
  return t;
}

interface Screen {
  clips: Clip[];
  videos: HTMLVideoElement[];
  videoTex: (VideoTexture | undefined)[];
  posters: Texture[];
  layers: [Mesh<ShapeGeometry, MeshBasicMaterial>, Mesh<ShapeGeometry, MeshBasicMaterial>];
  active: number;
  fade: number;
}

function makeVideo(clip: Clip): HTMLVideoElement {
  const v = document.createElement("video");
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.preload = "none";
  // iOS solo deja reproducir solo si el atributo está en el elemento, no basta la propiedad.
  v.setAttribute("muted", "");
  v.setAttribute("playsinline", "");
  for (const [src, type] of [
    [clip.webm, "video/webm"],
    [clip.mp4, "video/mp4"],
  ] as const) {
    const s = document.createElement("source");
    s.src = src;
    s.type = type;
    v.append(s);
  }
  return v;
}

export interface Story3dOptions {
  // Sin dato de memoria (Safari, todo iOS) no se sabe si el celular aguanta: la 3D mide sus
  // primeros cuadros y, si no llega a ~50 por segundo, se apaga y vuelve la versión de CSS.
  fpsProbe: boolean;
}

// Se vuelve a la versión de CSS de Story.astro: la marca que lee su script para encender sus videos.
function fallBackToCss(): void {
  document.documentElement.dataset.enhance = "off";
}

export function startStory3d(opts: Story3dOptions = { fpsProbe: false }): void {
  const section = document.querySelector<HTMLElement>("[data-story]");
  const pin = section?.querySelector<HTMLElement>(".pin");
  const stage = section?.querySelector<HTMLElement>("[data-story-stage]");
  if (!section || !pin || !stage) return;

  const canvas = document.createElement("canvas");
  canvas.className = "story-canvas";
  canvas.dataset.testid = "story-canvas";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.opacity = "0";

  // Todo el armado va en un try: si algo falla (WebGL, un shader en un driver raro, un canvas
  // 2D que no responde), la página no se queda a medias con la 3D prometida y sin videos.
  let scene3d: Scene3d;
  try {
    scene3d = buildScene(canvas);
  } catch (e) {
    console.warn("La historia 3D no pudo armarse; se queda la versión sin 3D.", e);
    fallBackToCss();
    return;
  }
  run(section, pin, stage, canvas, scene3d, opts);
}

type Scene3d = ReturnType<typeof buildScene>;

function buildScene(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  try {
    return buildSceneWith(renderer);
  } catch (e) {
    // El contexto ya existe: se suelta, que el navegador deja tener pocos.
    renderer.dispose();
    renderer.forceContextLoss();
    throw e;
  }
}

function buildSceneWith(renderer: WebGLRenderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX));
  // Sin tone mapping ni reflejos de colores: los marcos se ven como los de CSS, gris mate, y
  // las pantallas (sin luz) dan los colores exactos de los clips.
  renderer.toneMapping = NoToneMapping;
  // Transparente: el color no se ve, pero sale de los tokens como todos.
  renderer.setClearColor(c("surface-0"), 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Luz neutra: la ambiente deja el frente casi en su color y la de arriba a la izquierda
  // aclara un poco los bordes de arriba y oscurece los de abajo, para que se note el volumen.
  scene.add(new AmbientLight(c("ink"), 1.8));
  const key = new DirectionalLight(c("ink"), 1.1);
  key.position.set(-1.5, 3, 2.5);
  scene.add(key);

  // Los grises de los marcos y el pie de story.css, mate. CSS mezcla con color-mix en sRGB;
  // Color.lerp mezcla en lineal y sale más claro, por eso se mezcla en sRGB y se vuelve.
  const mixSrgb = (a: Color, b: Color, t: number) => a.convertLinearToSRGB().lerp(b.convertLinearToSRGB(), t).convertSRGBToLinear();
  const matte = (inkShare: number) =>
    new MeshStandardMaterial({ color: mixSrgb(c("surface-0"), c("ink"), inkShare), roughness: 0.85, metalness: 0 });
  const tvFrame = matte(0.12);
  // El canto, un poco más claro: hace del borde fino de 1 px (--line) que rodea al marco.
  const tvRim = matte(0.2);
  // El pie lleva el degradado del de CSS: claro arriba y oscuro abajo, con el tinte rosado del
  // brillo de la TV que le cae encima.
  const standMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const standTop = mixSrgb(mixSrgb(c("surface-0"), c("ink"), 0.28), c("brand"), 0.18);
  const standBottom = mixSrgb(c("surface-0"), c("brand"), 0.14);
  // El celular: marco negro de frente, canto de titanio y botones del mismo metal.
  const paint = (p: Paint) => (p.b ? mixSrgb(c(p.a), c(p.b), p.t!) : c(p.a));
  const phoneBezel = matte(0);
  const titanium = new MeshStandardMaterial({ color: paint(TITANIUM_SIDE), roughness: 0.4, metalness: 0.3 });
  const glare = glareTexture();

  const loader = new TextureLoader();
  function posterTexture(clip: Clip): Texture {
    const t = loader.load(clip.poster);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  }

  // `phone` lleva el clip en su rectángulo (lib/phone.ts) y, encima, lo que pinta `overlay`.
  function buildScreen(
    clips: Clip[],
    w: number,
    h: number,
    r: number,
    z: number,
    phone?: { clip: Rect; overlay: Texture },
  ): { screen: Screen; group: Group } {
    const group = new Group();
    const geo = screenGeometry(w, h, r, Boolean(phone), phone?.clip);
    const plain = phone ? screenGeometry(w, h, r, true) : geo;
    const posters = clips.map(posterTexture);
    const mk = (order: number, dz: number) => {
      const m = new Mesh(geo, new MeshBasicMaterial({ map: posters[0]!, toneMapped: false, transparent: true }));
      m.position.z = z + dz;
      m.renderOrder = order;
      group.add(m);
      return m;
    };
    const layers: Screen["layers"] = [mk(2, 0), mk(3, 0.0006)];
    layers[1].material.opacity = 0;
    if (phone) {
      const chrome = new Mesh(
        plain,
        new MeshBasicMaterial({ map: phone.overlay, transparent: true, depthWrite: false, toneMapped: false }),
      );
      chrome.material.userData.keepTransparent = true;
      chrome.position.z = z + 0.0012;
      chrome.renderOrder = 4;
      group.add(chrome);
    }
    const shine = new Mesh(
      plain,
      new MeshBasicMaterial({
        map: glare,
        blending: AdditiveBlending,
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    shine.position.z = z + 0.0018;
    shine.renderOrder = 5;
    group.add(shine);
    return {
      group,
      screen: { clips, videos: clips.map(makeVideo), videoTex: clips.map(() => undefined), posters, layers, active: 0, fade: 1 },
    };
  }

  function glow(hex: string, w: number, h: number, z: number): Mesh {
    const m = new Mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({
        map: glowTexture(hex),
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
        toneMapped: false,
      }),
    );
    m.position.z = z;
    m.renderOrder = 0;
    return m;
  }

  // Un cuerpo con esquinas redondeadas y un poco de bisel: el frente es el marco y el canto,
  // el borde más claro.
  function slab(w: number, h: number, d: number, r: number, front: Material, side: Material, circular = false): Mesh {
    const bevel = Math.min(0.006, d / 4);
    const geo = new ExtrudeGeometry(roundedRectShape(w - bevel * 2, h - bevel * 2, r - bevel, circular), {
      depth: d - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
      curveSegments: 12,
    });
    geo.center();
    const m = new Mesh(geo, [front, side]);
    m.renderOrder = 1;
    return m;
  }

  // La TV, como la de CSS: pantalla con marco gris mate y, debajo, un pie bajo y ancho.
  const tv = new Group();
  const tvBody = slab(TV.w, TV.h, TV.d, TV.r, tvFrame, tvRim);
  // El pie va de frente, como la pastilla de CSS: un bloque bajo con el frente plano y las
  // esquinas redondas (una caja redondeada entera se veía como una raya oscura).
  const stand = slab(STAND.w, STAND.h, STAND.d, STAND.h * 0.45, standMat, standMat);
  shadeVertically(stand.geometry, standTop, standBottom);
  function placeStand(k: number): void {
    stand.scale.y = k;
    stand.position.set(0, -TV.h / 2 - (STAND.gap + STAND.h / 2) * k, 0);
  }
  const tvScr = buildScreen([CLIPS.tvWelcome, CLIPS.tvSing], TV.screenW, TV.screenH, TV.r - TV_BORDER, TV.d / 2 + 0.0008);
  tv.add(glow(color.brand, 4.2, 3, -0.35), tvBody, stand, tvScr.group);
  scene.add(tv);

  // El celular, como el de CSS: marco negro fino, canto de titanio con su degradado, botones a
  // los costados y, en la pantalla, el clip con la isla y las barras encima.
  const phone = new Group();
  const phoneBody = slab(PHONE.w, PHONE.h, PHONE.d, PHONE.r, phoneBezel, titanium, true);
  const ring = new Mesh(
    ringGeometry(
      PHONE.w,
      PHONE.h,
      PHONE.r,
      PHONE.edge,
      TITANIUM.map(([at, p]) => [at, paint(p)]),
    ),
    new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  );
  ring.position.z = PHONE.d / 2 + 0.0006;
  ring.renderOrder = 1;
  const buttons = new Group();
  const btnDepth = PHONE_W * PHONE_LOOK.buttons.depth;
  for (const [side, spans] of [
    [-1, PHONE_LOOK.buttons.left],
    [1, PHONE_LOOK.buttons.right],
  ] as const) {
    for (const [from, to] of spans) {
      const b = new Mesh(new BoxGeometry(btnDepth * 2, (to - from) * PHONE.h, PHONE.d * 0.4), titanium);
      b.position.set((side * PHONE.w) / 2, PHONE.h / 2 - ((from + to) / 2) * PHONE.h, 0);
      buttons.add(b);
    }
  }
  const chrome = phoneChromeTexture(maxAniso);
  const clip = PHONE_LOOK.clip;
  const sw = PHONE.screenW;
  const phoneScr = buildScreen([CLIPS.phoneJoin, CLIPS.phoneAdd], PHONE.screenW, PHONE.screenH, PHONE.screenR, PHONE.d / 2 + 0.0008, {
    clip: { x: -sw / 2 + clip.x * sw, y: PHONE.screenH / 2 - (clip.y + clip.h) * sw, w: clip.w * sw, h: clip.h * sw },
    overlay: chrome,
  });
  phone.add(glow(color["brand-2"], 1.6, 2.3, -0.25), buttons, phoneBody, ring, phoneScr.group);
  scene.add(phone);

  const screens = [tvScr.screen, phoneScr.screen];
  const tvMaterials = collectMaterials(tv);
  const phoneMaterials = collectMaterials(phone);
  return { renderer, scene, camera, maxAniso, tv, phone, placeStand, tvScr, phoneScr, screens, tvMaterials, phoneMaterials };
}

function run(
  section: HTMLElement,
  pin: HTMLElement,
  stage: HTMLElement,
  canvas: HTMLCanvasElement,
  s3: Scene3d,
  opts: Story3dOptions,
): void {
  const { renderer, scene, camera, maxAniso, tv, phone, placeStand, tvScr, phoneScr, screens, tvMaterials, phoneMaterials } = s3;
  const reducedMq = matchMedia("(prefers-reduced-motion: reduce)");
  // Cuántos videos de la 3D corren; lo lee la e2e para saber que, apagada la 3D, ninguno sigue.
  const countPlaying = () => {
    section.dataset.videos3d = String(screens.reduce((n, s) => n + s.videos.filter((v) => !v.paused).length, 0));
  };
  for (const s of screens) {
    for (const v of s.videos) {
      v.addEventListener("play", countPlaying);
      v.addEventListener("pause", countPlaying);
    }
  }
  const lenis = smoothScroll();
  // Para las e2e: desde aquí la 3D y Lenis ya escuchan el scroll («off» si se apagó).
  section.dataset.story3d = "on";

  // ── Video: solo corre el clip que se ve; el otro espera en pausa sin descargarse. ──
  function useVideo(s: Screen, i: number): Texture {
    const v = s.videos[i]!;
    if (!s.videoTex[i]) {
      v.preload = "auto";
      v.load();
      v.addEventListener(
        "playing",
        () => {
          const t = new VideoTexture(v);
          t.colorSpace = SRGBColorSpace;
          // Con mipmaps y filtro anisotrópico la letra del clip se lee aunque la pantalla gire.
          t.generateMipmaps = true;
          t.minFilter = LinearMipmapLinearFilter;
          t.anisotropy = maxAniso;
          s.videoTex[i] = t;
        },
        { once: true },
      );
    }
    return s.videoTex[i] ?? s.posters[i]!;
  }

  function playActive(on: boolean): void {
    for (const s of screens) {
      s.videos.forEach((v, i) => {
        if (on && !dead && i === s.active && !reducedMq.matches) {
          useVideo(s, i);
          if (v.paused) void v.play().catch(() => undefined);
        } else if (!v.paused) v.pause();
      });
    }
  }

  function setActive(s: Screen, i: number): void {
    if (s.active === i) return;
    // La capa de atrás se queda con el clip que se va y la de adelante aparece con el nuevo.
    if (s.layers[1].material.opacity > 0.5 && s.layers[1].material.map) setMap(s.layers[0].material, s.layers[1].material.map);
    s.active = i;
    s.fade = 0;
  }

  // ── Escena y cámara ──
  let target = 0;
  let current = 0;
  let width = 0;
  let height = 0;
  let layout = WIDE;

  // La cámara mira al centro del escenario aunque el canvas cubra toda la sección fija:
  // se descentra con setViewOffset y así los aparatos pueden asomarse fuera del escenario
  // sin cortarse en su borde.
  function fit(): void {
    if (dead) return;
    const pr = pin.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    width = Math.max(1, pr.width);
    height = Math.max(1, pr.height);
    // El DPR se vuelve a leer: al pasar la ventana a otra pantalla puede cambiar.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX));
    renderer.setSize(width, height, false);
    const cx = sr.left - pr.left + sr.width / 2;
    const cy = sr.top - pr.top + sr.height / 2;
    const fw = 2 * Math.max(cx, width - cx);
    const fh = 2 * Math.max(cy, height - cy);
    camera.aspect = fw / fh;
    camera.setViewOffset(fw, fh, fw / 2 - cx, fh / 2 - cy, width, height);
    layout = sr.width / Math.max(1, sr.height) < 1.2 || sr.width < 520 ? NARROW : WIDE;
    placeStand(layout.stand);
    const pxPerM = Math.max(sr.width / layout.frameW, 1);
    const dist = fh / (2 * Math.tan((FOV * Math.PI) / 360) * pxPerM);
    camera.position.set(0, 0, dist);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    readScroll();
  }

  // El scroll solo escribe el avance; el dibujo va en requestAnimationFrame.
  function readScroll(): void {
    // El borde de la sección se mide cada vez, como en Story.astro: si se guarda al ajustar el
    // canvas y luego cambia el alto de lo de arriba (fuentes, imágenes), la 3D se queda en
    // otro paso que el texto.
    const top = section.getBoundingClientRect().top + window.scrollY;
    target = storyProgress(window.scrollY, top, section.offsetHeight, window.innerHeight);
  }

  function apply(p: Pose, t: number, dt: number): void {
    // Un vaivén mínimo para que se sientan vivos aunque no muevas el scroll.
    const sway = Math.sin(t / 2600) * 0.018;
    const bob = Math.sin(t / 1900) * 0.008;
    tv.position.set(p.tv.x + layout.tv[0], p.tv.y + layout.tv[1], p.tv.z);
    tv.rotation.set(p.tv.rx, p.tv.ry + sway, 0);
    tv.scale.setScalar(p.tv.s);
    phone.position.set(p.phone.x + layout.phone[0], p.phone.y + layout.phone[1] + bob, p.phone.z);
    phone.rotation.set(0, p.phone.ry - sway * 0.6, p.phone.rz);
    // El celular va más grande que en la vida real: si no, su pantalla no se lee junto a la TV.
    phone.scale.setScalar(layout.phoneScale * p.phone.s);
    setOpacity(tvMaterials, p.tv.opacity);
    setOpacity(phoneMaterials, p.phone.opacity);
    phone.visible = p.phone.opacity > 0.01;
    for (const s of screens) {
      const tex = s.videoTex[s.active] ?? s.posters[s.active]!;
      s.fade = Math.min(1, s.fade + dt / FADE_MS);
      setMap(s.layers[1].material, tex);
      const o = s === tvScr.screen ? p.tv.opacity : p.phone.opacity;
      s.layers[1].material.opacity = s.fade * o;
      s.layers[0].material.opacity = o;
      if (s.fade >= 1) setMap(s.layers[0].material, tex);
    }
  }

  let running = false;
  let raf = 0;
  let last = 0;
  let step = -1;
  // Hasta que el canvas entra a la página no se dibuja nada (ni en un canvas de 300×150 fuera del DOM).
  let mounted = false;
  let dead = false;
  let probe: number[] | undefined = opts.fpsProbe ? [] : undefined;

  function frame(t: number): void {
    raf = requestAnimationFrame(frame);
    if (probe && last) {
      probe.push(t - last);
      const verdict = fpsVerdict(probe);
      if (verdict === "drop") return shutdown("La historia 3D va lenta en este aparato; vuelve la versión sin 3D.");
      if (verdict === "keep") probe = undefined;
    }
    const dt = last ? Math.min(64, t - last) : 16;
    last = t;
    current += (target - current) * Math.min(1, dt / 90);
    if (Math.abs(target - current) < 1e-4) current = target;
    const next = storyStep(current);
    if (next !== step) {
      step = next;
      setActive(tvScr.screen, step === 2 ? 1 : 0);
      setActive(phoneScr.screen, step === 2 ? 1 : 0);
      playActive(true);
    }
    const pose = storyPose(current);
    try {
      apply(pose, t, dt);
      renderer.render(scene, camera);
    } catch (e) {
      return shutdown("La historia 3D falló al dibujar; vuelve la versión sin 3D.", e);
    }
    if (reveal < 1) stepReveal(pose, dt);
  }

  // ── La aparición: el canvas sube sobre los aparatos de CSS, que están en la misma pose. ──
  // Si solo subiera el canvas, donde los aparatos son semitransparentes (la entrada) las dos
  // capas se sumarían y la TV se vería más clara un momento. Con el canvas en f y el aparato
  // en o, la capa de CSS va en (1 - f) / (1 - f·o): así lo que se ve se queda en o todo el rato.
  let reveal = 1;
  function stepReveal(p: Pose, dt: number): void {
    reveal = Math.min(1, reveal + dt / REVEAL_MS);
    if (reveal >= 1) return finishReveal();
    const f = 1 - (1 - reveal) ** 2;
    const under = (o: number) => ((1 - f) / Math.max(1e-3, 1 - f * o)).toFixed(4);
    canvas.style.opacity = f.toFixed(4);
    section.style.setProperty("--story-css-tv", under(p.tv.opacity));
    section.style.setProperty("--story-css-phone", under(p.phone.opacity));
  }
  function finishReveal(): void {
    reveal = 1;
    canvas.style.opacity = "1";
    section.style.removeProperty("--story-css-tv");
    section.style.removeProperty("--story-css-phone");
    section.setAttribute("data-3d", "");
  }

  let visible = false;
  function sync(): void {
    const should = mounted && !dead && visible && !document.hidden;
    if (should === running) return;
    running = should;
    if (running) {
      last = 0;
      readScroll();
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
      // Fuera de la vista nadie ve la aparición: se termina de una.
      if (reveal < 1) finishReveal();
    }
    playActive(running);
  }

  // Apaga la 3D para siempre (contexto perdido, va lenta, falló o pidieron movimiento
  // reducido): suelta todo lo que la despertaba, para los videos y deja de bajarlos, y
  // devuelve la sección a los aparatos de CSS.
  function shutdown(reason: string, error?: unknown): void {
    if (dead) return;
    dead = true;
    console.warn(reason, error ?? "");
    running = false;
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
    window.removeEventListener("scroll", readScroll);
    document.removeEventListener("visibilitychange", sync);
    reducedMq.removeEventListener("change", onReducedChange);
    for (const sc of screens) {
      for (const v of sc.videos) {
        v.pause();
        v.replaceChildren();
        v.removeAttribute("src");
        v.load();
      }
    }
    // load() descarta el evento «pause» que quedaba en cola: la cuenta se pone aquí.
    countPlaying();
    renderer.dispose();
    lenis?.destroy();
    reveal = 1;
    section.style.removeProperty("--story-css-tv");
    section.style.removeProperty("--story-css-phone");
    section.removeAttribute("data-3d");
    canvas.remove();
    section.dataset.story3d = "off";
    fallBackToCss();
  }

  function onReducedChange(): void {
    if (reducedMq.matches) shutdown("Se pidió movimiento reducido; la historia vuelve a la versión sin 3D.");
  }

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    shutdown("La historia 3D perdió el contexto WebGL; vuelve la versión sin 3D.");
  });

  window.addEventListener("scroll", readScroll, { passive: true });
  const ro = new ResizeObserver(() => fit());
  ro.observe(pin);
  document.addEventListener("visibilitychange", sync);
  reducedMq.addEventListener("change", onReducedChange);
  const io = new IntersectionObserver(
    ([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      sync();
    },
    { rootMargin: "50px 0px" },
  );
  io.observe(section);
  watchDpr();

  // Si la ventana pasa a una pantalla con otra densidad sin cambiar de tamaño, el
  // ResizeObserver no se entera: esto sí.
  function watchDpr(): void {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener(
      "change",
      () => {
        if (dead) return;
        fit();
        watchDpr();
      },
      { once: true },
    );
  }

  // El canvas aparece cuando las primeras imágenes ya están en las pantallas: así no se ve
  // una TV negra que de pronto se llena. El bucle arranca recién aquí.
  const first = [tvScr.screen.posters[0]!, phoneScr.screen.posters[0]!];
  void Promise.all(first.map((t) => (t.image ? Promise.resolve() : waitTexture(t)))).finally(() => {
    if (dead) return;
    try {
      pin.prepend(canvas);
      fit();
      current = target;
      apply(storyPose(current), performance.now(), 16);
      renderer.render(scene, camera);
    } catch (e) {
      return shutdown("La historia 3D falló al dibujar; vuelve la versión sin 3D.", e);
    }
    mounted = true;
    reveal = 0;
    sync();
    if (!running) finishReveal();
  });
}

// Lenis suaviza la rueda en toda la página, y solo existe si la historia 3D armó: sin 3D
// (o sin historia) el scroll es el nativo. En pantallas táctiles no se crea: ahí Lenis deja
// el scroll nativo igual y solo sumaría un requestAnimationFrame que nunca para.
function smoothScroll(): Lenis | undefined {
  if (matchMedia("(pointer: coarse)").matches) return undefined;
  const lenis = new Lenis({ autoRaf: true });
  // Los enlaces a una sección (#como-funciona) bajan con Lenis y, al llegar, le pasan el
  // foco: el siguiente Tab sigue desde ahí, como con un enlace normal.
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href*='#']") as HTMLAnchorElement | null;
    if (!a || a.origin !== location.origin || a.pathname !== location.pathname || !a.hash) return;
    const target = document.getElementById(decodeURIComponent(a.hash.slice(1)));
    if (!target) return;
    e.preventDefault();
    history.pushState(null, "", a.hash);
    lenis.scrollTo(target, { onComplete: () => target.focus({ preventScroll: true }) });
  });
  return lenis;
}

// Espera a que llegue la imagen, pero no más de 3 s: con la red lenta mejor ver la TV ya.
function waitTexture(t: Texture): Promise<void> {
  const deadline = performance.now() + 3000;
  return new Promise((resolve) => {
    const check = () => {
      const ready = t.image && (t.image as HTMLImageElement).complete;
      if (ready || performance.now() > deadline) resolve();
      else setTimeout(check, 50);
    };
    check();
  });
}

// Three decodifica el sRGB de un VideoTexture en el shader, y decide eso al compilar el
// material: si el material nació con el póster y luego recibe el video sin recompilar, el
// clip se ve sin decodificar, lechoso y sin contraste. Por eso se recompila al cambiar de
// póster a video (o al revés); entre dos videos o dos pósteres no hace falta.
function setMap(m: MeshBasicMaterial, tex: Texture): void {
  if (m.map === tex) return;
  if (Boolean((m.map as VideoTexture | null)?.isVideoTexture) !== Boolean((tex as VideoTexture).isVideoTexture)) m.needsUpdate = true;
  m.map = tex;
}

// Pinta los vértices de arriba con un color y los de abajo con otro, para un degradado vertical.
function shadeVertically(geo: BufferGeometry, top: Color, bottom: Color): void {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const tmp = new Color();
  for (let i = 0; i < pos.count; i++) {
    tmp.copy(bottom).lerp(top, (pos.getY(i) - min.y) / Math.max(1e-6, max.y - min.y));
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  geo.setAttribute("color", new BufferAttribute(colors, 3));
}

function collectMaterials(root: Group): Material[] {
  const out = new Set<Material>();
  root.traverse((o) => {
    const m = (o as Mesh).material;
    if (!m) return;
    for (const x of Array.isArray(m) ? m : [m]) out.add(x);
  });
  return [...out];
}

// Cada material guarda su opacidad propia (el reflejo y el brillo son tenues) y la
// multiplica por la del aparato mientras aparece. Las capas de las pantallas las ajusta
// apply() después, porque además hacen el fundido entre clips.
const baseOpacity = new WeakMap<Material, number>();
function setOpacity(list: Material[], o: number): void {
  for (const m of list) {
    if (!baseOpacity.has(m)) baseOpacity.set(m, m.opacity);
    const base = baseOpacity.get(m)!;
    // Los opacos solo pasan a transparentes mientras aparecen: si no, se ordenan siempre
    // como transparentes. Three compila distinto un material opaco, así que se recompila.
    const transparent = o < 1 || base < 1 || m.userData.keepTransparent === true;
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.needsUpdate = true;
    }
    m.opacity = base * o;
  }
}
