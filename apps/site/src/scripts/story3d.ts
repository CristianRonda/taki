// La historia de «Cómo funciona» en 3D: una TV y un celular de Three.js que giran con el
// scroll y pasan los clips reales de Taki en sus pantallas. Solo la carga boot.ts cuando
// el aparato aguanta efectos; si WebGL falla, se queda la versión de CSS de Story.astro.
// Las importaciones van con nombre para que Vite deje fuera lo que no se usa de Three.
import {
  AdditiveBlending,
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  VideoTexture,
  WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { color } from "@taki/design-tokens";
import { CLIPS, type Clip } from "../lib/clips";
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
}
const WIDE: Layout = { frameW: 2.0, tv: [0, 0], phone: [0, 0], phoneScale: 1.08 };
const NARROW: Layout = { frameW: 1.76, tv: [0.12, -0.09], phone: [-0.15, 0.18], phoneScale: 1.55 };
const FADE_MS = 350;
const REVEAL_MS = 600;

const TV = { w: 1.64, h: 0.96, d: 0.05, screenW: 1.585, screenY: 0.012 };
const PHONE = { w: 0.4, h: 0.66, d: 0.036, r: 0.058, screenW: 0.372 };

const c = (name: keyof typeof color) => new Color(color[name]);

// Un rectángulo redondeado con las UV de 0 a 1, para que el clip llene la pantalla sin
// estirarse ni salirse de las esquinas.
function roundedRectShape(w: number, h: number, r: number): Shape {
  const x = -w / 2;
  const y = -h / 2;
  const s = new Shape();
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

function screenGeometry(w: number, h: number, r: number): ShapeGeometry {
  const g = new ShapeGeometry(roundedRectShape(w, h, r), 10);
  const uv = g.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + w / 2) / w, (uv.getY(i) + h / 2) / h);
  return g;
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

// Un cuarto oscuro con paneles de luz rosada, celeste y lila: es lo que reflejan los
// bordes y el vidrio de los aparatos, y así brillan con los colores de la marca.
function brandEnvironment(renderer: WebGLRenderer): Texture {
  const env = new Scene();
  const room = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial({ color: c("surface-0"), side: BackSide }));
  env.add(room);
  const panel = (hex: Color, intensity: number, w: number, h: number, pos: [number, number, number]) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: hex.multiplyScalar(intensity) }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(c("brand"), 3, 2.5, 4, [-4.5, 0.5, 0.5]);
  panel(c("brand-2"), 3, 2.5, 4, [4.5, 0, 0.5]);
  panel(c("brand-3"), 2, 6, 1.5, [0, 4.5, -1]);
  panel(c("ink"), 1.2, 3, 1, [0, 2, 4.5]);
  const pmrem = new PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.04).texture;
  pmrem.dispose();
  return tex;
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

