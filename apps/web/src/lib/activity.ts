// Textos de la burbuja de actividad (ui/ActivityBubble.tsx): qué está haciendo
// Taki en segundo plano, según /api/admin/activity (taki-server/src/activity.rs).

type Stage = "metadata" | "download" | "lyrics" | "instrumental" | "melody";
type Wait = "paused" | "singing" | "busy" | "importing";
type Fix = "fromAudio" | "resync" | "reanalyze" | "voices";
/** Lo que hace «Arreglar todas» con cada una. */
type AutoFix = "shift" | "resync";
export type Task = {
  kind: "queue" | "import" | "separate" | "review" | "fixAll" | "export" | "package" | "fix";
  what?: Fix | AutoFix | null;
  title: string | null;
  artist: string | null;
  stage: Stage | null;
  pct: number | null;
  done: number | null;
  total: number | null;
  found: number | null;
  waiting: Wait | null;
  sinceMs: number | null;
};

export const KIND: Record<Task["kind"], { title: string; short: string }> = {
  queue: { title: "Preparando para la cola", short: "Cola" },
  import: { title: "Cargando canciones", short: "Cargando" },
  separate: { title: "Quitando la voz con IA", short: "IA" },
  review: { title: "Revisando letras con Whisper", short: "Letras" },
  fixAll: { title: "Arreglando letras", short: "Arreglos" },
  export: { title: "Armando el paquete", short: "Paquete" },
  package: { title: "Importando el paquete", short: "Paquete" },
  fix: { title: "Arreglando una canción", short: "Arreglo" },
};

/** Los arreglos pedidos desde el detalle de una canción. */
export const FIX: Record<Fix, { title: string; short: string; doing: string }> = {
  fromAudio: { title: "Sacando la letra del audio", short: "Letra del audio", doing: "Escuchando" },
  resync: { title: "Sincronizando con el audio", short: "Sincronizando", doing: "Sincronizando" },
  reanalyze: { title: "Volviendo a analizar", short: "Analizando", doing: "Analizando" },
  voices: { title: "Reconociendo las voces", short: "Voces", doing: "Escuchando" },
};

/** El título de una tarea (los arreglos dicen cuál). */
export function titleOf(t: Task): string {
  return t.kind === "fix" && t.what && t.what in FIX ? FIX[t.what as Fix].title : (KIND[t.kind]?.title ?? "Trabajando");
}

export const STAGE: Record<Stage, string> = {
  metadata: "buscando los datos",
  download: "bajando",
  lyrics: "buscando la letra",
  instrumental: "quitando la voz",
  melody: "sacando la melodía",
};

export const WAIT: Record<Wait, string> = {
  paused: "En pausa: la pausaste tú (Con problemas → Letras → Seguir)",
  singing: "En pausa: alguien está cantando",
  busy: "Esperando a que la compu se desocupe",
  importing: "En pausa: primero termina la carga",
};

/** Avance de 0 a 1 (`null`: no se sabe). */
export function progressOf(t: Task): number | null {
  if (t.total && t.done != null) return Math.min(1, t.done / t.total);
  if (t.pct != null) return t.pct / 100;
  return null;
}

/** La línea corta de la pastilla: «Letras · 12 de 107». */
export function shortLine(t: Task): string {
  if (t.kind === "fix") return t.what && t.what in FIX ? FIX[t.what as Fix].short : KIND.fix.short;
  const k = KIND[t.kind]?.short ?? "Trabajando";
  if (t.waiting === "busy") return `${k} · esperando`;
  if (t.waiting) return `${k} · en pausa`;
  if (t.kind === "separate" && t.total) return `${k} · quedan ${t.total}`;
  if (t.total && t.done != null) return `${k} · ${t.done} de ${t.total}`;
  if (t.stage) return `${k} · ${STAGE[t.stage]}${t.stage === "download" && t.pct ? ` ${t.pct} %` : ""}`;
  return k;
}

/** Qué está haciendo con la de ahora. */
export function detailLine(t: Task): string | null {
  const song = t.title ? `«${t.title}»${t.artist ? ` de ${t.artist}` : ""}` : null;
  switch (t.kind) {
    case "review":
      return song ? `Escuchando ${song}` : null;
    case "separate":
      return song ? `Separando ${song}` : null;
    case "fix":
      return song ? `${t.what && t.what in FIX ? FIX[t.what as Fix].doing : "Arreglando"} ${song}` : null;
    case "fixAll":
      return song ? `${t.what === "shift" ? "Corriendo" : "Sincronizando"} ${song}` : null;
    case "export":
    case "package":
      return t.title;
    default:
      return song && t.stage ? `${song}: ${STAGE[t.stage]}${t.pct ? ` (${t.pct} %)` : ""}` : song;
  }
}

export function countLine(t: Task): string | null {
  if (t.kind === "separate") return t.total ? `Quedan ${t.total}` : null;
  if (t.kind === "queue") return t.total && t.total > 1 ? `${t.total} canciones` : null;
  const parts = [];
  if (t.total) parts.push(`${t.done ?? 0} de ${t.total}`);
  if (t.found) parts.push(t.kind === "fixAll" ? `${t.found} ya quedaron bien` : `${t.found} con algo por revisar`);
  return parts.join(" · ") || null;
}

export function elapsed(sinceMs: number, now: number) {
  const s = Math.max(0, Math.floor((now - sinceMs) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
