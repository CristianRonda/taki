// Quién canta cada línea de la letra cuando cantan varios.
// - Si la canción tiene voces reconocidas («Romeo», «Don Omar») y la letra trae
//   qué voz canta cada línea (`parts`), canta quien eligió esa voz.
// - Si no, el reparto de siempre: A, B, juntos (o turnos en la batalla).
import type { QueueItem } from "@taki/protocol";

/** Índices (en `item.singers`) de quienes cantan la línea. */
export type Who = number[];

/** -1 en `parts`: la cantan todos. */
export const ALL = -1;

export function whoSings(
  item: Pick<QueueItem, "singers" | "roles" | "battle" | "song">,
  parts: number[] | null | undefined,
  idx: number,
): Who {
  const n = item.singers.length;
  const everyone = Array.from({ length: n }, (_, i) => i);
  if (n < 2 || idx < 0) return n ? [0] : [];
  // Batalla: la misma canción para los dos, de principio a fin.
  if (item.battle) return everyone;
  const voices = item.song.voices ?? [];
  if (voices.length >= 2 && parts && parts.length) {
    const v = parts[idx];
    if (v == null || v === ALL) return everyone;
    const roles = item.roles?.length === n ? item.roles : everyone;
    const who = everyone.filter((i) => roles[i] === v);
    // Nadie eligió esa voz (son menos personas que voces): la cantan todos.
    return who.length ? who : everyone;
  }
  // Sin voces reconocidas: A, B, juntos (solo los dos primeros se turnan).
  const turn = idx % 3;
  return turn === 2 ? everyone : [Math.min(turn, n - 1)];
}

/** Nombre de la voz que canta cada quien (si la canción tiene voces). */
export function roleName(item: Pick<QueueItem, "singers" | "roles" | "song">, singerIdx: number): string | null {
  const voices = item.song.voices ?? [];
  if (voices.length < 2) return null;
  const r = item.roles?.length === item.singers.length ? item.roles[singerIdx] : singerIdx;
  return voices[r] ?? null;
}

/** Las voces que todavía nadie eligió. */
export function freeVoices(item: Pick<QueueItem, "singers" | "roles" | "song">): number[] {
  const voices = item.song.voices ?? [];
  const taken = item.roles?.length === item.singers.length ? item.roles : item.singers.map((_, i) => i);
  return voices.map((_, i) => i).filter((i) => !taken.includes(i));
}

/** Cuántas personas caben: dos en dúo o batalla; una por voz si tiene más (hasta 4). */
export function maxSingers(item: Pick<QueueItem, "battle" | "song">) {
  return item.battle ? 2 : Math.min(4, Math.max(2, item.song.voices?.length ?? 0));
}
