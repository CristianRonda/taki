// Las preguntas de «¿Seguro?» con el estilo de Taki. No se usa `confirm()` del
// navegador: en la app de escritorio (WKWebView de Tauri) no aparece nada y la
// acción nunca se hacía; además corta la página (la TV deja de moverse).
import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useModalOpen } from "./modalOpen";
import "./ask.css";

export type AskOptions = {
  /** Texto del botón que confirma («Saltar», «Borrar»…). */
  ok?: string;
  cancel?: string;
  /** Para lo que no se puede deshacer: el botón sale en rojo. */
  danger?: boolean;
  /** Una línea más chica debajo de la pregunta. */
  detail?: string;
};

/** Pregunta y espera: `true` si toca el botón de confirmar. */
export function ask(question: string, opts: AskOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (yes: boolean) => {
      root.unmount();
      host.remove();
      resolve(yes);
    };
    root.render(<AskDialog question={question} opts={opts} onDone={done} />);
  });
}

function AskDialog({ question, opts, onDone }: { question: string; opts: AskOptions; onDone: (yes: boolean) => void }) {
  useModalOpen();
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Lo que no se deshace no queda listo para un Enter sin querer.
    if (opts.danger) document.querySelector<HTMLButtonElement>("[data-testid=confirm-cancel]")?.focus();
    else okRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onDone(false);
      }
    };
    // En captura: que el Escape no llegue también a la pantalla de atrás (cerraría otro panel).
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, []);
  return (
    <div className="ask-bg" onClick={(e) => e.target === e.currentTarget && onDone(false)}>
      <div className="ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-q" data-testid="confirm">
        <p id="ask-q" className="ask-q">
          {question}
        </p>
        {opts.detail && <p className="ask-detail">{opts.detail}</p>}
        <div className="ask-btns">
          <button type="button" className="btn" onClick={() => onDone(false)} data-testid="confirm-cancel">
            {opts.cancel ?? "Cancelar"}
          </button>
          <button
            ref={okRef}
            type="button"
            className={`btn ${opts.danger ? "btn-danger" : "btn-primary"}`}
            onClick={() => onDone(true)}
            data-testid="confirm-ok"
          >
            {opts.ok ?? "Sí"}
          </button>
        </div>
      </div>
    </div>
  );
}
