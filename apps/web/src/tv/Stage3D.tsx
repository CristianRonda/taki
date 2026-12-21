// Escenario 3D: avatares «Peluche» del color de cada jugador (versión mujer u
// hombre), luces, cámara que maneja el anfitrión, baile al ritmo y efectos de
// las reacciones del público. Basado en el prototipo «Taki · Avatares 3D».
import type { Camera, Player, VoiceLive } from "@taki/protocol";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Beat } from "../lib/beat";
import { log } from "../lib/logger";
import type { ReactionEvent } from "../lib/useTaki";
import type { Part } from "./TvSing";

type Props = {
  singers: Player[];
  battle: boolean;
  camera: Camera;
  activePart: Part;
  /** Hay letra en este momento (si no, es instrumental: a bailar). */
  singing: boolean;
  reactions: ReactionEvent[];
  voice: Record<string, VoiceLive & { at: number }>;
  genre?: string | null;
  beat?: React.RefObject<Beat>;
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Colores del sistema de diseño (y del tema de género de la canción) leídos del CSS. */
let styleOf: CSSStyleDeclaration | null = null;
const css = (name: string, fallback: string) =>
  (styleOf ?? getComputedStyle(document.documentElement)).getPropertyValue(name).trim() || fallback;

type Avatar = {
  root: THREE.Group;
  head: THREE.Group;
  mouth: THREE.Mesh;
  free: THREE.Group;
  micArm: THREE.Group;
  eyes: THREE.Mesh[];
  phase: number;
  flash: number;
  gloom: number;
  baseX: number;
};

function sph(r: number, mat: THREE.Material, pos?: THREE.Vector3, scale?: THREE.Vector3) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), mat);
  if (pos) m.position.copy(pos);
  if (scale) m.scale.copy(scale);
  return m;
}
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(d.length(), 0.001), 6, 16), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return m;
}
function lathe(pts: [number, number][], mat: THREE.Material) {
  const curve = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.Mesh(new THREE.LatheGeometry(curve.getPoints(48), 64), mat);
}

