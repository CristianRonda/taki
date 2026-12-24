import { secuencia } from "./lib.mjs";

export default secuencia({
  id: "secuencia-voz",
  titulo: "Cómo se mide la voz en vivo",
  separacion: 230,
  actores: [
    { id: "p", t: "Quien canta", persona: true, tono: "pub" },
    { id: "cel", t: "Su celular", sub: "/phone · pitch.ts", tono: "pub" },
    { id: "srv", t: "taki-server", sub: "Room · VoiceTracker", tono: "staff" },
    { id: "tv", t: "TV", sub: "/tv · <audio>", tono: "pub" },
  ],
  pasos: [
    {
      bucle: "cada 1,5 s mientras suena",
      pasos: [
        { de: "tv", a: "srv", t: "position {itemId, posMs}" },
        { de: "srv", a: "srv", t: "set_position:\n{posMs, at: now}" },
        { de: "srv", a: "cel", t: "room {position, serverNow}", tipo: "async" },
      ],
    },
    { nota: "clockOffset = serverNow − Date.now()", sobre: ["cel"] },
    {
      bucle: "cada 100 ms",
      pasos: [
        { de: "p", a: "cel", t: "canta" },
        { de: "cel", a: "cel", t: "songMs = posMs + now + offset − at\npaso alto 150 Hz · YIN → cents" },
      ],
    },
    { de: "cel", a: "srv", t: "voice {frames} (cada ~200 ms)" },
    { de: "srv", a: "srv", t: "feed: nota contra la melodía\n±100 cents afinado · ±35 perfecto" },
    { de: "srv", a: "tv", t: "voice {player, live}", tipo: "async" },
    { de: "srv", a: "cel", t: "voice {player, live}", tipo: "async" },
    { nota: "«¡Perfecto!» · combo · puntos", sobre: ["cel", "tv"] },
  ],
});
