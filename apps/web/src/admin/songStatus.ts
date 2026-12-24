// El semáforo de cada canción, el mismo en todas las listas del admin: así se
// ve en cualquier lado si hay que revisarla.
import { ISSUES, LYRICS_ISSUES, REPORT_TEXT, reviewText, type AdminSong, type Issue } from "./library";

export type Light = "red" | "yellow" | "gray" | "blue" | "green";

/** Problemas de letra: rojo = la letra está mal; amarillo = la letra es buena pero los tiempos no; gris = hay que escucharla. */
export const LYRICS_LIGHT: Partial<Record<Issue, Light>> = {
  reported: "red",
  lyricsWrong: "red",
  noLyrics: "red",
  lyricsPartial: "red",
  lyricsOtherVersion: "yellow",
  unsyncedLyrics: "yellow",
  lyricsShifted: "yellow",
  lyricsUnclear: "gray",
};

/** El color, una palabra corta y el detalle (para el tooltip). */
export function songLight(s: AdminSong): { light: Light; label: string; tip: string } {
  if (s.report && s.issues.includes("reported"))
    return { light: "red", label: "Informada", tip: `${s.report.by} dijo que ${REPORT_TEXT[s.report.reason]}.` };
  const lyr = LYRICS_ISSUES.find((i) => s.issues.includes(i));
  if (lyr) return { light: LYRICS_LIGHT[lyr] ?? "gray", label: ISSUES[lyr].label, tip: s.review ? reviewText(s.review) : ISSUES[lyr].hint };
  if (s.reviewPending && s.lyricLines > 0)
    return {
      light: "blue",
      label: "Por revisar",
      tip: "Whisper todavía no escucha esta letra: se revisa sola en segundo plano (o ábrela y revísala tú).",
    };
  const serious = s.issues.find((i) => ISSUES[i].serious);
  if (serious) return { light: "red", label: ISSUES[serious].label, tip: ISSUES[serious].hint };
  if (s.issues.length)
    return {
      light: "gray",
      label: s.issues.length === 1 ? ISSUES[s.issues[0]].label : `${s.issues.length} datos por completar`,
      tip: s.issues.map((i) => ISSUES[i].label).join(" · "),
    };
  return {
    light: "green",
    label: s.review?.by === "user" ? "Revisada por ti" : "Bien",
    tip: s.review ? "La letra es la correcta y sale a tiempo." : "Todo en orden.",
  };
}
