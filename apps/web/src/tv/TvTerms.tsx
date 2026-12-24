import { Fragment, useEffect, useState, type ReactNode } from "react";
import { errorText, getJson, postJson } from "../lib/api";
import { log } from "../lib/logger";

export type TermsInfo = {
  version: string;
  accepted: boolean;
  acceptedAt: string | null;
  installId: string;
  terms: string;
  privacy: string;
};

/** Los términos del servidor; `reload` los vuelve a pedir. */
export function useTerms() {
  const [info, setInfo] = useState<TermsInfo | null>(null);
  const reload = () =>
    getJson<TermsInfo>("/api/terms")
      .then(setInfo)
      .catch((e) => log("warn", "no se pudieron leer los términos", { error: errorText(e) }));
  useEffect(() => void reload(), []);
  return { info, setInfo, reload };
}

/**
 * «Términos de Taki» en el Doctor. Sin aceptar: el resumen, los textos y
 * «Acepto» (hasta entonces no se instala nada ni se abre la sala). Aceptados:
 * una línea con la fecha, para volver a leerlos.
 */
export function TvTerms({ info, onAccepted }: { info: TermsInfo; onAccepted: (at: string) => void }) {
  const [open, setOpen] = useState<"terms" | "privacy" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

  const accept = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await postJson<{ acceptedAt: string }>("/api/terms/accept", { version: info.version });
      log("info", "términos aceptados", { version: info.version });
      onAccepted(r.acceptedAt);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const reader = open && (
    <div className="terms-text" data-testid="terms-text">
      <Markdown text={open === "terms" ? info.terms : info.privacy} />
    </div>
  );
  const tabs = (
    <div className="row" style={{ gap: 8 }}>
      <button className={`btn btn-sm ${open === "terms" ? "btn-primary" : ""}`} onClick={() => setOpen(open === "terms" ? null : "terms")}>
        Términos de uso
      </button>
      <button
        className={`btn btn-sm ${open === "privacy" ? "btn-primary" : ""}`}
        onClick={() => setOpen(open === "privacy" ? null : "privacy")}
      >
        Privacidad
      </button>
    </div>
  );

  if (info.accepted) {
    return (
      <section className="tv-panel terms terms-ok" aria-label="Términos de Taki" data-testid="terms-accepted">
        <div className="row">
          <h2 className="grow" style={{ margin: 0, fontSize: 22 }}>
            Términos de Taki
          </h2>
          <span className="chip" style={{ color: "var(--success)" }}>
            ACEPTADOS
          </span>
        </div>
        <span className="soft">
          Los aceptaste el {info.acceptedAt ? new Date(info.acceptedAt).toLocaleDateString("es-EC", { dateStyle: "long" }) : "—"}. Código de
          esta compu: <code>{info.installId.slice(0, 8)}</code>
        </span>
        {tabs}
        {reader}
      </section>
    );
  }

  return (
    <section className="tv-panel terms terms-ask" aria-label="Términos de Taki" data-testid="terms">
      <div className="row">
        <h2 className="grow" style={{ margin: 0, fontSize: 26 }}>
          Antes de empezar: los términos de Taki
        </h2>
        <span className="chip" style={{ color: "var(--gold)" }}>
          VERSIÓN {info.version}
        </span>
      </div>
      <ul className="terms-points">
        <li>
          Taki corre en tu compu: <b>la música, las letras, la voz y los nombres de quienes cantan no salen de tu casa.</b>
        </li>
        <li>
          Al aceptar, Taki registra <b>cómo se usa y qué errores tiene</b> (salas, canciones cantadas, letras transcritas, modos de juego,
          personas conectadas) y lo manda a <b>PostHog</b>. Sin nombres ni títulos. <b>Este registro no se puede apagar.</b>
        </li>
        <li>
          Las canciones que bajas de YouTube son para un karaoke <b>personal y privado</b>. Lo que bajas es tu responsabilidad.
        </li>
        <li>El Doctor instala programas de otros (yt-dlp, ffmpeg, whisper.cpp…), cada uno con su licencia.</li>
      </ul>
      {tabs}
      {reader}
      {err && (
        <span role="alert" style={{ color: "var(--danger)" }}>
          {err}
        </span>
      )}
      <div className="row">
        <span className="muted grow">Hasta que aceptes, el Doctor no instala nada y no se puede abrir la sala.</span>
        {local ? (
          <button className="btn btn-primary" disabled={busy} onClick={accept} data-testid="terms-accept">
            {busy ? "Guardando…" : "Acepto los términos y la privacidad"}
          </button>
        ) : (
          <span className="muted">Para aceptarlos abre esta pantalla en la compu donde corre Taki.</span>
        )}
      </div>
    </section>
  );
}

/** Markdown mínimo de los textos legales: títulos, listas, párrafos, **negrita** y [enlaces](…). */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: { text: string; sub: string[] }[] } | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(" "))}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((it, i) => (
      <li key={i}>
        {inline(it.text)}
        {it.sub.length > 0 && (
          <ul>
            {it.sub.map((x, j) => (
              <li key={j}>{inline(x)}</li>
            ))}
          </ul>
        )}
      </li>
    ));
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const item = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (/^#{1,3} /.test(line)) {
      flushPara();
      flushList();
      const level = line.indexOf(" ");
      blocks.push(
        level === 1 ? <h3 key={blocks.length}>{inline(line.slice(2))}</h3> : <h4 key={blocks.length}>{inline(line.slice(level + 1))}</h4>,
      );
    } else if (item) {
      flushPara();
      const ordered = !!item[2];
      const nested = /^\s/.test(line) && list && list.items.length > 0;
      if (nested) {
        list!.items[list!.items.length - 1].sub.push(item[3]);
        continue;
      }
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push({ text: item[3], sub: [] });
    } else if (!line.trim()) {
      flushPara();
      flushList();
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <>{blocks}</>;
}

function inline(s: string): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((p, i) => {
    if (p.startsWith("**")) return <b key={i}>{p.slice(2, -2)}</b>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    if (link) return <u key={i}>{link[1]}</u>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}
