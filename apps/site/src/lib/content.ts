// Los textos de las secciones de la landing, en un solo lugar. Cada frase sale de lo que
// Taki hace de verdad (README, manual y términos): si cambia algo en la app, se cambia aquí.
import type { Os } from "./os";

export type IconName = "voice" | "lyrics" | "score" | "ready" | "duet" | "teams" | "trivia" | "mac" | "windows" | "linux" | "code";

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
    // La lista entera de a dónde sale algo está en la privacidad del manual; aquí va lo que
    // más importa sin prometer de menos: la trivia busca datos curiosos y Groq recibe el audio.
    "Internet se usa para bajar canciones, letras, portadas y los datos curiosos de la trivia. Si pones una key de Groq, el audio va a Groq solo para sacar la letra.",
    "La app manda un registro de uso anónimo (sin nombres, títulos, letras ni audio) para saber qué mejorar.",
  ],
  link: { label: "Lee la privacidad", href: "/manual/ayuda/privacidad/" },
  // El servidor MCP solo maneja la biblioteca (buscar, agregar, corregir datos y letras),
  // no la sala: la frase no promete más que eso.
  agents:
    "¿Usas agentes de IA? Taki trae un servidor MCP para que tu asistente arme y cuide tu biblioteca: busca y agrega canciones y arregla letras.",
};

export const DOWNLOADS = {
  title: "Bájalo gratis",
  // La línea de requisitos del README, tal cual: los celulares no instalan nada.
  requirements: "La compu: macOS, Windows 10/11 o Linux, 1 GB libre. Los celulares no instalan nada: entran con el QR.",
  install: { label: "Cómo instalarlo", href: "/manual/empezar/instalar/" },
  systems: [
    { os: "mac", icon: "mac", title: "macOS", detail: "Apple Silicon e Intel", cta: "Descargar para Mac" },
    { os: "windows", icon: "windows", title: "Windows", detail: "Windows 10/11", cta: "Descargar para Windows" },
    { os: "linux", icon: "linux", title: "Linux", detail: ".deb o AppImage, de 64 bits", cta: "Descargar para Linux" },
  ] satisfies { os: Os; icon: IconName; title: string; detail: string; cta: string }[],
};

export const OPEN_SOURCE = {
  title: "Hecho a la vista de todos",
  body: "Taki es código abierto con la licencia AGPL-3.0. Puedes ver cómo funciona, proponer cambios o reportar un error.",
};