/** Muñeco de tela del color del jugador, con audífonos. Trenzas (mujer) o copete (hombre). */
function buildPeluche(gender: "f" | "m", color: string): Omit<Avatar, "phase" | "flash" | "gloom" | "baseX"> {
  const root = new THREE.Group();
  const felt = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.92,
    sheen: 1,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.55),
  });
  const cream = new THREE.MeshPhysicalMaterial({
    color: css("--avatar-cream", "#FFF1E2"),
    roughness: 0.85,
    sheen: 0.8,
    sheenColor: new THREE.Color("#ffffff"),
  });
  const hair = new THREE.MeshPhysicalMaterial({
    color: css("--avatar-hair", "#3B2420"),
    roughness: 0.8,
    sheen: 0.6,
    sheenColor: new THREE.Color("#a07060"),
  });
  const ink = new THREE.MeshPhysicalMaterial({ color: css("--avatar-ink", "#140F1E"), roughness: 0.15, clearcoat: 1 });
  root.add(
    lathe(
      [
        [0, 0.02],
        [0.5, 0.05],
        [0.7, 0.32],
        [0.74, 0.66],
        [0.68, 1.02],
        [0.55, 1.3],
        [0.32, 1.52],
        [0, 1.6],
      ],
      felt,
    ),
  );
  root.add(sph(0.46, cream, V(0, 0.54, 0.55), V(0.8, 1, 0.45)));
  for (const s of [-1, 1]) root.add(sph(0.2, cream, V(s * 0.3, 0.07, 0.3), V(1, 0.55, 1.3)));
  const head = new THREE.Group();
  root.add(head);
  const eyes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const e = sph(0.075, ink, V(s * 0.2, 1.12, 0.63), V(1, 1.2, 0.6));
    e.add(sph(0.024, new THREE.MeshBasicMaterial({ color: "#fff" }), V(0.024, 0.03, 0.05)));
    head.add(e);
    eyes.push(e);
    head.add(
      sph(
        0.08,
        new THREE.MeshBasicMaterial({ color: css("--avatar-blush", "#FF8FA8"), transparent: true, opacity: 0.55 }),
        V(s * 0.38, 0.98, 0.57),
        V(1.2, 0.65, 0.3),
      ),
    );
    if (gender === "f")
      for (let k = 0; k < 3; k++)
        head.add(limb(V(s * (0.2 + k * 0.05), 1.22 - k * 0.01, 0.58), V(s * (0.22 + k * 0.08), 1.29 - k * 0.025, 0.55), 0.011, ink));
    else head.add(limb(V(s * 0.12, 1.27, 0.58), V(s * 0.28, 1.25, 0.55), 0.028, hair));
  }
  const mouth = sph(
    0.08,
    new THREE.MeshPhysicalMaterial({ color: css("--avatar-mouth", "#4A1426"), roughness: 0.6 }),
    V(0, 0.95, 0.69),
    V(1.25, 0.3, 0.5),
  );
  head.add(mouth);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.06, 14, 60, Math.PI), cream);
  band.position.set(0, 1.0, 0);
  head.add(band);
  for (const s of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.17, 32), cream);
    cup.position.set(s * 0.72, 1.0, 0);
    cup.rotation.z = Math.PI / 2;
    head.add(cup);
    const rg = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.025, 10, 40),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 }),
    );
    rg.position.set(s * 0.81, 1.0, 0);
    rg.rotation.y = Math.PI / 2;
    head.add(rg);
  }
  if (gender === "f") {
    for (const s of [-1, 1]) {
      [
        [0.78, 0.11],
        [0.64, 0.1],
        [0.51, 0.09],
        [0.39, 0.08],
      ].forEach(([y, r], i) => head.add(sph(r, hair, V(s * (0.7 + i * 0.015), y, -0.06))));
      const rb = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.025, 8, 20), felt);
      rb.position.set(s * 0.75, 0.3, -0.06);
      rb.rotation.y = Math.PI / 2;
      head.add(rb);
      head.add(sph(0.08, hair, V(s * 0.75, 0.21, -0.06), V(0.9, 1.3, 0.9)));
    }
  } else {
    [
      [0, 0.2, 0.12, 0],
      [-0.1, 0.17, 0.03, 0.4],
      [0.1, 0.16, 0.02, -0.4],
    ].forEach(([x, h, z, r]) => head.add(limb(V(x, 1.55, z), V(x + r * 0.2, 1.55 + h, z + 0.08), 0.055, hair)));
  }
  const free = new THREE.Group();
  free.position.set(-0.64, 0.72, 0);
  free.add(limb(V(0, 0, 0), V(-0.22, -0.16, 0.1), 0.12, felt));
  root.add(free);
  const micArm = new THREE.Group();
  micArm.position.set(0.62, 0.74, 0.05);
  micArm.add(limb(V(0, 0, 0), V(-0.28, 0.16, 0.6), 0.12, felt));
  micArm.add(limb(V(-0.3, 0.17, 0.66), V(-0.45, 0.23, 0.8), 0.04, ink));
  micArm.add(
    sph(
      0.08,
      new THREE.MeshPhysicalMaterial({ color: css("--avatar-mic", "#C9C5E0"), metalness: 0.7, roughness: 0.3 }),
      V(-0.48, 0.25, 0.82),
    ),
  );
  root.add(micArm);
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { root, head, mouth, free, micArm, eyes };
}