export function startStory3d(): void {
  const section = document.querySelector<HTMLElement>("[data-story]");
  const pin = section?.querySelector<HTMLElement>(".pin");
  const stage = section?.querySelector<HTMLElement>("[data-story-stage]");
  if (!section || !pin || !stage) return;

  // Lenis suaviza la rueda en toda la página; en pantallas táctiles deja el scroll nativo.
  new Lenis({ autoRaf: true, anchors: true });

  const canvas = document.createElement("canvas");
  canvas.className = "story-canvas";
  canvas.dataset.testid = "story-canvas";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.opacity = "0";

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (e) {
    console.warn("La historia 3D no pudo crear WebGL; se queda la versión sin 3D.", e);
    document.documentElement.dataset.enhance = "off";
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  scene.environment = brandEnvironment(renderer);
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  scene.add(new HemisphereLight(c("brand-3"), c("surface-0"), 0.5));
  const key = new DirectionalLight(c("ink"), 1.4);
  key.position.set(-2, 3, 4);
  scene.add(key);
  // Luces de borde desde atrás: dibujan el contorno de los aparatos en rosado y celeste.
  const rimPink = new DirectionalLight(c("brand"), 3);
  rimPink.position.set(-4, 1.5, -3);
  const rimCyan = new DirectionalLight(c("brand-2"), 3);
  rimCyan.position.set(4, 0.5, -3);
  scene.add(rimPink, rimCyan);

  const bodyColor = c("surface-0").lerp(c("ink"), 0.07);
  const glassColor = c("surface-0").lerp(c("ink"), 0.02);
  const shell = new MeshPhysicalMaterial({
    color: bodyColor,
    metalness: 0.65,
    roughness: 0.34,
    clearcoat: 0.6,
    clearcoatRoughness: 0.25,
  });
  const glass = new MeshPhysicalMaterial({ color: glassColor, metalness: 0.1, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 });
  const metal = new MeshPhysicalMaterial({ color: c("surface-0").lerp(c("ink"), 0.3), metalness: 1, roughness: 0.28 });
  // Cada aparato con sus propias copias: la opacidad de uno no puede tocar al otro.
  const phoneFrame = metal.clone();
  const glare = glareTexture();

  const loader = new TextureLoader();
  function posterTexture(clip: Clip): Texture {
    const t = loader.load(clip.poster);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  }

  function buildScreen(clips: Clip[], w: number, h: number, r: number, z: number): { screen: Screen; group: Group } {
    const group = new Group();
    const geo = screenGeometry(w, h, r);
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
    const shine = new Mesh(
      geo,
      new MeshBasicMaterial({
        map: glare,
        blending: AdditiveBlending,
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    shine.position.z = z + 0.0012;
    shine.renderOrder = 4;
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

  // La TV: un panel delgado con el marco oscuro, la caja de atrás, el pie y la luz de encendido.
  const tv = new Group();
  const tvBody = new Mesh(new RoundedBoxGeometry(TV.w, TV.h, TV.d, 4, 0.02), shell);
  tvBody.renderOrder = 1;
  const tvBack = new Mesh(new RoundedBoxGeometry(TV.w * 0.72, TV.h * 0.7, 0.07, 3, 0.02), shell);
  tvBack.position.set(0, 0.02, -0.05);
  const neck = new Mesh(new RoundedBoxGeometry(0.1, 0.15, 0.03, 2, 0.01), metal);
  neck.position.set(0, -TV.h / 2 - 0.07, -0.05);
  const foot = new Mesh(new RoundedBoxGeometry(0.58, 0.022, 0.24, 3, 0.01), metal);
  foot.position.set(0, -TV.h / 2 - 0.15, -0.04);
  const led = new Mesh(new CircleGeometry(0.0045, 16), new MeshBasicMaterial({ color: c("brand"), toneMapped: false, transparent: true }));
  led.position.set(0, -TV.h / 2 + 0.014, TV.d / 2 + 0.0005);
  const tvScreenH = (TV.screenW * CLIPS.tvWelcome.height) / CLIPS.tvWelcome.width;
  const tvScr = buildScreen([CLIPS.tvWelcome, CLIPS.tvSing], TV.screenW, tvScreenH, 0.008, TV.d / 2 + 0.0008);
  tvScr.group.position.y = TV.screenY;
  tv.add(glow(color.brand, 4.2, 3, -0.35), tvBody, tvBack, neck, foot, led, tvScr.group);
  scene.add(tv);

  // El celular: vidrio negro al frente, marco de metal, cámara atrás y botones de lado.
  const phone = new Group();
  const bevel = 0.006;
  const phoneGeo = new ExtrudeGeometry(roundedRectShape(PHONE.w - bevel * 2, PHONE.h - bevel * 2, PHONE.r - bevel), {
    depth: PHONE.d - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  phoneGeo.center();
  const phoneBody = new Mesh(phoneGeo, [glass, phoneFrame]);
  phoneBody.renderOrder = 1;
  const phoneScreenH = (PHONE.screenW * CLIPS.phoneJoin.height) / CLIPS.phoneJoin.width;
  const phoneScr = buildScreen([CLIPS.phoneJoin, CLIPS.phoneAdd], PHONE.screenW, phoneScreenH, PHONE.r - 0.016, PHONE.d / 2 + 0.0008);
  const island = new Mesh(
    screenGeometry(0.086, 0.022, 0.011),
    new MeshBasicMaterial({ color: c("surface-0"), toneMapped: false, transparent: true }),
  );
  island.position.set(0, phoneScreenH / 2 - 0.024, PHONE.d / 2 + 0.0026);
  island.renderOrder = 5;
  const bump = new Mesh(new RoundedBoxGeometry(0.15, 0.15, 0.012, 3, 0.005), phoneFrame);
  bump.position.set(-PHONE.w / 2 + 0.1, PHONE.h / 2 - 0.1, -PHONE.d / 2 - 0.004);
  const button = (x: number, y: number, h: number) => {
    const b = new Mesh(new RoundedBoxGeometry(0.008, h, 0.012, 2, 0.003), phoneFrame);
    b.position.set(x, y, 0);
    return b;
  };
  phone.add(
    glow(color["brand-2"], 1.5, 1.8, -0.25),
    phoneBody,
    phoneScr.group,
    island,
    bump,
    button(PHONE.w / 2 + 0.002, 0.12, 0.09),
    button(-PHONE.w / 2 - 0.002, 0.15, 0.05),
    button(-PHONE.w / 2 - 0.002, 0.08, 0.05),
  );
  scene.add(phone);

  const screens = [tvScr.screen, phoneScr.screen];
  const tvMaterials = collectMaterials(tv);
  const phoneMaterials = collectMaterials(phone);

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
        if (on && i === s.active && !reduced()) {
          useVideo(s, i);
          if (v.paused) void v.play().catch(() => undefined);
        } else if (!v.paused) v.pause();
      });
    }
  }

  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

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
    const pr = pin!.getBoundingClientRect();
    const sr = stage!.getBoundingClientRect();
    width = Math.max(1, pr.width);
    height = Math.max(1, pr.height);
    renderer.setSize(width, height, false);
    const cx = sr.left - pr.left + sr.width / 2;
    const cy = sr.top - pr.top + sr.height / 2;
    const fw = 2 * Math.max(cx, width - cx);
    const fh = 2 * Math.max(cy, height - cy);
    camera.aspect = fw / fh;
    camera.setViewOffset(fw, fh, fw / 2 - cx, fh / 2 - cy, width, height);
    layout = sr.width / Math.max(1, sr.height) < 1.2 || sr.width < 520 ? NARROW : WIDE;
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
    const top = section!.getBoundingClientRect().top + window.scrollY;
    target = storyProgress(window.scrollY, top, section!.offsetHeight, window.innerHeight);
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

  function frame(t: number): void {
    raf = requestAnimationFrame(frame);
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
    apply(pose, t, dt);
    renderer.render(scene, camera);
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
    section!.style.setProperty("--story-css-tv", under(p.tv.opacity));
    section!.style.setProperty("--story-css-phone", under(p.phone.opacity));
  }
  function finishReveal(): void {
    reveal = 1;
    canvas.style.opacity = "1";
    section!.style.removeProperty("--story-css-tv");
    section!.style.removeProperty("--story-css-phone");
    section!.setAttribute("data-3d", "");
  }

  let visible = false;
  function sync(): void {
    const should = visible && !document.hidden;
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

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    console.warn("La historia 3D perdió el contexto WebGL; vuelve la versión sin 3D.");
    running = false;
    cancelAnimationFrame(raf);
    playActive(false);
    reveal = 1;
    section.style.removeProperty("--story-css-tv");
    section.style.removeProperty("--story-css-phone");
    section.removeAttribute("data-3d");
    canvas.remove();
    document.documentElement.dataset.enhance = "off";
  });

  window.addEventListener("scroll", readScroll, { passive: true });
  new ResizeObserver(() => fit()).observe(pin);
  document.addEventListener("visibilitychange", sync);
  new IntersectionObserver(
    ([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      sync();
    },
    { rootMargin: "50px 0px" },
  ).observe(section);

  // El canvas aparece cuando las primeras imágenes ya están en las pantallas: así no se ve
  // una TV negra que de pronto se llena.
  const first = [tvScr.screen.posters[0]!, phoneScr.screen.posters[0]!];
  void Promise.all(first.map((t) => (t.image ? Promise.resolve() : waitTexture(t)))).finally(() => {
    pin.prepend(canvas);
    fit();
    current = target;
    apply(storyPose(current), performance.now(), 16);
    renderer.render(scene, camera);
    reveal = 0;
    if (!running) finishReveal();
  });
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
    m.transparent = true;
    m.opacity = base * o;
  }
}
