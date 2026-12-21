// Temas visuales por género (los colores viven en design-tokens: --genre-*).
// Los ids de tema salen de taki-core/genre.rs.

export type Theme = {
  id: string;
  name: string;
  /** Prefijo de los tokens: --genre-<token>-bg, -1, -2, -3. */
  token: string;
  motion: string;
  /** 1–5: cuánto reacciona el fondo al ritmo. */
  intensity: number;
};

export const THEMES: Theme[] = [
  { id: "balada", name: "Balada", token: "balada", motion: "breathe", intensity: 1 },
  { id: "andina", name: "Pasillo y andina", token: "andina", motion: "float", intensity: 1 },
  { id: "pop", name: "Pop", token: "pop", motion: "bounce", intensity: 3 },
  { id: "rock", name: "Rock", token: "rock", motion: "flash", intensity: 5 },
  { id: "rap", name: "Rap / Hip-hop", token: "rap", motion: "eq", intensity: 4 },
  { id: "urbano", name: "Reggaetón / Urbano", token: "urbano", motion: "ring", intensity: 4 },
  { id: "salsa", name: "Salsa y bachata", token: "salsa", motion: "spin", intensity: 3 },
  { id: "cumbia", name: "Cumbia / Tropical", token: "tropical", motion: "wave", intensity: 3 },
  { id: "electronica", name: "Electrónica", token: "electronica", motion: "scan", intensity: 5 },
  { id: "ranchera", name: "Ranchera / Regional", token: "regional", motion: "twinkle", intensity: 2 },
  { id: "neon", name: "Neón Taki", token: "default", motion: "neon", intensity: 3 },
];

export const themeOf = (genre: string | null | undefined): Theme => THEMES.find((t) => t.id === genre) ?? THEMES[THEMES.length - 1];

/** Variables CSS del tema para poner en el contenedor de la pantalla. */
export function themeVars(genre: string | null | undefined): Record<string, string> {
  const t = themeOf(genre).token;
  return {
    "--g-bg": `var(--genre-${t}-bg)`,
    "--g-1": `var(--genre-${t}-1)`,
    "--g-2": `var(--genre-${t}-2)`,
    "--g-3": `var(--genre-${t}-3)`,
  };
}
