// Los textos de las secciones de la landing, en un solo lugar. Cada frase sale de lo que
// Taki hace de verdad (README, manual y términos): si cambia algo en la app, se cambia aquí.
import type { Os } from "./os";

export type IconName =
  "voice" | "lyrics" | "score" | "ready" | "duet" | "teams" | "trivia" | "mac" | "windows" | "linux" | "code" | "globe";

export interface Card {
  icon: IconName;
  title: string;
  body: string;
  href?: string;
}

// La bajada del hero. También es la descripción de Taki en los datos estructurados (seo.ts).
export const HERO = {
  // El nombre accesible del h1: el logo «taki.» va con aria-hidden, así que el nombre va aquí.
  title: "Taki: karaoke gratis para tu casa",
  lead: "El karaoke gratis para tu casa. Pega un link de YouTube y canten con la letra a tiempo, desde el celular.",
  // Solo se ve cuando el logo de notas ya está pintando (hero.css, [data-hero-live]).
  hint: "Baja y mira cómo el logo se vuelve música",
};

// Los tres pasos de «Cómo funciona» (Story.astro).
export const STORY = {
  title: "Cómo funciona",
  steps: [
    { title: "Conecta la compu a la TV", body: "Abre Taki y la TV se vuelve el escenario." },
    { title: "Escanean el QR", body: "Los invitados entran desde el celular. No instalan nada." },
    { title: "Pegan un link y cantan", body: "Taki quita la voz, pinta la letra a tiempo y puntúa cómo cantas." },
  ],
};

export const FEATURES = {
  title: "Lo difícil lo hace sola",
  lead: "Cualquier canción de YouTube, no solo las versiones karaoke.",
  cards: [
    { icon: "voice", title: "Quita la voz", body: "Separa la voz de la música con la IA que instala el Doctor, para que cantes tú." },
    {
      icon: "lyrics",
      title: "Letra a tiempo",
      body: "La busca con sus tiempos y, si no está, la escribe escuchando la canción (con Whisper o una key de Groq).",
    },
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
    // más importa sin prometer de menos: la trivia busca datos curiosos y Groq, si hay key,
    // recibe el audio y también los títulos y artistas (tabla «Qué sale a internet»).
    "Internet se usa para bajar canciones, letras, portadas y los datos curiosos de la trivia. Si pones una key de Groq, Groq recibe el audio para sacar la letra y los títulos y artistas para la trivia.",
    "La app manda un registro de uso anónimo (sin nombres, títulos, letras ni audio) para saber qué mejorar. Es parte de Taki y no se apaga.",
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

// Preguntas frecuentes. Las respuestas van en texto plano (sin HTML ni Markdown) porque de
// aquí mismo sale el JSON-LD de FAQPage. Cada dato sale del README, la instalación, el manual
// y la privacidad: los números del disco son los de la tabla de requisitos del README.
export const FAQ: { q: string; a: string }[] = [
  {
    q: "¿Es gratis?",
    a: "Sí. Taki es gratis y de código abierto, con la licencia AGPL-3.0. No tiene anuncios ni suscripción.",
  },
  {
    q: "¿Necesito internet?",
    a: "Para bajar canciones, letras, portadas y los datos curiosos de la trivia, y la primera vez, para que el Doctor instale lo que falta. Lo que ya bajaste queda en la biblioteca de tu compu y se canta igual.",
  },
  {
    q: "¿Funciona con mi Smart TV?",
    a: "La TV muestra la pantalla de la compu: conéctala por HDMI o, desde una Mac, por AirPlay. No hace falta instalar nada en la TV.",
  },
  {
    q: "¿Los invitados tienen que instalar algo?",
    a: "No. Escanean el QR de la TV y entran desde el navegador del celular, en iPhone o Android. Solo tienen que estar en el mismo WiFi que la compu.",
  },
  {
    q: "¿Qué compu necesito?",
    a: "Una con macOS, Windows 10/11 o Linux y 1 GB libre; cada canción ocupa unos 5 MB. Se recomiendan 5 GB, porque la IA que quita la voz ocupa unos 2 GB.",
  },
  {
    q: "¿Mi voz o mis datos salen de la casa?",
    a: "Tu voz no se graba ni sale: solo viaja el número de tu nota. La música, la biblioteca y los nombres se quedan en la compu. Si pones una key de Groq, Groq recibe el audio para sacar la letra y los títulos y artistas para la trivia. La app manda un registro de uso anónimo, sin nombres, títulos, letras ni audio.",
  },
  {
    q: "¿Puedo usar canciones de YouTube?",
    a: "Taki baja el audio que tú eliges para cantarlo en tu casa. Úsalo solo para un karaoke personal y privado: no lo vendas, no lo compartas fuera de tu casa ni lo uses en eventos públicos. Lo explican los términos.",
  },
  {
    q: "¿Cómo uso el micrófono del celular?",
    a: "Tu celular es el micrófono. La primera vez, el navegador dice que la conexión no es privada, porque Taki usa un certificado de tu casa. En Android toca Avanzado y Continuar; en iPhone, Mostrar detalles y visitar este sitio web. Luego permite el micrófono. Sin él igual cantas, pero sin puntaje.",
  },
  {
    q: "¿Puedo cantar a dúo o por equipos?",
    a: "Sí: puedes cantar a dúo, retar a alguien en una Batalla, jugar en Modo Equipos (de 2 a 4 equipos) o en Modo Trivia.",
  },
];

// «Invítame un café» (Support.astro, en la landing y en /apoyar/). Deuna es para Ecuador y
// PayPal para el resto. El QR va con su instrucción: el link de cobro de Deuna no sirve como
// botón (support.ts), así que en el celular se ofrece guardar el QR.
export const SUPPORT = {
  title: "Invítame un café",
  lead: "Taki es gratis y lo hago en mis ratos libres. Si te alegró una noche, invítame un café.",
  deuna: {
    title: "Desde Ecuador",
    body: "Pagas con la app Deuna, desde tu celular.",
    scan: "Abre Deuna y escanea este código.",
    qrLabel: "Código QR para pagar con Deuna",
    save: "Guardar QR",
    saveHint: "¿Estás en el celular? Guarda el QR y escanéalo desde la galería en Deuna.",
  },
  paypal: {
    title: "Desde cualquier país",
    body: "Con PayPal: se abre su página para pagar, en una pestaña nueva.",
    cta: "Invitar con PayPal",
  },
  page: {
    title: "Apoya a Taki",
    lead: "Taki es gratis, sin anuncios ni suscripción, y lo hago en mis ratos libres desde Ecuador. Si te alegró una noche, puedes invitarme un café.",
    uses: [
      "Lo que llega ayuda a cubrir lo que cuesta mantener Taki y me da más horas para mejorarlo.",
      "Apoyar es voluntario: Taki es y seguirá siendo gratis para todos.",
      "También ayuda contarle a alguien, reportar un error o proponer un cambio en GitHub.",
    ],
  },
};
