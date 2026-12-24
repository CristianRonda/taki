import { cajas } from "./lib.mjs";

export default cajas({
  id: "facil-link",
  titulo: "Qué pasa cuando pegas un link",
  w: 960,
  h: 400,
  nodos: [
    {
      id: "a",
      x: 20,
      y: 40,
      w: 270,
      h: 100,
      titulo: "1. Encuentra el video",
      lineas: ["Reconoce el link y averigua", "el artista y la canción"],
    },
    { id: "b", x: 345, y: 40, w: 270, h: 100, tono: "infra", titulo: "2. Baja el audio", lineas: ["Solo el sonido, de YouTube"] },
    {
      id: "c",
      x: 670,
      y: 40,
      w: 270,
      h: 100,
      tono: "infra",
      titulo: "3. Busca la letra",
      lineas: ["En una biblioteca abierta", "de letras con tiempos"],
    },
    { id: "d", x: 670, y: 210, w: 270, h: 100, tono: "infra", titulo: "4. Quita la voz", lineas: ["Una IA separa la voz", "de la música"] },
    { id: "e", x: 345, y: 210, w: 270, h: 100, titulo: "5. Revisa la letra", lineas: ["¿Sale cuando se canta?", "Si no, la arregla sola"] },
    { id: "f", x: 20, y: 225, w: 270, h: 70, forma: "pildora", tono: "ok", titulo: "6. ¡Lista para cantar!" },
    {
      id: "n",
      x: 20,
      y: 340,
      w: 920,
      h: 44,
      tono: "note",
      titulo: "Desde el paso 1 ya aparece en la cola como «preparando». Todo tarda uno o dos minutos.",
    },
  ],
  flechas: [
    { de: "a", a: "b" },
    { de: "b", a: "c" },
    { de: "c", a: "d", ds: "b", as: "t" },
    { de: "d", a: "e", ds: "l", as: "r" },
    { de: "e", a: "f", ds: "l", as: "r" },
  ],
});
