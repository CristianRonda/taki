// Tablero fijo de 1280×720 (las medidas del canvas) escalado a la TV.
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import "./teams.css";

export const W = 1280;
export const H = 720;

/**
 * Para mostrar un tablero dentro de otra página (la vista previa del admin):
 * con un ancho, el tablero se dibuja a ese tamaño en vez de llenar la pantalla.
 */
export const BoardFrame = createContext<number | null>(null);

export function useScale() {
  const calc = () => Math.min(innerWidth / W, innerHeight / H);
  const [s, setS] = useState(calc);
  useEffect(() => {
    const on = () => setS(calc());
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return s;
}

export function Board({
  stageRef,
  children,
  orbs = true,
  orbLeft,
  dim = false,
  testId,
}: {
  children: ReactNode;
  orbs?: boolean;
  /** Dónde va la luz celeste (cada pantalla del canvas la tiene en otro lado). */
  orbLeft?: number;
  dim?: boolean;
  testId?: string;
  stageRef?: Ref<HTMLDivElement>;
}) {
  const screen = useScale();
  const frame = useContext(BoardFrame);
  const scale = frame != null ? frame / W : screen;
  return (
    <div className={frame != null ? "tm-frame" : "tm-fit"} style={frame != null ? { width: frame, height: H * scale } : undefined}>
      <div className="tm" ref={stageRef} style={{ "--tm-scale": scale } as CSSProperties} data-testid={testId}>
        <div className={`tm-bg ${dim ? "dim" : ""}`} aria-hidden="true" />
        {orbs && (
          <>
            <div className="tm-orb" aria-hidden="true" style={orbLeft != null ? { left: orbLeft } : undefined} />
            <div className="tm-orb2" aria-hidden="true" />
          </>
        )}
        {children}
      </div>
    </div>
  );
}

/** Título de la pantalla: etiqueta dorada arriba y título grande. */
export function Head({ label, title, size = 60, right }: { label: string; title: ReactNode; size?: number; right?: ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        left: 48,
        top: 36,
        right: 48,
        display: "flex",
        justifyContent: "space-between",
        alignItems: right ? "flex-end" : "flex-start",
      }}
    >
      <div>
        <div className="lbl" style={{ color: "var(--spark)" }}>
          {label}
        </div>
        <h1
          className="disp"
          style={{ margin: "6px 0 0", fontSize: size, lineHeight: `${size + 2}px`, fontWeight: 700, letterSpacing: "-.04em" }}
        >
          {title}
        </h1>
      </div>
      {right}
    </div>
  );
}

export function Chip({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <span
      className="gs"
      style={{
        height: 40,
        borderRadius: 999,
        padding: "0 16px",
        display: "flex",
        alignItems: "center",
        fontSize: 14,
        color: "var(--ink-soft)",
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/** Barra de abajo con el texto y el botón del anfitrión. */
export function Bar({
  text,
  go,
  onGo,
  disabled,
  extra,
}: {
  text: ReactNode;
  go?: string;
  onGo?: () => void;
  disabled?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="g tm-bar">
      <span>{text}</span>
      <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
        {extra}
        {go && (
          <button type="button" className="tm-go" onClick={onGo} disabled={disabled} data-testid="teams-go">
            {go}
          </button>
        )}
      </span>
    </div>
  );
}
