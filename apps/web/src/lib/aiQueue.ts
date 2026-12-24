// La cola de la IA y lo que tiene cada canción para la trivia: tipos, los chips
// de la columna «Trivia» y cuánto cuesta cada trabajo con los modelos elegidos.
import { useEffect, useState } from "react";
import { getJson } from "./api";
import { estimate, type Model, type Task } from "./ai";

/** Lo que tiene una canción para la trivia (`SongTrivia` del servidor). */
export type SongTrivia = { questions: number; facts: number; pending: number; emoji: boolean; retold: boolean };
export const NO_TRIVIA: SongTrivia = { questions: 0, facts: 0, pending: 0, emoji: false, retold: false };

export type Job = "facts" | "emoji" | "retold" | "artist";
export const JOB: Record<Job, { label: string; task: Task }> = {
  facts: { label: "Datos curiosos", task: "facts" },
  emoji: { label: "Emojis", task: "trivia" },
  retold: { label: "Letra contada raro", task: "trivia" },
  artist: { label: "Datos del artista", task: "facts" },
};

export type QueueItem = {
  id: number;
  key: string;
  title: string;
  artist: string;
  job: Job;
  what: string;
  /** La pidió el administrador (va primero). */
  mine: boolean;
  redo: boolean;
};
export type Rate = {
  reqLimit: number | null;
  reqLeft: number | null;
  reqResetS: number | null;
  tokLimit: number | null;
  tokLeft: number | null;
  tokResetS: number | null;
  waitUntil: string | null;
  daily: boolean;
  /** La espera es por Wikipedia, no por Groq. */
  wiki: boolean;
};
export type QueueState = "run" | "wait" | "day" | "sing" | "paused" | "off" | "empty";
export type QueueStatus = {
  state: QueueState;
  blocked: string | null;
  current: QueueItem | null;
  /** Lo que va en la tanda que se está pidiendo: emojis y letra contada (hasta 20 canciones) o datos (de a 3). */
  batch: { key: string; job: Job }[];
  /** Lo de segundo plano espera a propósito: gotea (`reserve` false) o solo queda la reserva para lo tuyo. */
  pace: { reserve: boolean; until: string; keep: number | null } | null;
  items: QueueItem[];
  mine: number;
  background: number;
  backgroundOn: boolean;
  rate: Rate;
};

export const TRIVIA_TABS = [
  { id: "", label: "Todas" },
  { id: "none", label: "Sin trivia" },
  { id: "nofacts", label: "Sin datos" },
  { id: "review", label: "Datos por revisar" },
] as const;
export type TriviaTab = (typeof TRIVIA_TABS)[number]["id"];

export const CHIP_ICON = {
  q: "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V15M12 19h.01",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  ok: "M5 12.5l4.5 4.5L19 7.5",
  dot: "M12 12h.01",
};

export type Chip = { label: string; tip: string; color: string; icon: string };

/** Los chips de la columna «Trivia» (canvas «Admin-Canciones»). */
export function triviaChips(t: SongTrivia | undefined): Chip[] {
  const s = t ?? NO_TRIVIA;
  const out: Chip[] = [];
  if (!s.questions && !s.facts && !s.emoji && !s.retold)
    out.push({ label: "Sin trivia", tip: "Todavía no tiene preguntas ni datos", color: "var(--ink-muted)", icon: CHIP_ICON.dot });
  if (s.questions)
    out.push({
      label: String(s.questions),
      tip: `${s.questions} ${s.questions === 1 ? "pregunta" : "preguntas"} en el banco`,
      color: "var(--brand)",
      icon: CHIP_ICON.q,
    });
  if (s.facts)
    out.push(
      s.pending
        ? {
            label: `${s.facts} · ${s.pending} por revisar`,
            tip: `${s.facts} datos curiosos, ${s.pending} por revisar`,
            color: "var(--gold)",
            icon: CHIP_ICON.bulb,
          }
        : { label: String(s.facts), tip: `${s.facts} datos curiosos aprobados`, color: "var(--brand-3)", icon: CHIP_ICON.bulb },
    );
  if (s.emoji) out.push({ label: "Emojis", tip: "La IA ya contó el título con emojis", color: "var(--success)", icon: CHIP_ICON.ok });
  if (s.retold) out.push({ label: "Letra", tip: "La IA ya contó una línea de la letra", color: "var(--success)", icon: CHIP_ICON.ok });
  return out;
}

/** Cuánto cuesta una consulta de cada trabajo con los modelos elegidos (null: sin precio). */
export type JobCost = Record<Job, number | null>;

export function useJobCost(): JobCost | null {
  const [cost, setCost] = useState<JobCost | null>(null);
  useEffect(() => {
    getJson<{ tasks: { task: Task; model: Model | null }[] }>("/api/admin/ai")
      .then((r) => {
        const per = (t: Task) => {
          const m = r.tasks.find((x) => x.task === t)?.model;
          const e = m ? estimate(m, t) : null;
          return e == null ? null : e / 100;
        };
        setCost({ facts: per("facts"), emoji: per("trivia"), retold: per("trivia"), artist: per("facts") });
      })
      .catch(() => setCost(null));
  }, []);
  return cost;
}

/** «~US$ 0,0012» para n consultas de cada trabajo. */
export function sumCost(cost: JobCost | null, jobs: Partial<Record<Job, number>>): number | null {
  if (!cost) return null;
  let total = 0;
  for (const [j, n] of Object.entries(jobs) as [Job, number][]) {
    const c = cost[j];
    if (c == null) return null;
    total += c * n;
  }
  return total;
}

/** La hora «HH:MM» de un ISO; si es otro día, «mañana a las HH:MM». */
export function clock(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const hm = d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `a las ${hm}` : `mañana a las ${hm}`;
}

/** Cuándo sigue la cola, en una frase («Sigue sola a las 11:52»). */
export function resumes(r: Rate): string {
  return r.waitUntil ? `Sigue sola ${clock(r.waitUntil)}.` : "Sigue sola en un rato.";
}
