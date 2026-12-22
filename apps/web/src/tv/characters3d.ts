// Personajes 3D de Taki (estilo animación): oso de anteojos, alpaca, monstruo
// flaquito y zorro andino. Cabeza grande, cuerpo delgado, ojos con iris y brillo,
// pelo en capas (shells) y fieltro con fibra. Todos comparten el mismo esqueleto
// para que el baile (dance3d.ts) les sirva igual. Basado en el prototipo
// «Taki · Avatar que canta y baila».
import type { Character } from "@taki/protocol";
import * as THREE from "three";

export type Rig = {
  root: THREE.Group;
  body: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  mouth: THREE.Mesh;
  tongue: THREE.Mesh;
  eyes: THREE.Group[];
  brows: THREE.Group[];
  free: THREE.Group;
  micArm: THREE.Group;
  feet: THREE.Group[];
  tail: THREE.Group | null;
  /** Ancho y alto de la boca de este personaje (el monstruo la tiene enorme). */
  mw: number;
  mh: number;
};

type Css = (name: string, fallback: string) => string;
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

function canvasTex(size: number, fn: (x: number, y: number) => number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d")!;
  const img = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = clamp(fn(i % size, (i / size) | 0), 0, 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let tex: { strand: THREE.Texture; fiber: THREE.Texture } | null = null;
function textures() {
  if (tex) return tex;
  // Mechones: cada píxel es un pelo con su propio largo.
  const strand = canvasTex(128, () => Math.random() * 255);
  strand.magFilter = strand.minFilter = THREE.NearestFilter;
  strand.generateMipmaps = false;
  // Fibra de fieltro para el relieve de la tela.
  const fiber = canvasTex(256, (x, y) => 128 + (Math.random() - 0.5) * 110 + Math.sin(x * 0.9 + y * 0.35) * 18);
  fiber.repeat.set(5, 5);
  tex = { strand, fiber };
  return tex;
}

const felt = (color: THREE.ColorRepresentation, rough = 0.95) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: rough,
    sheen: 1,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color("#fff"), 0.5),
    bumpMap: textures().fiber,
    bumpScale: 1.6,
  });

/** Capas de pelo sobre la superficie; en cada una sobreviven solo los pelos más largos. */
function fur<T extends THREE.Mesh>(mesh: T, len: number, layers: number): T {
  if (!len || !layers) return mesh;
  const col = (mesh.material as THREE.MeshStandardMaterial).color.clone();
  mesh.material = felt(col.clone().multiplyScalar(0.42));
  // Densidad pareja: los mismos pelos por unidad de superficie en piezas grandes y chicas.
  const geo = mesh.geometry as THREE.BufferGeometry & { parameters?: any };
  const P = geo.parameters ?? {};
  const sc = Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z);
  const D = 200 / 128;
  let cu: number;
  let lv: number;
  if (geo.type === "CapsuleGeometry") [cu, lv] = [2 * Math.PI * P.radius, P.length + 2 * P.radius];
  else if (geo.type === "LatheGeometry") {
    const pts: THREE.Vector2[] = P.points;
    cu = 2 * Math.PI * Math.max(...pts.map((p) => p.x));
    lv = pts.reduce((a, p, i) => (i ? a + p.distanceTo(pts[i - 1]) : 0), 0);
  } else if (geo.type === "ConeGeometry") [cu, lv] = [2 * Math.PI * P.radius, P.height];
  else [cu, lv] = [2 * Math.PI * (P.radius ?? 0.3) * sc, Math.PI * (P.radius ?? 0.3) * sc];
  const rep = new THREE.Vector2(Math.max(0.3, cu * D), Math.max(0.3, lv * D));
  for (let l = 1; l <= layers; l++) {
    const L = l / layers;
    const m = new THREE.MeshStandardMaterial({ color: col, roughness: 1 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { L: { value: L }, len: { value: len }, furTex: { value: textures().strand }, rep: { value: rep } });
      sh.vertexShader =
        "uniform float L;\nuniform float len;\nvarying vec2 vFu;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ntransformed += normalize(objectNormal) * len * L;\ntransformed.y -= len * L * L * 0.3;\nvFu = uv;",
        );
      sh.fragmentShader =
        "uniform float L;\nuniform sampler2D furTex;\nuniform vec2 rep;\nvarying vec2 vFu;\n" +
        sh.fragmentShader
          .replace("void main() {", "void main() {\n  float furH = texture2D(furTex, vFu * rep).r;\n  if (furH < L * 0.9 + 0.08) discard;")
          .replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.rgb *= mix(0.5, 1.12, L) * (0.9 + 0.2 * furH);");
    };
    m.customProgramCacheKey = () => "taki-fur";
    m.userData.fur = true;
    mesh.add(new THREE.Mesh(mesh.geometry, m));
  }
  return mesh;
}