function spriteTex(kind: "star" | "soft") {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  if (kind === "star") {
    g.translate(32, 32);
    g.fillStyle = "#fff";
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 11 : 30;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  } else {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.35, "rgba(255,255,255,.7)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function Stage3D(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const api = useRef<{ react: (kind: string, to: string[]) => void } | null>(null);
  const seen = useRef(0);

  // La escena se arma una vez por grupo de cantantes.
  const key = props.singers.map((s) => `${s.id}:${s.color}:${s.gender}`).join("|") + (props.battle ? "|b" : "");
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    styleOf = getComputedStyle(el);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch (e) {
      log("warn", "Este navegador no puede mostrar 3D; queda la vista clásica", { error: String(e) });
      return;
    }
    const surface = css("--surface-0", "#0B0A14");
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(surface);
    scene.fog = new THREE.Fog(surface, 9, 22);
    const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 60);
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.55, 0.6, 0.86);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    scene.add(new THREE.HemisphereLight("#c9c2ff", "#1a1030", 0.75));
    const key = new THREE.DirectionalLight("#ffffff", 2.1);
    key.position.set(3, 7, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -2, near: 1, far: 20 });
    key.shadow.bias = -0.0004;
    scene.add(key);
    const fill = new THREE.DirectionalLight("#ffd9ec", 0.6);
    fill.position.set(-5, 3, 4);
    scene.add(fill);
    const singers = live.current.singers;
    const colA = singers[0]?.color ?? css("--brand", "#FF4FA3");
    const colB = singers[1]?.color ?? css("--brand-3", "#B892FF");
    const rimA = new THREE.SpotLight(colA, 60, 18, 0.6, 0.6);
    rimA.position.set(-4, 5, -4);
    scene.add(rimA);
    const rimB = new THREE.SpotLight(colB, 60, 18, 0.6, 0.6);
    rimB.position.set(4, 5, -4);
    scene.add(rimB);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(9, 80),
      new THREE.MeshStandardMaterial({ color: css("--surface-1", "#151228"), roughness: 0.32, metalness: 0.45 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Barras de luz al fondo con los colores del tema.
    const barCols = [css("--g-1", colA), css("--g-2", colB), css("--g-3", "#B892FF")].map((c) => (c.startsWith("var(") ? colA : c));
    const bars: { m: THREE.MeshBasicMaterial; base: THREE.Color; i: number }[] = [];
    for (let i = 0; i < 13; i++) {
      const a = -1.05 + i * (2.1 / 12);
      const m = new THREE.MeshBasicMaterial({ color: barCols[i % 3] });
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.6, 0.09), m);
      b.position.set(Math.sin(a) * 7.5, 2.2, -Math.cos(a) * 7.5 + 1);
      scene.add(b);
      bars.push({ m, base: new THREE.Color(barCols[i % 3]), i });
    }
    const PN = 260;
    const pPos = new Float32Array(PN * 3);
    for (let i = 0; i < PN; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 14;
      pPos[i * 3 + 1] = Math.random() * 5;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 8 - 1;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    scene.add(
      new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({ color: "#ffffff", size: 0.035, transparent: true, opacity: 0.55, depthWrite: false }),
      ),
    );

    // Avatares, anillos y conos de luz.
    const battle = live.current.battle;
    const avatars: (Avatar & { player: Player })[] = [];
    const rings: THREE.Mesh[] = [];
    const beams: THREE.Mesh[] = [];
    const n = Math.max(1, singers.length);
    const x = battle ? 1.45 : 1.15;
    const ry = battle ? 0.62 : 0.14;
    singers.forEach((p, i) => {
      const a = buildPeluche(p.gender, p.color);
      const sx = n === 1 ? 0 : i ? x : -x;
      a.root.position.x = sx;
      a.root.rotation.y = n === 1 ? 0 : i ? -ry : ry;
      scene.add(a.root);
      avatars.push({ ...a, player: p, phase: i * 1.7, flash: 0, gloom: 0, baseX: sx });
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.05, 1.11, 64),
        new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.9 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(sx, 0.012, 0);
      scene.add(ring);
      rings.push(ring);
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(1.25, 6.5, 40, 1, true),
        new THREE.MeshBasicMaterial({
          color: p.color,
          transparent: true,
          opacity: 0.06,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      beam.position.set(sx, 3.25, 0);
      scene.add(beam);
      beams.push(beam);
      if (battle) {
        const h = new THREE.Mesh(
          new THREE.CircleGeometry(3.2, 64, i ? -Math.PI / 2 : Math.PI / 2, Math.PI),
          new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.1, depthWrite: false }),
        );
        h.rotation.x = -Math.PI / 2;
        h.position.y = 0.006;
        scene.add(h);
      }
    });

    // Efectos de las reacciones.
    const TEX = { star: spriteTex("star"), soft: spriteTex("soft") };
    type Fx = { life: number; age: number; step: (dt: number, k: number) => void; end: () => void };
    const fx: Fx[] = [];
    let gloom = 0;
    const burst = (o: {
      n: number;
      color: string;
      tex: THREE.Texture;
      size: number;
      pos: THREE.Vector3;
      spread: number;
      vel: number;
      up: number;
      grav: number;
      life: number;
    }) => {
      const g = new THREE.BufferGeometry();
      const p = new Float32Array(o.n * 3);
      const v: THREE.Vector3[] = [];
      for (let i = 0; i < o.n; i++) {
        p[i * 3] = o.pos.x + (Math.random() - 0.5) * o.spread;
        p[i * 3 + 1] = o.pos.y + (Math.random() - 0.5) * o.spread * 0.5;
        p[i * 3 + 2] = o.pos.z + (Math.random() - 0.5) * o.spread;
        v.push(V((Math.random() - 0.5) * o.vel, o.up + Math.random() * o.vel * 0.6, (Math.random() - 0.5) * o.vel));
      }
      g.setAttribute("position", new THREE.BufferAttribute(p, 3));
      const m = new THREE.PointsMaterial({
        color: o.color,
        map: o.tex,
        size: o.size,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const pts = new THREE.Points(g, m);
      scene.add(pts);
      fx.push({
        life: o.life,
        age: 0,
        step(dt, k) {
          const a = g.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < o.n; i++) {
            v[i].y -= o.grav * dt;
            a.setXYZ(i, a.getX(i) + v[i].x * dt, a.getY(i) + v[i].y * dt, a.getZ(i) + v[i].z * dt);
          }
          a.needsUpdate = true;
          m.opacity = Math.min(1, (1 - k) * 2.2);
        },
        end() {
          scene.remove(pts);
          g.dispose();
          m.dispose();
        },
      });
    };
    const floorPulse = (x: number, color: string) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1.05, 64),
        new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, 0);
      scene.add(m);
      fx.push({
        life: 1.1,
        age: 0,
        step(_dt, k) {
          m.scale.setScalar(1 + k * 2.4);
          (m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
        },
        end() {
          scene.remove(m);
          m.geometry.dispose();
        },
      });
    };
    const cloudMat = new THREE.MeshStandardMaterial({ color: css("--cloud", "#6E6A85"), roughness: 1, transparent: true });
    const rain = css("--rain", "#9FB4FF");
    const booCloud = (av: Avatar) => {
      const cl = new THREE.Group();
      [
        [0, 0, 0, 0.3],
        [-0.3, -0.05, 0, 0.22],
        [0.3, -0.05, 0, 0.24],
        [-0.13, 0.13, 0.05, 0.21],
        [0.16, 0.11, -0.05, 0.2],
      ].forEach(([x, y, z, r]) => cl.add(sph(r, cloudMat, V(x, y, z), V(1, 0.8, 0.8))));
      cl.position.set(av.root.position.x, 2.12, 0.25);
      scene.add(cl);
      av.gloom = 1;
      gloom = 1;
      let drip = 0;
      fx.push({
        life: 2.6,
        age: 0,
        step(dt, k) {
          cl.position.y = 2.12 + Math.sin(k * 20) * 0.03;
          cl.scale.setScalar(k < 0.1 ? k * 10 : k > 0.85 ? (1 - k) / 0.15 : 1);
          if ((drip += dt) > 0.09 && k < 0.8) {
            drip = 0;
            burst({
              n: 6,
              color: rain,
              tex: TEX.soft,
              size: 0.07,
              pos: V(cl.position.x, 1.92, 0.3),
              spread: 0.8,
              vel: 0.05,
              up: -2.2,
              grav: 4,
              life: 0.45,
            });
          }
        },
        end() {
          scene.remove(cl);
        },
      });
    };
    const target = (to: string[]) => avatars.find((a) => to.includes(a.player.id)) ?? avatars[Math.floor(Math.random() * avatars.length)];
    api.current = {
      react(kind, to) {
        const av = target(to);
        if (!av || still) return;
        const x = av.root.position.x;
        if (kind === "fire") {
          burst({
            n: 46,
            color: css("--react-fire", "#FF7A59"),
            tex: TEX.soft,
            size: 0.22,
            pos: V(x, 0.25, 0.3),
            spread: 1.3,
            vel: 0.6,
            up: 0.7,
            grav: -0.3,
            life: 1.6,
          });
          burst({
            n: 24,
            color: css("--spark", "#FFD08A"),
            tex: TEX.soft,
            size: 0.12,
            pos: V(x, 0.3, 0.4),
            spread: 0.9,
            vel: 0.5,
            up: 1.6,
            grav: -0.4,
            life: 1.3,
          });
          av.flash = 1;
        } else if (kind === "clap") {
          burst({
            n: 40,
            color: css("--react-clap", "#FFB547"),
            tex: TEX.star,
            size: 0.2,
            pos: V(x, 1.55, 0.3),
            spread: 0.4,
            vel: 2.4,
            up: 0.6,
            grav: 1.6,
            life: 1.9,
          });
          burst({
            n: 30,
            color: "#FFFFFF",
            tex: TEX.star,
            size: 0.1,
            pos: V(x, 1.4, 0.3),
            spread: 2.2,
            vel: 0.5,
            up: 0.1,
            grav: 0.2,
            life: 1.6,
          });
          av.flash = 1;
        } else if (kind === "dale") {
          burst({
            n: 34,
            color: css("--react-dale", "#C6FF4A"),
            tex: TEX.star,
            size: 0.16,
            pos: V(x, 1.0, 0.4),
            spread: 0.3,
            vel: 3.2,
            up: 1.2,
            grav: 1.4,
            life: 1.2,
          });
          floorPulse(x, css("--react-dale", "#C6FF4A"));
          av.flash = 1;
        } else booCloud(av);
      },
    };

    // Cámara: la elige el anfitrión (frente, quien canta, de lado, desde el público o libre).
    const camPos = new THREE.Vector3(0, 1.6, 7.3);
    const camLook = new THREE.Vector3(0, 0.92, 0);
    const wantPos = new THREE.Vector3();
    const wantLook = new THREE.Vector3();
    const place = () => {
      const c = live.current.camera;
      const active = live.current.activePart;
      const who = avatars[active === "b" ? 1 : 0] ?? avatars[0];
      let yaw = c.yaw;
      let pitch = c.pitch;
      let dist = 7.3 / c.zoom;
      let look = V(0, 0.92, 0);
      if (c.preset === "front") [yaw, pitch, dist] = [0, 12, 7.3];
      else if (c.preset === "side") [yaw, pitch, dist] = [55, 14, 7.6];
      else if (c.preset === "crowd") [yaw, pitch, dist] = [0, 4, 10.5];
      else if (c.preset === "singer" && who) {
        [yaw, pitch, dist] = [who.baseX * -8, 10, 3.6];
        look = V(who.baseX, 1.0, 0);
      }
      const yr = THREE.MathUtils.degToRad(yaw);
      const pr = THREE.MathUtils.degToRad(pitch);
      wantPos.set(
        look.x + Math.sin(yr) * Math.cos(pr) * dist,
        look.y + 0.6 + Math.sin(pr) * dist,
        look.z + Math.cos(yr) * Math.cos(pr) * dist,
      );
      wantLook.copy(look);
    };

    const clock = new THREE.Clock();
    const amp = (t: number) => Math.abs(Math.sin(t * 9.3) * 0.6 + Math.sin(t * 5.1) * 0.4);
    let raf = 0;
    let bounce = 0;
    const frame = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = still ? 1.2 : clock.elapsedTime;
      const P = live.current;
      const b = P.beat?.current ?? { energy: 0.4, beat: false };
      if (b.beat) bounce = 1;
      bounce = Math.max(0, bounce - dt * 3.5);
      const dance = !P.singing; // instrumental: a bailar
      for (let i = fx.length - 1; i >= 0; i--) {
        const f = fx[i];
        f.age += dt;
        if (f.age >= f.life) {
          f.end();
          fx.splice(i, 1);
        } else f.step(dt, f.age / f.life);
      }
      gloom = Math.max(0, gloom - dt * 0.4);
      avatars.forEach((a, i) => {
        const sing =
          P.singing &&
          (avatars.length === 1 || P.activePart === "both" || (P.activePart === "a" && i === 0) || (P.activePart === "b" && i === 1));
        const T = t + a.phase;
        const k = dance ? 1.6 : sing ? 1 : 0.35;
        const beatAmp = 0.03 + bounce * 0.06 + b.energy * 0.03;
        const bb = Math.sin(T * 6.2) * beatAmp * k;
        a.root.scale.set(1 - bb * 0.6, 1 + bb, 1 - bb * 0.6);
        a.root.position.y = (Math.max(0, Math.sin(T * 6.2)) * 0.05 + bounce * 0.08) * k;
        a.root.rotation.z = Math.sin(T * 1.55) * (dance ? 0.12 : 0.045);
        if (dance) a.root.position.x = a.baseX + Math.sin(T * 2.4) * 0.15;
        // La boca se abre con la voz real si quien canta usa el micrófono.
        const v = P.voice[a.player.id];
        const heard = v && Date.now() - v.at < 800 && v.hint !== "silent";
        a.mouth.scale.y = sing ? (heard ? 0.6 + amp(T) * 0.9 : 0.25 + amp(T) * 1.1) : 0.22;
        const bl = T % 3.7 < 0.13 ? 0.12 : 1;
        a.eyes.forEach((e) => (e.scale.y = 1.2 * bl));
        a.free.rotation.z = dance ? -0.9 + Math.sin(T * 4.2) * 0.6 : sing ? -0.25 + Math.sin(T * 2.6) * 0.3 : Math.sin(T * 1.2) * 0.08;
        a.free.rotation.x = sing || dance ? Math.sin(T * 2.6) * -0.15 : 0;
        a.micArm.rotation.x = Math.sin(T * 2.1) * 0.04;
        a.gloom = Math.max(0, a.gloom - dt * 0.4);
        a.flash = Math.max(0, a.flash - dt * 1.2);
        if (a.gloom > 0) {
          a.root.rotation.z += Math.sin(t * 38) * 0.05 * a.gloom;
          a.root.position.y *= 1 - a.gloom;
          a.mouth.scale.y = 0.12;
        }
        if (rings[i]) (rings[i].material as THREE.MeshBasicMaterial).opacity = sing || dance ? 0.95 : 0.25;
        const bm = beams[i]?.material as THREE.MeshBasicMaterial | undefined;
        if (bm) {
          bm.opacity += ((sing ? 0.075 : 0.015) + a.flash * 0.14 + bounce * 0.03 - bm.opacity) * 0.12;
          if (a.gloom > 0 && Math.sin(t * 47) > 0) bm.opacity *= 0.25;
        }
      });
      const fl = gloom > 0.05 && Math.sin(t * 31) * Math.sin(t * 13) > 0.2 ? 0.35 : 1;
      key.intensity = 2.1 * (1 - 0.5 * gloom) * (gloom > 0.05 ? fl : 1);
      const beat = Math.max(bounce, (Math.sin(t * 6.3) + 1) / 4);
      bars.forEach(({ m, base, i }) =>
        m.color.copy(base).multiplyScalar((0.6 + 0.9 * Math.max(0, Math.sin(t * 3 + i * 0.6)) * (0.6 + 0.4 * beat)) * (1 - 0.75 * gloom)),
      );
      if (!still) {
        const p = pGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < PN; i++) {
          let y = p.getY(i) + 0.004;
          if (y > 5) y = 0;
          p.setY(i, y);
        }
        p.needsUpdate = true;
      }
      place();
      camPos.lerp(wantPos, still ? 1 : 0.04);
      camLook.lerp(wantLook, still ? 1 : 0.06);
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      composer.render();
      raf = requestAnimationFrame(frame);
    };
    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w) return;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      bloom.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    place();
    camPos.copy(wantPos);
    camLook.copy(wantLook);
    frame();
    log("info", "Escenario 3D listo", { singers: avatars.length, battle });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      api.current = null;
      fx.forEach((f) => f.end());
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [key]);

  // Reacciones nuevas → efectos en el escenario.
  useEffect(() => {
    for (const ev of props.reactions) {
      if (ev.id <= seen.current) continue;
      seen.current = ev.id;
      api.current?.react(ev.kind, ev.to);
    }
  }, [props.reactions]);

  return <div ref={host} className="stage3d" aria-label="Escenario 3D con los avatares de quienes cantan" />;
}
