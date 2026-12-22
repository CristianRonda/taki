// «Agregar canciones»: se pegan muchos links de YouTube y Taki los baja y
// prepara solo, de uno en uno (audio, letra, voz separada con IA y la letra
// revisada con la voz). Se puede cerrar la pantalla: sigue en el servidor.
import type { PrepStage } from "@taki/protocol";
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { batchRemaining, finishesAt, fmtRemaining } from "../lib/eta";
import { log } from "../lib/logger";
import { Segmented } from "../ui/Segmented";
import { useYoutubeSearch, YoutubeResults, type YtResult } from "../ui/YoutubeResults";

type Item = {
  url: string;
  id: string | null;
  title: string | null;
  artist: string | null;
  state: "waiting" | "working" | "ready" | "exists" | "failed" | "stopped";
  stage: PrepStage | null;
  pct: number;
  error: string | null;
  startedMs: number | null;
  finishedMs: number | null;
};

const STAGE: Record<PrepStage, string> = {
  metadata: "Leyendo el video",
  download: "Bajando el audio",
  lyrics: "Buscando y revisando la letra",
  instrumental: "Quitando la voz con IA",
  melody: "Sacando la melodía",
};

const STATE: Record<Item["state"], string> = {
  waiting: "En espera",
  working: "Preparando",
  ready: "Lista",
  exists: "Ya estaba",
  failed: "No se pudo",
  stopped: "Detenida",
};