const sph = (r: number, mat: THREE.Material, p?: THREE.Vector3, s?: THREE.Vector3) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), mat);
  if (p) m.position.copy(p);
  if (s) m.scale.copy(s);
  return m;
};
const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) => {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(d.length(), 0.001), 6, 16), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize());
  return m;
};
const lathe = (pts: [number, number][], mat: THREE.Material) => {
  const c = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.Mesh(new THREE.LatheGeometry(c.getPoints(48), 64), mat);
};

export const CHARACTER_IDS: Character[] = ["oso", "alpaca", "monstruo", "zorro"];

/**
 * Arma el personaje con el color del jugador. `layers` es la calidad del pelo
 * (14 en una TV potente, menos en equipos lentos; 0 = fieltro sin pelo).
 */
export function buildCharacter(kind: Character, color: string, css: Css, layers = 12): Rig {
  const C = (n: string, f: string) => css(`--avatar-${n}`, f);
  const cream = felt(C("cream", "#FFF1E2"), 0.9);
  const main = felt(color);
  const wool = felt(new THREE.Color(color).lerp(new THREE.Color(C("cream", "#FFF1E2")), 0.5));
  const darkFur = felt(C("fur-dark", "#2A1A1E"));
  const ink = new THREE.MeshPhysicalMaterial({ color: C("ink", "#140F1E"), roughness: 0.05, clearcoat: 1 });
  const thread = new THREE.MeshPhysicalMaterial({
    color: C("thread", "#2A1A22"),
    roughness: 0.95,
    sheen: 0.6,
    sheenColor: new THREE.Color(C("thread", "#2A1A22")).lerp(new THREE.Color("#fff"), 0.35),
    bumpMap: textures().fiber,
    bumpScale: 3,
  });
  const blushM = new THREE.MeshBasicMaterial({ color: C("blush", "#FF8FA8"), transparent: true, opacity: 0.4 });
  const F = { oso: 0.035, alpaca: 0.07, monstruo: 0.11, zorro: 0.04 }[kind];
  const fr = <T extends THREE.Mesh>(m: T, len: number) => fur(m, len, layers);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Piernas: cada pie lleva su pierna, así el paso mueve las dos cosas juntas.
  const feet = [-1, 1].map((s) => {
    const f = new THREE.Group();
    f.position.set(s * 0.16, 0, 0);
    f.userData.z = 0;
    root.add(f);
    f.add(fr(limb(V3(0, 0.1, 0), V3(0, 0.44, 0), kind === "monstruo" ? 0.08 : 0.1, kind === "zorro" ? darkFur : main), F * 0.8));
    const shoe = kind === "zorro" ? darkFur : kind === "monstruo" ? felt(new THREE.Color(color).multiplyScalar(0.35)) : cream;
    f.add(sph(0.13, shoe, V3(0, 0.06, 0.06), V3(1, 0.62, 1.4)));
    return f;
  });
  const torsoPts: [number, number][] =
    kind === "monstruo"
      ? [
          [0, 0.36],
          [0.3, 0.4],
          [0.4, 0.66],
          [0.42, 0.95],
          [0.3, 1.05],
          [0, 1.08],
        ]
      : kind === "alpaca"
        ? [
            [0, 0.38],
            [0.3, 0.42],
            [0.38, 0.6],
            [0.34, 0.8],
            [0.22, 0.92],
            [0, 0.95],
          ]
        : [
            [0, 0.38],
            [0.25, 0.41],
            [0.32, 0.55],
            [0.31, 0.72],
            [0.25, 0.86],
            [0, 0.92],
          ];
  body.add(fr(lathe(torsoPts, kind === "alpaca" ? wool : main), F));
  if (kind === "oso" || kind === "zorro") body.add(fr(sph(0.2, cream, V3(0, 0.62, 0.22), V3(0.8, 1.05, 0.45)), 0.02));

  const neck = new THREE.Group();
  neck.position.set(0, 0.9, 0);
  body.add(neck);
  const head = new THREE.Group();
  neck.add(head);
  const H = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
    o.position.set(x, y - 0.9, z);
    head.add(o);
    return o;
  };
  const eyes: THREE.Group[] = [];
  const brows: THREE.Group[] = [];
  const iris = C(`iris-${kind}`, "#8A4B1C");
  const white = new THREE.MeshPhysicalMaterial({ color: C("eye", "#FFFDF8"), roughness: 0.25, clearcoat: 1 });
  const glint = new THREE.MeshBasicMaterial({ color: C("eye", "#FFFDF8") });
  // Ojo con iris, pupila y dos brillos; mirando un poquito hacia adentro.
  const eye = (x: number, y: number, z: number, r: number, look = 0) => {
    const g = H(new THREE.Group(), x, y, z);
    g.userData.sy = 1.08;
    g.scale.y = 1.08;
    g.add(sph(r, white, V3(0, 0, 0), V3(1, 1, 0.8)));
    g.add(
      sph(
        r * 0.58,
        new THREE.MeshPhysicalMaterial({ color: iris, roughness: 0.2, clearcoat: 1 }),
        V3(look * r * 0.12, -r * 0.05, r * 0.6),
        V3(1, 1, 0.35),
      ),
    );
    g.add(sph(r * 0.32, ink, V3(look * r * 0.13, -r * 0.05, r * 0.72), V3(1, 1, 0.3)));
    g.add(sph(r * 0.14, glint, V3(r * 0.2 + look * r * 0.1, r * 0.18, r * 0.8)));
    g.add(sph(r * 0.07, glint, V3(-r * 0.12, -r * 0.22, r * 0.8)));
    eyes.push(g);
  };
  const brow = (x: number, y: number, z: number, w = 0.06, mat: THREE.Material = thread) => {
    const b = H(new THREE.Group(), x, y, z);
    b.add(limb(V3(-w, 0, 0), V3(w, 0, 0), 0.018, mat));
    b.userData.y = y - 0.9;
    brows.push(b);
  };
  const blush = (x: number, y: number, z: number) => H(sph(0.07, blushM, V3(0, 0, 0), V3(1.2, 0.6, 0.3)), x, y, z);
  let mouthAt = V3(0, 1.2, 0.6);
  let mw = 1;
  let mh = 1;
  let hp = { r: 0.62, y: 1.5 };
  let tail: THREE.Group | null = null;

  if (kind === "oso") {
    H(fr(sph(0.55, main, undefined, V3(1.05, 0.95, 0.92)), F), 0, 1.45, 0);
    for (const s of [-1, 1]) {
      H(fr(sph(0.16, main, undefined, V3(1, 1, 0.55)), F), s * 0.4, 1.88, -0.04);
      H(sph(0.09, cream, undefined, V3(1, 1, 0.3)), s * 0.4, 1.88, 0.05);
      // Las manchas de anteojos del oso andino.
      H(fr(sph(0.15, cream, undefined, V3(1, 1.1, 0.35)), 0.012), s * 0.2, 1.5, 0.44);
      eye(s * 0.2, 1.49, 0.49, 0.1, -s * 0.3);
      brow(s * 0.2, 1.68, 0.47);
      blush(s * 0.38, 1.3, 0.4);
    }
    H(fr(sph(0.22, cream, undefined, V3(1.1, 0.78, 0.75)), 0.014), 0, 1.27, 0.43);
    H(sph(0.065, thread, undefined, V3(1.35, 0.85, 0.8)), 0, 1.36, 0.6);
    mouthAt = V3(0, 1.19, 0.58);
    hp = { r: 0.6, y: 1.5 };
  } else if (kind === "alpaca") {
    head.add(fr(limb(V3(0, 0, 0), V3(0, 0.62, 0.04), 0.15, wool), F));
    H(fr(sph(0.36, main, undefined, V3(0.95, 1, 1)), 0.022), 0, 1.76, 0.04);
    // Copete de lana.
    for (const [x, y, z, r] of [
      [0, 2.08, 0.06, 0.17],
      [-0.14, 2.03, 0.12, 0.12],
      [0.14, 2.03, 0.12, 0.12],
      [0, 2.0, 0.22, 0.12],
    ])
      H(fr(sph(r, wool), 0.08), x, y, z);
    for (const s of [-1, 1]) {
      const ear = H(new THREE.Group(), s * 0.22, 2.0, -0.04);
      ear.rotation.z = -s * 0.4;
      ear.add(fr(limb(V3(0, 0, 0), V3(0, 0.26, 0), 0.06, main), 0.015));
      eye(s * 0.15, 1.8, 0.35, 0.085, -s * 0.3);
      for (let k = 0; k < 3; k++)
        H(limb(V3(0, 0, 0), V3(s * (0.025 + k * 0.01), 0.04, 0.01), 0.006, ink), s * (0.19 + k * 0.025), 1.89 - k * 0.012, 0.36);
      brow(s * 0.15, 1.95, 0.35, 0.045);
      blush(s * 0.27, 1.65, 0.3);
    }
    H(fr(sph(0.19, cream, undefined, V3(0.9, 0.72, 0.95)), 0.012), 0, 1.6, 0.3);
    for (const s of [-1, 1]) H(sph(0.018, thread), s * 0.05, 1.66, 0.48);
    mouthAt = V3(0, 1.55, 0.47);
    mw = 0.75;
    hp = { r: 0.4, y: 1.8 };
  } else if (kind === "monstruo") {
    H(
      fr(
        lathe(
          [
            [0, 0.9],
            [0.42, 0.95],
            [0.45, 1.2],
            [0.4, 1.5],
            [0.24, 1.68],
            [0, 1.72],
          ],
          main,
        ),
        0.06,
      ),
      0,
      0,
      0,
    );
    for (const s of [-1, 1]) {
      const horn = H(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 24), cream), s * 0.2, 1.74, 0);
      horn.rotation.z = -s * 0.35;
    }
    // Un ojo más grande que el otro: lo hace simpático.
    eye(-0.15, 1.44, 0.41, 0.12, 0.4);
    eye(0.17, 1.48, 0.39, 0.16, -0.4);
    const bm = felt(new THREE.Color(color).multiplyScalar(0.3));
    brow(-0.15, 1.6, 0.42, 0.06, bm);
    brow(0.17, 1.68, 0.4, 0.07, bm);
    mouthAt = V3(0, 1.18, 0.53);
    mw = 2.1;
    mh = 1.6;
    hp = { r: 0.48, y: 1.36 };
  } else {
    H(fr(sph(0.5, main, undefined, V3(1.1, 0.92, 0.92)), F), 0, 1.42, 0);
    H(fr(sph(0.32, cream, undefined, V3(1.15, 0.72, 0.8)), 0.015), 0, 1.28, 0.25);
    H(fr(sph(0.15, cream, undefined, V3(1, 0.75, 1.3)), 0.012), 0, 1.31, 0.47);
    H(sph(0.05, ink, undefined, V3(1.3, 0.9, 0.9)), 0, 1.35, 0.66);
    for (const s of [-1, 1]) {
      const ear = H(new THREE.Group(), s * 0.3, 1.8, -0.02);
      ear.rotation.z = -s * 0.32;
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.46, 32), main);
      outer.position.y = 0.15;
      ear.add(fr(outer, 0.025));
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.32, 32), cream);
      inner.position.set(0, 0.12, 0.07);
      ear.add(inner);
      eye(s * 0.2, 1.5, 0.41, 0.095, -s * 0.3);
      brow(s * 0.2, 1.67, 0.42);
    }
    mouthAt = V3(0, 1.21, 0.56);
    hp = { r: 0.56, y: 1.46 };
    // Cola: esferas encadenadas que se curvan, con la punta blanca.
    tail = new THREE.Group();
    tail.position.set(0, 0.5, -0.25);
    body.add(tail);
    const path = new THREE.CatmullRomCurve3([V3(0, 0, 0), V3(0.3, 0.05, -0.25), V3(0.5, 0.4, -0.3), V3(0.42, 0.75, -0.2)]);
    for (let i = 0; i <= 9; i++) {
      const r = 0.1 + Math.sin((Math.PI * i) / 9) * 0.1;
      tail.add(fr(sph(r, i > 7 ? cream : main, path.getPoint(i / 9)), 0.07));
    }
  }

  // Boca: interior oscuro que se abre, con lengua.
  const mouthG = H(new THREE.Group(), mouthAt.x, mouthAt.y, mouthAt.z);
  const mouth = sph(0.08, new THREE.MeshPhysicalMaterial({ color: C("mouth", "#4A1426"), roughness: 0.6 }), V3(0, 0, 0), V3(1.2, 0.3, 0.5));
  mouthG.add(mouth);
  const tongue = sph(
    0.045 * Math.min(1.6, mw),
    new THREE.MeshPhysicalMaterial({ color: C("tongue", "#FF7A8F"), roughness: 0.5 }),
    V3(0, -0.025, 0.02),
    V3(1.2, 0.5, 0.6),
  );
  mouthG.add(tongue);

  // Audífonos con el aro del color del jugador: lo que tienen en común todos.
  const gear = new THREE.MeshPhysicalMaterial({ color: C("gear", "#2A2438"), roughness: 0.35, clearcoat: 0.8 });
  const padM = felt(C("pad", "#3A3248"));
  const band = new THREE.Mesh(new THREE.TorusGeometry(hp.r, 0.045, 14, 60, Math.PI), gear);
  band.position.set(0, hp.y - 0.9, 0);
  head.add(band);
  for (const s of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.13, 32), gear);
    cup.position.set(s * hp.r, hp.y - 0.9, 0);
    cup.rotation.z = Math.PI / 2;
    head.add(cup);
    const pad = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 12, 32), padM);
    pad.position.set(s * (hp.r - 0.07), hp.y - 0.9, 0);
    pad.rotation.y = Math.PI / 2;
    head.add(pad);
    const rg = new THREE.Mesh(
      new THREE.TorusGeometry(0.15, 0.02, 10, 40),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4 }),
    );
    rg.position.set(s * (hp.r + 0.07), hp.y - 0.9, 0);
    rg.rotation.y = Math.PI / 2;
    head.add(rg);
  }

  // Brazos delgados: el libre baila; el otro lleva el micrófono a la boca.
  const armM = kind === "alpaca" ? wool : main;
  const AF = kind === "monstruo" ? 0.09 : F;
  const sw = kind === "monstruo" ? 0.4 : 0.31;
  const sy = kind === "monstruo" ? 0.92 : 0.82;
  const reach = kind === "monstruo" ? -0.62 : -0.38;
  const free = new THREE.Group();
  free.position.set(-sw, sy, 0);
  free.add(fr(limb(V3(0, 0, 0), V3(-0.08, reach, 0.04), 0.075, armM), AF));
  body.add(free);
  const micArm = new THREE.Group();
  micArm.position.set(sw, sy, 0.04);
  const hand = V3(mouthAt.x - sw + 0.14, mouthAt.y - sy - 0.06, mouthAt.z - 0.02);
  micArm.add(fr(limb(V3(0, 0, 0), hand, 0.075, armM), AF));
  micArm.add(limb(hand, hand.clone().add(V3(-0.08, 0.05, 0.08)), 0.03, gear));
  const grill = new THREE.MeshPhysicalMaterial({
    color: C("mic", "#C9C5E0"),
    metalness: 0.85,
    roughness: 0.35,
    bumpMap: textures().fiber,
    bumpScale: 4,
  });
  micArm.add(sph(0.065, grill, hand.clone().add(V3(-0.11, 0.07, 0.11))));
  body.add(micArm);

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m.material as THREE.Material).userData.fur && !(m.material as THREE.Material).transparent) m.castShadow = true;
  });
  return { root, body, neck, head, mouth, tongue, eyes, brows, free, micArm, feet, tail, mw, mh };
}
