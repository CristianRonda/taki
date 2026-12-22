// Escenario 3D: los personajes de peluche (oso, alpaca, monstruo o zorro, del
// color de cada jugador), luces, cámara que maneja el anfitrión, baile suave con
// la música y efectos de las reacciones del público.
import type { Camera, Player, VoiceLive } from "@taki/protocol";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { type Beat, quietBeat } from "../lib/beat";
import { log } from "../lib/logger";
import type { ReactionEvent } from "../lib/useTaki";
import { buildCharacter, type Rig } from "./characters3d";
import { choreo, damp, danceStyle, idlePose, LAG, type Spring } from "./dance3d";
import type { Part } from "./TvSing";

/** Lo que se está cantando ahora: hay voz en la pista de referencia y qué vocal suena. */
export type Vocal = { on: boolean; onset: boolean; vowel: string | null };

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
  vocal?: React.RefObject<Vocal>;
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Colores del sistema de diseño (y del tema de género de la canción) leídos del CSS. */
let styleOf: CSSStyleDeclaration | null = null;
const css = (name: string, fallback: string) =>
  (styleOf ?? getComputedStyle(document.documentElement)).getPropertyValue(name).trim() || fallback;

type Avatar = Rig & {
  player: Player;
  seed: number;
  flash: number;
  gloom: number;
  baseX: number;
  st: Record<string, Spring>;
  spinT: number;
};

function sph(r: number, mat: THREE.Material, pos?: THREE.Vector3, scale?: THREE.Vector3) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), mat);
  if (pos) m.position.copy(pos);
  if (scale) m.scale.copy(scale);
  return m;
}

