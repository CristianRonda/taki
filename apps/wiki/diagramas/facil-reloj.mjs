import { cajas } from "./lib.mjs";

export default cajas({
  id: "facil-reloj",
  titulo: "Cómo sabe tu celular por dónde va la canción",
  w: 960,
  h: 330,
  nodos: [
    {
      id: "tv",
      x: 20,
      y: 40,
      w: 260,
      h: 100,
      tono: "pub",
      titulo: "La TV",
      lineas: ["«Voy en el 1:05»", "(avisa cada segundo y medio)"],
    },
    {
      id: "pc",
      x: 350,
      y: 40,
      w: 260,
      h: 100,
      tono: "staff",
      titulo: "La compu",
      lineas: ["Lo anota con la hora", "de su reloj y avisa a todos"],
    },
    {
      id: "cel",
      x: 680,
      y: 40,
      w: 260,
      h: 100,
      tono: "pub",
      titulo: "Tu celular",
      lineas: ["«Pasó medio segundo desde", "el aviso: va en el 1:05,5»"],
    },
    {
      id: "n",
      x: 120,
      y: 200,
      w: 720,
      h: 100,
      tono: "note",
      titulo: "Como cuando alguien te dice la hora",
      lineas: [
        "El celular no necesita escuchar la canción: le basta saber",
        "en qué segundo iba en el último aviso y cuánto ha pasado.",
        "Así resalta la línea correcta y compara tu nota con la que toca.",
      ],
    },
  ],
  flechas: [
    { de: "tv", a: "pc" },
    { de: "pc", a: "cel" },
  ],
});
