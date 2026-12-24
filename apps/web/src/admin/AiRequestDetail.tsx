// El detalle de una consulta a la IA (canvas «Admin-IA»): por qué falló, tokens,
// duración, costo con la cuenta a la vista, lo que se le pidió y lo que respondió.
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { TASK_COLOR, TASK_NAME, thousandsEs, usd, when, type Task } from "../lib/ai";
import { log } from "../lib/logger";
import { Modal, send } from "./ui";

export type AiRequest = {
  id: number;
  at: string;
  task: Task;
  songId: string | null;
  song: string | null;
  model: string;
  tokensIn: number;
  tokensOut: number;
  audioS: number;
  cost: number;
  ms: number;
  ok: boolean;
  errTitle: string | null;
  errText: string | null;
  errRaw: string | null;
  priceIn: number | null;
  priceOut: number | null;
  prompt?: string;
  answer?: string | null;
  factId?: number | null;
};

const price = (v: number | null) => (v == null ? "?" : String(v).replace(".", ","));

/** La cuenta del costo, para que se vea de dónde sale. */
export function costMath(r: AiRequest): string {
  if (r.task === "lyrics")
    return `${Math.max(10, Math.round(r.audioS))} s de audio × US$ ${price(r.priceIn)} por hora · ${r.model}${r.audioS < 10 ? " (Groq cobra mínimo 10 s)" : ""}`;
  return `${thousandsEs(r.tokensIn)} × US$ ${price(r.priceIn)}/M (entrada) + ${thousandsEs(r.tokensOut)} × US$ ${price(r.priceOut)}/M (salida) · ${r.model}`;
}

export function AiRequestDetail({
  id,
  onClose,
  onFact,
  onChanged,
}: {
  id: number;
  onClose: () => void;
  onFact?: (id: number) => void;
  onChanged?: () => void;
}) {
  const [r, setR] = useState<AiRequest | null>(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getJson<AiRequest>(`/api/admin/ai/requests/${id}`)
      .then(setR)
      .catch((e) => {
        setFailed(true);
        log("error", "ia: no se pudo leer la consulta", { error: String(e), id });
      });
  }, [id]);
  const retry = async () => {
    setBusy(true);
    try {
      const out = await send<{ ok: boolean }>(`/api/admin/ai/requests/${id}/retry`, "POST");
      setMsg({
        text: out.ok ? "Listo ✓ · quedó como una consulta nueva en la tabla" : "Se volvió a pedir, pero la respuesta tampoco sirvió",
      });
      onChanged?.();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };
  const tile = (label: string, value: string) => (
    <div className="ai-stat">
      <span className="faint">{label}</span>
      <b>{value}</b>
    </div>
  );
  return (
    <Modal
      onClose={onClose}
      testId="ai-request-detail"
      title={
        r ? (
          <>
            <span className="faint" style={{ fontSize: 13 }}>
              {when(r.at)} · consulta {r.id}
            </span>
            <b style={{ fontSize: 18 }}>
              <span style={{ color: TASK_COLOR[r.task] }}>{TASK_NAME[r.task]}</span>
              {r.song ? ` · ${r.song}` : ""}
            </b>
          </>
        ) : (
          <b>Consulta a la IA</b>
        )
      }
    >
      {failed && <div className="card err-card">No pudimos leer esa consulta. Mira el log para el detalle.</div>}
      {r && (
        <div className="col" style={{ gap: 14 }}>
          {!r.ok && (
            <div className="ai-error">
              <b>Por qué falló: {r.errTitle ?? "error"}</b>
              {r.errText && <span>{r.errText}</span>}
              {r.errRaw && <code>{r.errRaw}</code>}
            </div>
          )}
          <div className="ai-stats">
            {r.task === "lyrics" ? tile("Audio", `${Math.round(r.audioS)} s`) : tile("Tokens de entrada", thousandsEs(r.tokensIn))}
            {r.task !== "lyrics" && tile("Tokens de salida", thousandsEs(r.tokensOut))}
            {tile("Duración", `${(r.ms / 1000).toLocaleString("es-EC", { maximumFractionDigits: 1 })} s`)}
            {tile("Costo", usd(r.cost))}
          </div>
          <span className="faint" style={{ fontSize: 13 }}>
            {costMath(r)}
          </span>
          <div className="col" style={{ gap: 6 }}>
            <span className="qb-eyebrow" style={{ color: "var(--brand-3)" }}>
              Lo que se le pidió
            </span>
            <pre className="ai-pre">{r.prompt}</pre>
          </div>
          <div className="col" style={{ gap: 6 }}>
            <span className="qb-eyebrow" style={{ color: "var(--gold)" }}>
              Lo que respondió
            </span>
            <pre className="ai-pre">{r.answer ?? "(sin respuesta)"}</pre>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {msg && (
              <span className={msg.err ? "err-text" : "ok-text"} style={{ fontSize: 13 }} role="status">
                {msg.text}
              </span>
            )}
            <span className="row" style={{ marginLeft: "auto", gap: 8 }}>
              {r.factId != null && onFact && (
                <button type="button" className="btn btn-sm" onClick={() => onFact(r.factId!)}>
                  Ver el dato curioso
                </button>
              )}
              {r.task !== "lyrics" && r.songId && (
                <button type="button" className="btn btn-sm" onClick={retry} disabled={busy} data-testid="ai-retry">
                  {busy ? "Pidiendo…" : "Reintentar"}
                </button>
              )}
            </span>
          </div>
        </div>
      )}
    </Modal>
  );
}