export function ImportPanel({ onChange }: { onChange: () => void }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [waitingFor, setWaitingFor] = useState<WaitingFor>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [sending, setSending] = useState(false);

  const load = () =>
    getJson<{ items: Item[]; running: boolean; waitingFor?: WaitingFor }>("/api/admin/import")
      .then((r) => {
        setItems(r.items);
        setRunning(r.running);
        setWaitingFor(r.waitingFor ?? null);
      })
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  // Mientras trabaja, se mira seguido; las que van quedando listas aparecen en la biblioteca.
  const readyCount = items.filter((i) => i.state === "ready").length;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(load, 1500);
    return () => clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (readyCount) onChange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyCount]);

  const add = async () => {
    setSending(true);
    try {
      const r = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as { added: number; bad: number };
      log("info", "Biblioteca: carga de canciones", d);
      setMsg({
        text:
          (d.added ? `${d.added} ${d.added === 1 ? "canción entró" : "canciones entraron"} a la lista` : "No entró ninguna canción nueva") +
          (d.bad ? ` · ${d.bad} no ${d.bad === 1 ? "parece" : "parecen"} de YouTube` : ""),
        err: !d.added,
      });
      if (d.added) setText("");
      await load();
    } catch {
      setMsg({ text: "No se pudo agregar: ¿Taki sigue abierto?", err: true });
    } finally {
      setSending(false);
    }
  };
  const stop = async () => {
    await fetch("/api/admin/import/stop", { method: "POST" }).catch(() => {});
    log("info", "Biblioteca: carga de canciones detenida");
    await load();
  };
  const resume = async () => {
    await fetch("/api/admin/import/resume", { method: "POST" }).catch(() => {});
    log("info", "Biblioteca: carga de canciones reanudada");
    await load();
  };
  const clear = async () => {
    await fetch("/api/admin/import", { method: "DELETE" }).catch(() => {});
    await load();
  };

  // Buscar por nombre en YouTube (o pegar links, como antes).
  const [mode, setMode] = useState<"search" | "paste">("search");
  const [q, setQ] = useState("");
  const yt = useYoutubeSearch(mode === "search" ? q : "");
  const [queued, setQueued] = useState<Set<string>>(new Set());
  const addOne = async (r: YtResult) => {
    setQueued((s) => new Set(s).add(r.id));
    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: `https://www.youtube.com/watch?v=${r.id}` }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      log("info", "Biblioteca: canción agregada desde la búsqueda", { id: r.id, title: r.title });
      await load();
    } catch {
      setQueued((s) => {
        const n = new Set(s);
        n.delete(r.id);
        return n;
      });
      setMsg({ text: "No se pudo agregar: ¿Taki sigue abierto?", err: true });
    }
  };
  const inList = new Set(items.map((i) => i.id).filter(Boolean));

  const count = (s: Item["state"]) => items.filter((i) => i.state === s).length;
  const pending = count("waiting") + count("working");
  const links = text.split(/[\s,]+/).filter(Boolean).length;

  return (
    <div className="col import" style={{ gap: 16 }} data-testid="import-panel">
      <Segmented
        label="Cómo agregar"
        value={mode}
        onChange={setMode}
        options={[
          { id: "search", label: "Buscar por nombre" },
          { id: "paste", label: "Pegar links" },
        ]}
      />
      {mode === "search" ? (
        <section className="col view-in" style={{ gap: 10 }} key="search">
          <input
            className="field"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Canción y artista, por ejemplo «Bolero Falaz Aterciopelados»"
            aria-label="Buscar en YouTube"
            autoFocus
          />
          <span className="muted" style={{ fontSize: 14 }}>
            Solo salen canciones (sin karaokes, tutoriales ni videos largos). Toca la miniatura para escuchar un pedazo. Las que ya tienes
            no se vuelven a bajar.
          </span>
          <YoutubeResults
            search={yt}
            action={(r) =>
              r.inLibrary ? (
                <span className="tag ok-tag">Ya la tienes</span>
              ) : queued.has(r.id) || inList.has(r.id) ? (
                <span className="tag">En la lista</span>
              ) : (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void addOne(r)}>
                  Agregar
                </button>
              )
            }
          />
        </section>
      ) : (
        <section className="col view-in" style={{ gap: 8 }} key="paste">
          <label className="col" style={{ gap: 6 }}>
            <b>Pega los links de YouTube, uno por línea</b>
            <textarea
              className="field"
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"https://www.youtube.com/watch?v=…\nhttps://youtu.be/…"}
              aria-label="Links de YouTube"
            />
          </label>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary" onClick={add} disabled={!links || sending}>
              {sending ? "Agregando…" : links ? `Agregar ${links} ${links === 1 ? "canción" : "canciones"}` : "Agregar canciones"}
            </button>
            <span className="muted" style={{ fontSize: 14 }}>
              La voz se separa de una en una (~1 min cada una) mientras se bajan las siguientes. Si alguien canta, espera. Puedes cerrar
              esta pantalla: sigue en la compu.
            </span>
          </div>
        </section>
      )}
      {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}

      {items.length > 0 && (
        <section className="col" style={{ gap: 8 }}>
          <Progress items={items} running={running} waitingFor={waitingFor} onStop={stop} onResume={resume} />
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <span className="muted grow" style={{ fontSize: 14 }}>
              {count("ready")} listas · {count("exists")} ya estaban · {count("failed")} con problemas
              {count("stopped") ? ` · ${count("stopped")} detenidas` : ""}
            </span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={clear} disabled={items.length === pending}>
              Quitar las terminadas
            </button>
          </div>
          <ol className="import-list" aria-label="Canciones que se están cargando">
            {items.map((it, i) => (
              <li key={(it.id ?? it.url) + i} className={it.state}>
                <span className={`st-badge ${it.state}`}>{STATE[it.state]}</span>
                <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                  <b className="ellipsis">{it.title ?? it.url}</b>
                  <span className="faint ellipsis" style={{ fontSize: 13 }}>
                    {it.state === "working" && it.stage
                      ? `${STAGE[it.stage]}${it.stage === "download" && it.pct ? ` ${it.pct}%` : "…"}`
                      : (it.error ?? it.artist ?? "")}
                  </span>
                </div>
                {it.state === "working" && <span className="spinner" aria-hidden />}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/** Por qué la carga está en pausa (el servidor mira la compu antes de cada canción). */
type WaitingFor = "singing" | "busy" | null;
const WAITING: Record<"singing" | "busy", string> = {
  singing: "En pausa mientras alguien canta, para que no se trabe. Las siguientes ya se van bajando.",
  busy: "Esperando que la compu se desocupe un poco (le falta memoria). Sigue sola en unos minutos.",
};

/** Cuántas van, cuánto falta y los botones para detener o seguir. */
function Progress({
  items,
  running,
  waitingFor,
  onStop,
  onResume,
}: {
  items: Item[];
  running: boolean;
  waitingFor: WaitingFor;
  onStop: () => void;
  onResume: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  const real = items.filter((i) => i.id);
  const finished = real.filter((i) => ["ready", "exists", "failed"].includes(i.state)).length;
  const stopped = real.filter((i) => i.state === "stopped").length;
  const pending = real.filter((i) => i.state === "waiting" || i.state === "working").length;
  const left = batchRemaining(real, now);
  const pct = real.length ? Math.round((finished / real.length) * 100) : 0;
  const working = real.find((i) => i.state === "working");
  return (
    <div className="batch-progress" data-testid="import-progress">
      <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
        <b style={{ fontSize: 20 }} data-testid="import-counter">
          {finished} de {real.length}
        </b>
        <span className="muted grow">
          {pending && left
            ? `quedan ${fmtRemaining(left.ms)}${left.guess ? " (a ojo, hasta que termine la primera)" : ""}${
                finishesAt(left.ms) ? ` · termina ${finishesAt(left.ms)}` : ""
              }`
            : stopped
              ? "Detenida"
              : "Terminó"}
        </span>
        {pending > 0 && (
          <button type="button" className="btn btn-sm danger" onClick={onStop} data-testid="import-stop">
            Detener
          </button>
        )}
        {!pending && stopped > 0 && (
          <button type="button" className="btn btn-sm btn-primary" onClick={onResume} data-testid="import-resume">
            Seguir con {stopped}
          </button>
        )}
      </div>
      <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avance de la carga">
        <span style={{ width: `${pct}%` }} />
      </div>
      {working && waitingFor && (
        <span className="muted" style={{ fontSize: 13 }} data-testid="import-waiting">
          {WAITING[waitingFor]}
        </span>
      )}
      {working && !waitingFor && (
        <span className="faint ellipsis" style={{ fontSize: 13 }}>
          Ahora: {working.title ?? working.url}
        </span>
      )}
    </div>
  );
}
