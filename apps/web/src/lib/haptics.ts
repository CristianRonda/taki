// Vibración corta del celular. Android la tiene; el iPhone no la deja usar desde
// la web, así que ahí no pasa nada (y no falla).
const vibrate = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Algunos navegadores la bloquean sin un toque reciente: no importa.
  }
};

/** Un toque: votar, elegir, cambiar el año. */
export const buzz = () => vibrate(18);

/** Doble: se cerró la votación y salen los resultados. */
export const buzzDouble = () => vibrate([30, 70, 30]);

/** Muy corto: cada año que pasa en el panel del año. */
export const tick = () => vibrate(6);
