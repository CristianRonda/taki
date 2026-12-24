// La IA en el admin: modelos (orden y etiquetas del selector), costo estimado
// y cómo se escriben los dólares. Lo que cuesta de verdad lo calcula el servidor
// con los tokens que devuelve Groq.

export type ModelKind = "text" | "audio" | "other";
export type Model = {
  id: string;
  name: string;
  owner: string;
  kind: ModelKind;
  priceIn: number | null;
  priceOut: number | null;
  perHour: number | null;
  tps: number | null;
  quality: number;
  preview: boolean;
  active: boolean;
  status: "" | "new" | "price" | "gone";
  note: string;
};
export type Task = "trivia" | "facts" | "lyrics";
export type Sort = "rec" | "cheap" | "best" | "fast";

/** Lo que gasta, en promedio, cada cosa (para el «por cada 100»). */
export const TASKS: Record<Task, { label: string; kind: ModelKind; tin: number; tout: number; per: string; unit: string }> = {
  trivia: { label: "Preguntas de la trivia", kind: "text", tin: 160, tout: 60, per: "por 100 preguntas", unit: "pregunta" },
  facts: { label: "Resumir datos curiosos", kind: "text", tin: 1500, tout: 260, per: "por 100 canciones", unit: "canción" },
  lyrics: { label: "Sacar la letra (audio)", kind: "audio", tin: 0, tout: 0, per: "por 100 canciones", unit: "canción" },
};
/** Una canción promedio dura esto (para el audio). */
export const SONG_MIN = 3.8;

export const RECOMMENDED: Record<ModelKind, string> = {
  text: "openai/gpt-oss-20b",
  audio: "whisper-large-v3-turbo",
  other: "",
};

/** Se puede elegir: Groq lo tiene y sabemos cuánto cobra. */
export const usable = (m: Model) => m.active && (m.priceIn != null || m.perHour != null);

/** Costo de 100 (preguntas o canciones) con ese modelo, o null si no hay precio. */
export function estimate(m: Model, task: Task): number | null {
  const t = TASKS[task];
  if (t.kind === "audio") return m.perHour == null ? null : (m.perHour * Math.max(SONG_MIN * 60, 10) * 100) / 3600;
  if (m.priceIn == null || m.priceOut == null) return null;
  return (100 * (t.tin * m.priceIn + t.tout * m.priceOut)) / 1e6;
}

/** «US$ 0,00004», «US$ 0,012», «US$ 1,25». */
export function usd(v: number | null | undefined): string {
  if (v == null) return "—";
  const d = v === 0 ? 2 : v < 0.001 ? 5 : v < 1 ? 3 : 2;
  return "US$ " + v.toFixed(d).replace(".", ",");
}

export type Tag = { label: string; color: string };

export type PickRow = { m: Model; est: number | null; off: boolean; tags: Tag[]; note: string };

/** Las filas del selector: solo las del tipo de la tarea, las que no sirven al final. */
export function pickRows(models: Model[], task: Task, sort: Sort): PickRow[] {
  const t = TASKS[task];
  const rec = RECOMMENDED[t.kind];
  const rows = models.filter((m) => m.kind === t.kind);
  const ok = rows.filter(usable);
  const est = (m: Model) => estimate(m, task) ?? Infinity;
  const cheapest = ok.length ? ok.reduce((a, b) => (est(b) < est(a) ? b : a)).id : "";
  const best = ok.length ? ok.reduce((a, b) => (b.quality > a.quality || (b.quality === a.quality && est(b) < est(a)) ? b : a)).id : "";
  const fastest = ok.length ? ok.reduce((a, b) => ((b.tps ?? 0) > (a.tps ?? 0) ? b : a)).id : "";
  const key: Record<Sort, (m: Model) => number> = {
    rec: (m) => (m.id === rec ? -1e9 : 0) + est(m),
    cheap: (m) => est(m),
    best: (m) => -m.quality * 1e3 + Math.min(est(m), 999),
    fast: (m) => -(m.tps ?? 0),
  };
  return rows
    .slice()
    .sort(
      (a, b) =>
        Number(!usable(a)) - Number(!usable(b)) || Number(a.status === "gone") - Number(b.status === "gone") || key[sort](a) - key[sort](b),
    )
    .map((m) => {
      const tags: Tag[] = [];
      if (m.id === rec) tags.push({ label: "Recomendado", color: "var(--brand)" });
      if (m.id === cheapest) tags.push({ label: "Más barato", color: "var(--success)" });
      if (m.id === best) tags.push({ label: "Mejor", color: "var(--brand-3)" });
      if (t.kind === "text" && m.id === fastest) tags.push({ label: "Más rápido", color: "var(--brand-2)" });
      if (m.status === "new") tags.push({ label: "Nuevo", color: "var(--lime)" });
      if (m.preview) tags.push({ label: "Vista previa", color: "var(--ink-muted)" });
      if (m.status === "price") tags.push({ label: "Cambió de precio", color: "var(--gold)" });
      if (m.status === "gone") tags.push({ label: "Retirado", color: "var(--coral)" });
      const note =
        m.status === "gone"
          ? "Groq ya no lo ofrece. Si lo usabas, Taki pasó solo al recomendado."
          : m.priceIn == null && m.perHour == null
            ? "Groq no publica su precio («consultar con ventas»): Taki no podría cuidar el tope de gasto."
            : m.status === "price"
              ? m.note
              : m.preview
                ? "Vista previa: Groq puede quitarlo sin avisar. Taki pasaría solo al recomendado."
                : "";
      return { m, est: estimate(m, task), off: !usable(m), tags, note };
    });
}

/** «23 dic · 21:14». */
export function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString("es-EC", { day: "numeric", month: "short" }).replace(".", "");
  const hm = d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} · ${hm}`;
}

export const TASK_NAME: Record<Task, string> = { trivia: "Preguntas", facts: "Datos curiosos", lyrics: "Letra" };
export const TASK_COLOR: Record<Task, string> = { trivia: "var(--brand)", facts: "var(--brand-3)", lyrics: "var(--brand-2)" };

export const thousandsEs = (n: number) => n.toLocaleString("es-EC");
