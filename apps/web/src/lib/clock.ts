/** Lo que hace falta de un AudioContext para leer su reloj. */
type AudioClock = { state: string; currentTime: number };

/**
 * Reloj de una animación en segundos, que empieza en `from`. Si el audio suena, manda
 * el reloj del audio (así imagen y sonido van juntos); si no, el de la página.
 *
 * El audio puede nacer en pausa y arrancar después: en la app de escritorio (WKWebView)
 * el AudioContext sale «suspended» y a los pocos milisegundos pasa a «running». Mezclar
 * los dos relojes dejaba el tiempo en negativo y la animación congelada en el cuadro 0,
 * así que al arrancar el audio se engancha donde iba la página, sin saltos.
 *
 * `lead` es el adelanto con que se programaron los sonidos (`currentTime + lead`).
 */
export function animClock(pageNow: () => number, ctx: AudioClock | null, lead: number, from = 0) {
  const pageStart = pageNow() - from;
  // Origen del reloj del audio: si ya suena, el mismo con que se programaron los sonidos.
  let audioStart: number | null = ctx && ctx.state === "running" ? ctx.currentTime + lead - from : null;
  return (c: AudioClock | null): number => {
    const page = pageNow() - pageStart;
    if (!c || c.state !== "running") return page;
    if (audioStart == null) audioStart = c.currentTime - page;
    return c.currentTime - audioStart;
  };
}
