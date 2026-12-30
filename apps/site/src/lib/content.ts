// Los textos de las secciones de la landing, en un solo lugar. Cada frase sale de lo que
// Taki hace de verdad (README, manual y términos): si cambia algo en la app, se cambia aquí.

export type IconName = "voice" | "lyrics" | "score" | "ready" | "duet" | "teams" | "trivia";

export interface Card {
  icon: IconName;
  title: string;
  body: string;
  href?: string;
}

export const FEATURES = {
  title: "Lo difícil lo hace sola",
  lead: "Cualquier canción de YouTube, no solo las versiones karaoke.",
  cards: [
    { icon: "voice", title: "Quita la voz", body: "Separa la voz de la música con IA para que cantes tú." },
    { icon: "lyrics", title: "Letra a tiempo", body: "La busca con sus tiempos y, si no está, la escribe escuchando la canción." },
    { icon: "score", title: "Puntaje en vivo", body: "Mide tu afinación mientras cantas, desde el micrófono de tu celular." },
    {
      icon: "ready",
      title: "Lista en un par de minutos",
      body: "Pegas el link y Taki baja el audio, reconoce la canción y la deja lista.",
    },
  ] satisfies Card[],
};

export const MODES = {
  title: "Modos de juego",
  lead: "El anfitrión arma la noche desde su celular.",
  cards: [
    {
      icon: "duet",
      title: "Karaoke libre y Batalla a dúo",
      body: "Cada quien pone sus canciones en la cola, solo o a dúo. O reta a alguien a la misma canción: gana la mejor voz o la favorita del público.",
      href: "/manual/modos/karaoke-libre/",
    },
    {
      icon: "teams",
      title: "Modo Equipos",
      body: "De 2 a 4 equipos, ronda por ronda: una persona de cada equipo canta la misma canción a la vez, y suman su voz y el voto del público.",
      href: "/manual/modos/equipos/",
    },
    {
      icon: "trivia",
      title: "Modo Trivia",
      body: "Suena un pedacito y sale una pregunta sobre tus canciones: quién la canta, de qué año, completa la letra. Respondes en tu celular y el más rápido suma más.",
      href: "/manual/modos/trivia/",
    },
  ] satisfies Card[],
};

export const PRIVACY = {
  title: "Privado y en tu casa",
  points: [
    "Sin cuentas ni nube: la música, la biblioteca y los nombres se quedan en tu compu.",
    "Tu voz no se graba ni sale de la casa: solo viaja el número de tu nota.",
    "Internet solo se usa para bajar canciones, letras y portadas.",
    "La app manda un registro de uso anónimo (sin nombres, títulos, letras ni audio) para saber qué mejorar.",
  ],
  link: { label: "Lee la privacidad", href: "/manual/ayuda/privacidad/" },
  // El servidor MCP solo maneja la biblioteca (buscar, agregar, corregir datos y letras),
  // no la sala: la frase no promete más que eso.
  agents:
    "¿Usas agentes de IA? Taki trae un servidor MCP para que tu asistente arme y cuide tu biblioteca: busca y agrega canciones y arregla letras.",
};
