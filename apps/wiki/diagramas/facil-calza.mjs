import { cajas, texto } from "./lib.mjs";

// Una línea de tiempo: arriba cuándo se oye la voz, abajo cuándo sale cada línea.
const voz = [
  [200, 120],
  [360, 110],
  [520, 130],
  [690, 110],
  [840, 100],
];
const letra = [205, 365, 600, 695, 845];
const ok = [true, true, false, true, true];

export default cajas({
  id: "facil-calza",
  titulo: "¿Cómo sabe Taki si la letra va a tiempo?",
  w: 960,
  h: 380,
  nodos: [
    ...voz.map(([x, w], i) => ({ id: `v${i}`, x, y: 60, w, h: 40, tono: "pub", titulo: "voz" })),
    ...letra.map((x, i) => ({ id: `l${i}`, x, y: 170, w: 90, h: 40, tono: ok[i] ? "ok" : "bad", titulo: `línea ${i + 1}` })),
    {
      id: "n",
      x: 110,
      y: 270,
      w: 740,
      h: 90,
      tono: "note",
      titulo: "4 de 5 líneas empiezan justo cuando arranca la voz: la letra calza",
      lineas: ["Si menos de la mitad calzan, Taki sospecha que la letra es", "de otra versión de la canción y trata de arreglarla"],
    },
  ],
  flechas: letra.map((_, i) => ({
    de: `v${i}`,
    a: `l${i}`,
    ds: "b@0.05",
    as: "t@0.05",
    recta: true,
    punteada: !ok[i],
    etiqueta: ok[i] ? "✓" : "✗",
  })),
  extra: [
    texto(20, 80, ["La voz se oye"], { clase: "dg-b", anchor: "start" }),
    texto(20, 190, ["Sale la línea"], { clase: "dg-b", anchor: "start" }),
    `<path class="dg-l" d="M200,240 H940" marker-end="url(#facil-calza-f)"/>`,
    texto(940, 256, ["tiempo →"], { clase: "dg-s", anchor: "end" }),
  ].join("\n"),
});
