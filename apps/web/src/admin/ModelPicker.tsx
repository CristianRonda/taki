// Elegir el modelo de una tarea (canvas «Admin-IA»): ordenable por recomendado,
// más barato, mejor y más rápido, con el costo por cada 100 y lo que se sabe de
// cada uno. Los que no se pueden usar (sin precio o retirados) van al final.
import { useState } from "react";
import { pickRows, TASKS, usd, type Model, type Sort, type Task } from "../lib/ai";
import { Modal, send } from "./ui";

const SORTS: { id: Sort; label: string }[] = [
  { id: "rec", label: "Recomendado" },
  { id: "cheap", label: "Más barato" },
  { id: "best", label: "Mejor" },
  { id: "fast", label: "Más rápido" },
];

export function ModelPicker(p: {
  task: Task;
  models: Model[];
  current: string;
  onPick: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const t = TASKS[p.task];
  const audio = t.kind === "audio";
  const [sort, setSort] = useState<Sort>("rec");
  const [sel, setSel] = useState(p.current);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const rows = pickRows(p.models, p.task, sort);
  const max = Math.max(...rows.filter((r) => !r.off).map((r) => r.est ?? 0), 1e-9);
  const fastMax = Math.max(...rows.map((r) => r.m.tps ?? 0), 1);
  const test = async () => {
    setBusy(true);
    setMsg({ text: "Probando con 10 preguntas…" });
    try {
      const r = await send<{ ok: number; total: number; cost: number }>("/api/admin/ai/test", "POST", { model: sel });
      setMsg({ text: `${r.ok} de ${r.total} respuestas sirvieron · costó ${usd(r.cost)}` });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      await p.onPick(sel);
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
      setBusy(false);
    }
  };
  return (
    <Modal
      onClose={p.onClose}
      width={940}
      testId="model-picker"
      title={
        <>
          <span className="faint" style={{ fontSize: 13 }}>
            {audio
              ? `Canción promedio: 3,8 min · precios del plan pagado`
              : `Cada ${t.unit}: ~${t.tin} tokens de entrada y ~${t.tout} de salida · precios del plan pagado`}
          </span>
          <b style={{ fontSize: 18 }}>Modelo para {t.label.charAt(0).toLowerCase() + t.label.slice(1)}</b>
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <div className="tv-preview-tabs" role="group" aria-label="Ordenar" style={{ alignSelf: "flex-start" }}>
          {SORTS.filter((s) => !(audio && s.id === "fast")).map((s) => (
            <button key={s.id} type="button" aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="mp-head" aria-hidden="true">
          <span>Modelo</span>
          <span>{audio ? "Precio" : "Precio por millón"}</span>
          <span>Velocidad</span>
          <span>Calidad</span>
          <span>Costo {t.per}</span>
        </div>
        <div className="col" style={{ gap: 6 }} role="radiogroup" aria-label="Modelo">
          {rows.map(({ m, est, off, tags, note }) => {
            const on = sel === m.id;
            const speed = audio ? (m.id.includes("turbo") ? 1 : 0.45) : (m.tps ?? 0) / fastMax;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={off}
                className={"mp-row" + (on ? " on" : "")}
                onClick={() => setSel(m.id)}
                data-testid={`model-${m.id}`}
              >
                <span className="col" style={{ gap: 4, minWidth: 0, textAlign: "left" }}>
                  <span className="row" style={{ gap: 8, alignItems: "center" }}>
                    <span className="mp-radio" aria-hidden="true" />
                    <b>{m.name}</b>
                  </span>
                  <span className="faint ellipsis" style={{ fontSize: 12 }}>
                    {m.id}
                    {m.owner ? ` · ${m.owner}` : ""}
                  </span>
                  {tags.length > 0 && (
                    <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                      {tags.map((tg) => (
                        <span
                          key={tg.label}
                          className="ai-tag"
                          style={{ color: tg.color, background: `color-mix(in srgb, ${tg.color} 14%, transparent)` }}
                        >
                          {tg.label}
                        </span>
                      ))}
                    </span>
                  )}
                  {note && (
                    <span
                      style={{
                        fontSize: 12,
                        lineHeight: "16px",
                        color: m.status === "gone" ? "var(--coral)" : m.status === "price" ? "var(--gold)" : "var(--ink-muted)",
                      }}
                    >
                      {note}
                    </span>
                  )}
                </span>
                <span className="col" style={{ gap: 2 }}>
                  <b style={{ fontSize: 13 }}>
                    {m.priceIn == null && m.perHour == null
                      ? "Sin precio"
                      : audio
                        ? `${usd(m.perHour)} / hora`
                        : `$${String(m.priceIn).replace(".", ",")} · $${String(m.priceOut).replace(".", ",")}`}
                  </b>
                  <span className="faint" style={{ fontSize: 12 }}>
                    {m.priceIn == null && m.perHour == null ? "consultar con ventas" : audio ? "de audio" : "entrada · salida"}
                  </span>
                </span>
                <span className="col" style={{ gap: 4 }}>
                  <span style={{ fontSize: 12 }}>
                    {audio ? (m.id.includes("turbo") ? "Rápido" : "Normal") : m.tps ? `${m.tps.toLocaleString("es-EC")} tok/s` : "—"}
                  </span>
                  <span className="ai-bar">
                    <span style={{ width: `${Math.round(speed * 100)}%`, background: "var(--brand-2)" }} />
                  </span>
                </span>
                <span className="row" style={{ gap: 4 }} aria-label={`Calidad ${m.quality} de 5`}>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <span
                      key={i}
                      className="mp-pip"
                      style={{ background: i <= m.quality ? "var(--ink)" : "color-mix(in srgb, var(--ink) 12%, transparent)" }}
                    />
                  ))}
                </span>
                <span className="col" style={{ gap: 4 }}>
                  <b style={{ fontSize: 13 }}>{usd(est)}</b>
                  <span className="ai-bar">
                    <span
                      style={{
                        width: est == null ? 0 : `${Math.max(4, Math.round((est / max) * 100))}%`,
                        background: est != null && est / max > 0.6 ? "var(--coral)" : "var(--success)",
                      }}
                    />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <span className="faint" style={{ fontSize: 12, lineHeight: "18px" }}>
          {audio
            ? "En esta compu sale gratis. Groq no dice si un modelo es de texto o de audio: Taki lo sabe por el nombre (whisper = audio)."
            : "«Mejor» es una nota de Taki (por el tamaño del modelo), no de Groq. Se ocultan los de voz y de moderación, que no sirven para la trivia."}
        </span>
        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {msg && (
            <span className={msg.err ? "err-text" : "muted"} style={{ fontSize: 13 }} role="status">
              {msg.text}
            </span>
          )}
          <span className="row" style={{ marginLeft: "auto", gap: 8 }}>
            {!audio && (
              <button type="button" className="btn btn-sm" onClick={test} disabled={busy}>
                Probar con 10 preguntas
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={save}
              disabled={busy || sel === p.current}
              data-testid="model-save"
            >
              Usar este modelo
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}