/** Calidad del pelo según el equipo: menos capas en celulares y equipos con pocos núcleos. */
function furLayers(n: number) {
  const cores = navigator.hardwareConcurrency || 4;
  const base = cores >= 8 ? 12 : cores >= 4 ? 8 : 4;
  return n > 1 ? Math.max(4, base - 2) : base;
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
  const key = props.singers.map((s) => `${s.id}:${s.color}:${s.character}`).join("|") + (props.battle ? "|b" : "");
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
      new THREE.MeshStandardMaterial({ color: css("--surface-solid", "#151228"), roughness: 0.32, metalness: 0.45 }),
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
    const layers = still ? 0 : furLayers(n);
    singers.forEach((p, i) => {
      const a = buildCharacter(p.character ?? "oso", p.color, css, layers);
      const sx = n === 1 ? 0 : i ? x : -x;
      a.root.position.x = sx;
      a.root.rotation.y = n === 1 ? 0 : i ? -ry : ry;
      scene.add(a.root);
      avatars.push({ ...a, player: p, seed: i * 1.7, flash: 0, gloom: 0, baseX: sx, st: {}, spinT: 0 });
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
      cl.position.set(av.root.position.x, 2.5, 0.25);
      scene.add(cl);
      av.gloom = 1;
      gloom = 1;
      let drip = 0;
      fx.push({
        life: 2.6,
        age: 0,
        step(dt, k) {
          cl.position.y = 2.5 + Math.sin(k * 20) * 0.03;
          cl.scale.setScalar(k < 0.1 ? k * 10 : k > 0.85 ? (1 - k) / 0.15 : 1);
          if ((drip += dt) > 0.09 && k < 0.8) {
            drip = 0;
            burst({
              n: 6,
              color: rain,
              tex: TEX.soft,
              size: 0.07,
              pos: V(cl.position.x, 2.3, 0.3),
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
    const camLook = new THREE.Vector3(0, 1.1, 0);
    const wantPos = new THREE.Vector3();
    const wantLook = new THREE.Vector3();
    const place = () => {
      const c = live.current.camera;
      const active = live.current.activePart;
      const who = avatars[active === "b" ? 1 : 0] ?? avatars[0];
      let yaw = c.yaw;
      let pitch = c.pitch;
      let dist = 7.3 / c.zoom;
      let look = V(0, 1.1, 0);
      if (c.preset === "front") [yaw, pitch, dist] = [0, 12, 7.3];
      else if (c.preset === "side") [yaw, pitch, dist] = [55, 14, 7.6];
      else if (c.preset === "crowd") [yaw, pitch, dist] = [0, 4, 10.5];
      else if (c.preset === "singer" && who) {
        [yaw, pitch, dist] = [who.baseX * -8, 10, 3.6];
        look = V(who.baseX, 1.3, 0);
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
    const style = danceStyle(live.current.genre);
    const TAU = Math.PI * 2;
    let raf = 0;
    let bounce = 0;
    const frame = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = still ? 1.2 : clock.elapsedTime;
      const P = live.current;
      const b = P.beat?.current ?? quietBeat();
      const vo = P.vocal?.current;
      if (b.beat) bounce = 1;
      bounce = Math.max(0, bounce - dt * 3.5);
      const playing = b.loud > 0.02 || P.singing;
      for (let i = fx.length - 1; i >= 0; i--) {
        const f = fx[i];
        f.age += dt;
        if (f.age >= f.life) {
          f.end();
          fx.splice(i, 1);
        } else f.step(dt, f.age / f.life);
      }
      gloom = Math.max(0, gloom - dt * 0.4);
      const k = still ? 0.3 : 1;
      avatars.forEach((a, i) => {
        const S = a.st;
        const sing =
          P.singing &&
          (avatars.length === 1 || P.activePart === "both" || (P.activePart === "a" && i === 0) || (P.activePart === "b" && i === 1));
        // Energía lenta: la fuerza de la música cambia la amplitud poco a poco.
        const hype = damp(S, "hype", b.hype ? 1 : 0, 0.8, dt);
        const E = damp(S, "E", playing ? (0.55 + b.loud * 0.5 + hype * 0.3) * (sing ? 0.85 : 1) * k : 0, LAG.slow, dt);
        const ph = damp(S, "ph", b.phase, 0.06, dt);
        const o = playing ? choreo(style, ph, E, hype > 0.5, sing) : idlePose(t, a.seed);
        if (o.spin && !a.spinT && !still) a.spinT = 0.0001;
        let spin = 0;
        if (a.spinT) {
          a.spinT += dt / (b.period * 2);
          const u = Math.min(1, a.spinT);
          spin = u * u * (3 - 2 * u) * TAU;
          if (a.spinT >= 1) a.spinT = 0;
        }
        a.gloom = Math.max(0, a.gloom - dt * 0.4);
        a.flash = Math.max(0, a.flash - dt * 1.2);
        const sad = a.gloom;
        a.root.position.set(
          a.baseX + damp(S, "hx", o.hipX, LAG.hips, dt),
          damp(S, "hy", o.hipY * (1 - sad), LAG.hips, dt),
          damp(S, "hz", o.hipZ, LAG.hips, dt),
        );
        a.body.rotation.set(
          0,
          damp(S, "ry", o.ry, LAG.torso, dt) + spin,
          damp(S, "rz", o.rz, LAG.torso, dt) + Math.sin(t * 38) * 0.04 * sad,
        );
        a.feet.forEach((f, j) => (f.position.z = f.userData.z + damp(S, j ? "fr" : "fl", j ? o.footR : o.footL, LAG.hips, dt)));
        if (a.tail) {
          a.tail.rotation.y = damp(S, "tail", Math.sin(Math.PI * ph) * 0.45 * E - o.ry, 0.3, dt);
          a.tail.rotation.z = damp(S, "tailz", -o.rz * 1.5, 0.35, dt);
        }
        // En el dúo, quien no canta mira a quien canta.
        const lookT = avatars.length > 1 && P.singing && !sing ? (i === 0 ? 0.3 : -0.3) : 0;
        // La boca se abre con la voz de la canción (pista de referencia) o con el micrófono.
        const v = P.voice[a.player.id];
        const heard = !!v && Date.now() - v.at < 800 && v.hint !== "silent";
        const voiced = sing && (vo ? vo.on : true);
        const openT = sad > 0.3 ? 0.03 : voiced ? (vo?.onset ? 0.35 : 0.75) * (heard ? 1 : 0.85) + Math.sin(t * 11 + a.seed) * 0.08 : 0.04;
        const prev = S.open ? S.open.v : 0;
        const open = damp(S, "open", openT, openT > prev ? 0.035 : 0.07, dt);
        const vw = voiced ? vo?.vowel : null;
        const wide = damp(S, "wide", vw === "i" ? 0.5 : vw === "e" ? 0.3 : vw === "o" || vw === "u" ? -0.2 : 0, 0.08, dt);
        const round = damp(S, "round", vw === "o" ? 0.6 : vw === "u" ? 1 : 0, 0.1, dt);
        a.neck.rotation.set(
          damp(S, "hp", o.hp - (sing ? open * 0.05 : 0) + sad * 0.25, LAG.head, dt),
          damp(S, "look", lookT, 0.5, dt),
          damp(S, "hr", o.hr - a.body.rotation.z * 0.35, LAG.head, dt),
        );
        a.free.rotation.set(damp(S, "ax", o.ax, LAG.arm, dt), 0, damp(S, "az", o.az, LAG.arm, dt));
        a.micArm.rotation.x = damp(S, "mic", sing || !P.singing ? 0 : 0.8, 0.35, dt);
        a.mouth.scale.set((1.2 + wide * 0.5 - round * 0.4) * a.mw, 0.22 + open * 1.1 * a.mh, 0.5);
        a.tongue.visible = open > 0.4;
        // Parpadeo suave; los ojos se achinan un poco cuando la canción sube.
        const bt = (t + a.seed * 1.3) % 3.9;
        const blink = bt < 0.16 ? 1 - Math.sin((Math.PI * bt) / 0.16) * 0.9 : 1;
        const squint = damp(S, "sq", 1 - Math.min(0.3, b.loud * 0.15 + hype * 0.12), LAG.slow, dt);
        a.eyes.forEach((e) => (e.scale.y = e.userData.sy * blink * squint * (1 - sad * 0.4)));
        const browUp = damp(S, "brow", hype * 0.02 - sad * 0.03, 0.2, dt);
        a.brows.forEach((br) => (br.position.y = br.userData.y + browUp));
        if (rings[i]) (rings[i].material as THREE.MeshBasicMaterial).opacity = sing || !P.singing ? 0.95 : 0.25;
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
