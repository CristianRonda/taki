// «Opinar o reportar un error»: un botón que abre una hoja corta. Lo que se
// escribe va a la encuesta «Feedback de Taki» de PostHog (ver /api/feedback).
// Está al final de la noche y de los juegos (TV y celular), en el admin y en el Doctor.
import { useState } from "react";
import { createPortal } from "react-dom";
import { errorText, postJson } from "../lib/api";
import { log } from "../lib/logger";
import { Icon } from "./bits";
import { useModalOpen } from "./modalOpen";
import { Segmented } from "./Segmented";
import "./feedback.css";

const CHAT = "M4 5h16v11H9l-5 4z";

type Kind = "idea" | "bug";

export function FeedbackButton({
  where,
  className = "btn btn-sm",
  label = "Opinar o reportar un error",
  testId = "feedback-open",
}: {
  where: string;
  className?: string;
  label?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`${className} fb-btn`}
        onClick={() => setOpen(true)}
        aria-label={label || "Opinar o reportar un error"}
        data-testid={testId}
      >
        <Icon d={CHAT} size={label ? 16 : 20} width={2.2} />
        {label}
      </button>
      {open && <FeedbackSheet where={where} onClose={() => setOpen(false)} />}
    </>
  );
}

function FeedbackSheet({ where, onClose }: { where: string; onClose: () => void }) {
  useModalOpen();
  const [kind, setKind] = useState<Kind>("idea");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      await postJson("/api/feedback", { kind, message, email: email.trim() || undefined, where });
      log("info", "feedback enviado", { kind, where });
      setDone(true);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fb-bg" onClick={onClose}>
      <section
        className="fb-sheet"
        role="dialog"
        aria-label="Opinar o reportar un error"
        onClick={(e) => e.stopPropagation()}
        data-testid="feedback"
      >
        {done ? (
          <>
            <div className="fb-head">
              <b className="fb-title">¡Gracias!</b>
              <span className="soft fb-sub">
                {kind === "bug" ? "Lo vamos a revisar." : "Lo leemos todo y nos ayuda a mejorar Taki."}
                {email.trim() ? " Si hace falta, te escribimos." : ""}
              </span>
            </div>
            <button type="button" className="btn btn-primary fb-done" onClick={onClose} data-testid="feedback-done">
              Listo
            </button>
          </>
        ) : (
          <form
            className="fb-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (message.trim().length >= 3) send();
            }}
          >
            <div className="fb-head">
              <b className="fb-title">Cuéntanos</b>
              <span className="soft fb-sub">Lo lee directamente quien hace Taki.</span>
            </div>
            <Segmented<Kind>
              label="Qué nos quieres contar"
              value={kind}
              onChange={setKind}
              options={[
                { id: "idea", label: "Una opinión o idea" },
                { id: "bug", label: "Algo falló" },
              ]}
            />
            <textarea
              className="field fb-text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={4000}
              rows={5}
              autoFocus
              placeholder={kind === "bug" ? "¿Qué pasó? ¿Qué estabas haciendo?" : "¿Qué te gustó, qué cambiarías?"}
              aria-label="Tu mensaje"
              data-testid="feedback-text"
            />
            <input
              className="field"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Tu correo (opcional, para responderte)"
              aria-label="Tu correo (opcional)"
            />
            {kind === "bug" && (
              <span className="muted fb-note">
                Junto con tu mensaje nos llegan los errores recientes de Taki, sin nombres ni canciones.
              </span>
            )}
            {err && (
              <span role="alert" className="fb-err">
                {err}
              </span>
            )}
            <div className="fb-row">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancelar
              </button>
              <button className="btn btn-primary" disabled={busy || message.trim().length < 3} data-testid="feedback-send">
                {busy ? "Enviando…" : "Enviar"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>,
    document.body,
  );
}
