// El glosario del manual, en un solo lugar: de aquí salen la página «Glosario» y las
// definiciones que aparecen al pasar el mouse (o tocar) sobre un término en cualquier
// página (plugins/rehype-glossary.ts).
//
// `forms`: cómo aparece en el texto (singular, plural…). Solo términos que no se
// confunden con el uso común: «noche» sola no está (es también la noche de verdad);
// tampoco «pantalla» ni «canción».

/** @type {Array<{ term: string; forms: string[]; def: string }>} */
export const GLOSSARY = [
  {
    term: "Sala",
    forms: ["sala", "salas", "Sala"],
    def: "La noche de karaoke abierta en la compu: la TV, los celulares que entraron y su cola. Hay una sola a la vez.",
  },
  {
    term: "Código de la sala",
    forms: ["código de la sala", "Código de la sala"],
    def: "Las cuatro letras que muestra la TV (por ejemplo, DUNA). Con ellas o con el QR, cada celular entra a la sala.",
  },
  {
    term: "Anfitrión",
    forms: ["anfitriona", "anfitrión", "Anfitrión", "anfitriones"],
    def: "Quien manda la noche: elige el modo de juego, empieza la noche, pausa o salta canciones y maneja la TV. Lleva una corona dorada.",
  },
  {
    term: "Cola",
    forms: ["cola", "colas"],
    def: "Las canciones que esperan su turno, en orden. Cada quien agrega las suyas y el anfitrión puede reordenarlas.",
  },
  {
    term: "Dúo",
    forms: ["dúo", "dúos", "Dúo"],
    def: "Una canción que cantan dos personas a la vez. Cada una sigue su parte de la letra, con su color.",
  },
  {
    term: "Voz guía",
    forms: ["voz guía", "Voz guía"],
    def: "La voz original de la canción, bajita, para no perderse. Se apaga o se sube desde el celular de quien canta o desde el menú del anfitrión.",
  },
  {
    term: "Puntaje de voz",
    forms: ["puntaje de voz"],
    def: "Lo que mide el micrófono del celular de quien canta: qué tan cerca está su tono de la melodía. Necesita entrar por HTTPS.",
  },
  {
    term: "Voto secreto",
    forms: ["voto secreto", "votos secretos", "Voto secreto"],
    def: "Las estrellas (de 1 a 5) que el público le da a quien canta desde su celular. Nadie sabe quién votó qué, salvo que quien cantó decida revelarlo.",
  },
  {
    term: "Revelar",
    forms: ["revelar", "revela", "Revelar"],
    def: "Mostrar en la TV quién dio cuántas estrellas. Solo lo decide quien cantó, al terminar su canción.",
  },
  {
    term: "Los Premios",
    forms: ["Los Premios"],
    def: "Al final de la noche, el público vota por categorías («Voz de ángel», «Rey del drama»…) y la TV muestra a los ganadores.",
  },
  {
    term: "Doctor",
    forms: ["Doctor", "el Doctor"],
    def: "La revisión que hace Taki cada vez que se abre: si están los programas, la carpeta, el WiFi, internet y el micrófono. Arregla lo que pueda con un botón.",
  },
  {
    term: "Biblioteca",
    forms: ["biblioteca", "Biblioteca"],
    def: "Las canciones que Taki ya bajó y preparó en la compu. Se cantan sin esperar y se manejan desde el admin.",
  },
  {
    term: "Categoría",
    forms: ["categorías", "categoría"],
    def: "El tipo de canciones que sugiere la noche (Los 90, Reggaetón, Baladas…). Se pueden elegir varias y se hace un mix.",
  },
  {
    term: "Modo de juego",
    forms: ["modo de juego", "modos de juego", "Modo de juego"],
    def: "Cómo se juega la noche: Karaoke libre, Batalla a dúo, Equipos o Trivia musical. Lo elige el anfitrión.",
  },
  {
    term: "Escenario 3D",
    forms: ["Escenario 3D", "escenario 3D"],
    def: "Una vista de la TV con los personajes cantando en un escenario. La otra es la Clásica, con la letra grande.",
  },
  { term: "Tribuna", forms: ["tribuna", "Tribuna"], def: "En el modo Equipos, quien no está en ningún equipo: no canta pero vota." },
];
