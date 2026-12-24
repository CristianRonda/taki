// «Compartir»: exportar canciones a un paquete `.taki` (listas para cantar en
// otra compu con Taki) e importar paquetes sin crear duplicados.
import { useEffect, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { finishesAt, fmtRemaining, remainingMs } from "../lib/eta";
import { log } from "../lib/logger";
import type { Group, LibraryGenre } from "./library";

type Scope = "all" | "genre" | "artist" | "decade";
type Job = {
  state: "working" | "ready" | "failed";
  done: number;
  total: number;
  startedMs: number;
  bytes: number;
  name: string;
  error: string | null;
};

/** «12 de 300 · quedan ≈ 3 min» */
function jobLine(done: number, total: number, startedMs: number, now: number): string {
  const left = remainingMs(done, total, now - startedMs);
  const at = left != null ? finishesAt(left) : null;
  return `${done} de ${total}${left != null && left > 0 ? ` · quedan ${fmtRemaining(left)}${at ? ` (termina ${at})` : ""}` : ""}`;
}

/** Mira el trabajo cada `ms` mientras `on`. */
function usePoll<T>(url: string, on: boolean, ms = 700): [T | null, () => Promise<void>] {
  const [data, setData] = useState<T | null>(null);
  const load = () =>
    getJson<T>(url)
      .then(setData)
      .catch(() => {});
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(load, ms);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  return [data, load];
}
type Result = {
  id: string;
  title: string;
  artist: string;
  state: "added" | "exists" | "lyricsUpdated" | "duplicate" | "failed";
  detail: string | null;
  /** Lo que se sumó de trivia y revisión de letra (sin lo repetido). */
  extras?: { questions: number; facts: number; ai: number; reviews: number };
};

const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "Toda la biblioteca" },
  { id: "genre", label: "Un género" },
  { id: "artist", label: "Un artista" },
  { id: "decade", label: "Una década" },
];

const STATE: Record<Result["state"], string> = {
  added: "Agregada",
  lyricsUpdated: "Letra corregida",
  exists: "Ya estaba",
  duplicate: "Otra versión",
  failed: "No se pudo",
};

export function fmtSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toLocaleString("es", { maximumFractionDigits: 1 })} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** Los filtros de la Biblioteca para lo que se eligió. */
export function exportQuery(scope: Scope, value: string): URLSearchParams {
  const q = new URLSearchParams();
  if (scope !== "all" && value) q.set(scope, value);
  return q;
}

async function allGroups(by: "artist" | "decade"): Promise<Group[]> {
  const out: Group[] = [];
  for (let page = 1; page < 50; page++) {
    const r = await getJson<{ groups: Group[]; page: { page: number; pages: number } }>(`/api/admin/groups?by=${by}&size=100&page=${page}`);
    out.push(...r.groups);
    if (r.page.page >= r.page.pages) break;
  }
  return out;
}

export function SharePanel({ genres, onChange }: { genres: LibraryGenre[]; onChange: () => void }) {
  return (
    <div className="share" data-testid="share-panel">
      <ExportCard genres={genres} />
      <ImportCard onChange={onChange} />
    </div>
  );
}

function ExportCard({ genres }: { genres: LibraryGenre[] }) {
  const [scope, setScope] = useState<Scope>("all");
  const [value, setValue] = useState("");
  const [options, setOptions] = useState<{ key: string; label: string; songs: number }[]>([]);
  const [est, setEst] = useState<{ songs: number; bytes: number } | null>(null);
  const [working, setWorking] = useState(false);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setValue("");
    if (scope === "genre") setOptions(genres.filter((g) => g.songs > 0).map((g) => ({ key: g.id, label: g.name, songs: g.songs })));
    else if (scope === "artist" || scope === "decade")
      allGroups(scope)
        .then((gs) => setOptions(gs.map((g) => ({ key: g.key, label: g.label, songs: g.songs }))))
        .catch(() => setOptions([]));
    else setOptions([]);
  }, [scope, genres]);

  const ready = scope === "all" || !!value;
  const q = exportQuery(scope, value);
  useEffect(() => {
    setEst(null);
    if (!ready) return;
    getJson<{ songs: number; bytes: number }>(`/api/admin/export/estimate?${q}`)
      .then(setEst)
      .catch(() => setEst(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, value]);

  const label = scope === "all" ? "biblioteca" : (options.find((o) => o.key === value)?.label ?? value);
  const [status, reload] = usePoll<{ job: Job | null }>("/api/admin/export/status", working);
  const job = status?.job ?? null;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (job?.state !== "working") return;
    setWorking(true);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [job?.state]);
  // Listo: se baja solo.
  useEffect(() => {
    if (job?.state === "ready") {
      setWorking(false);
      setDownloaded(`${job.total} ${job.total === 1 ? "canción" : "canciones"}, ${fmtSize(job.bytes)}`);
      log("info", "Biblioteca: paquete listo, bajando", { songs: job.total, bytes: job.bytes });
      window.location.href = "/api/admin/export/download";
    } else if (job?.state === "failed") {
      setWorking(false);
      setError(job.error ?? "No se pudo armar el paquete");
    }
  }, [job?.state, job?.total, job?.bytes, job?.error]);
  const start = async () => {
    setError(null);
    setDownloaded(null);
    const r = await fetch(`/api/admin/export?${q}&name=${encodeURIComponent(label)}`, { method: "POST" });
    if (!r.ok) {
      setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "No se pudo armar el paquete");
      return;
    }
    log("info", "Biblioteca: armando paquete", { scope, value, songs: est?.songs });
    setWorking(true);
    void reload();
  };
  const cancel = async () => {
    await fetch("/api/admin/export", { method: "DELETE" }).catch(() => {});
    setWorking(false);
    log("info", "Biblioteca: paquete cancelado");
    void reload();
  };

  return (
    <section className="share-card">
      <span className="eyebrow">Exportar</span>
      <h2>Llévate tus canciones</h2>
      <p className="muted">
        Un archivo <b>.taki</b> con todo lo de cada canción: audio, pista sin voz, voz, letra corregida, voces, portada y su trivia
        (preguntas, datos curiosos y lo que ya hizo la IA). En la otra compu se importa y queda lista para cantar y jugar, sin internet.
      </p>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <label className="col" style={{ gap: 4 }}>
          Qué canciones
          <select className="field" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            {SCOPES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {scope !== "all" && (
          <label className="col grow" style={{ gap: 4 }}>
            {SCOPES.find((s) => s.id === scope)
              ?.label.replace("Un ", "")
              .replace("Una ", "")
              .replace(/^./, (c) => c.toUpperCase())}
            <select className="field" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Cuál">
              <option value="">Elige…</option>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label} ({o.songs})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {job?.state === "working" ? (
        <div className="col" style={{ gap: 8 }} data-testid="export-progress">
          <b>Armando el paquete: {jobLine(job.done, job.total, job.startedMs, now)}</b>
          <div
            className="bar"
            role="progressbar"
            aria-valuenow={job.done}
            aria-valuemin={0}
            aria-valuemax={job.total}
            aria-label="Avance del paquete"
          >
            <span style={{ width: `${job.total ? (job.done / job.total) * 100 : 0}%` }} />
          </div>
          <button type="button" className="btn btn-sm danger" style={{ alignSelf: "start" }} onClick={cancel}>
            Cancelar
          </button>
        </div>
      ) : (
        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={start} disabled={!(ready && est?.songs)} data-testid="export-package">
            Exportar {est ? `${est.songs} ${est.songs === 1 ? "canción" : "canciones"}` : ""}
          </button>
          <span className="muted" style={{ fontSize: 14 }} data-testid="export-estimate">
            {!ready ? "Elige cuál" : est ? (est.songs ? `≈ ${fmtSize(est.bytes)}` : "No hay canciones") : "Calculando…"}
          </span>
        </div>
      )}
      {downloaded && <span className="ok-text">Listo: {downloaded} · el navegador lo está bajando.</span>}
      {error && <span className="err-text">{error}</span>}
    </section>
  );
}

/** « · quedan ≈ 2 min» de una subida, al ritmo que va. */
function uploadLeft(u: { loaded: number; total: number; startedMs: number }, now: number): string {
  const left = remainingMs(u.loaded, u.total, now - u.startedMs);
  return left != null && left > 0 ? ` · quedan ${fmtRemaining(left)}` : "";
}

function ImportCard({ onChange }: { onChange: () => void }) {
  const [pct, setPct] = useState<number | null>(null);
  const [phase, setPhase] = useState<"idle" | "upload" | "import">("idle");
  const [results, setResults] = useState<Result[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ loaded: number; total: number; startedMs: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const input = useRef<HTMLInputElement>(null);
  const xhr = useRef<XMLHttpRequest | null>(null);
  const [status] = usePoll<{ job: Job | null }>("/api/admin/package/status", phase === "import");
  const job = phase === "import" ? (status?.job ?? null) : null;
  useEffect(() => {
    if (phase === "idle") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);
  const cancel = () => {
    if (phase === "upload") {
      xhr.current?.abort();
      setPhase("idle");
      setUpload(null);
      setErr("Subida cancelada");
    } else {
      void fetch("/api/admin/package/status", { method: "DELETE" });
    }
    log("info", "Biblioteca: importación cancelada", { phase });
  };

  const send = (file: File) => {
    setErr(null);
    setResults(null);
    setPhase("upload");
    setPct(0);
    const x = new XMLHttpRequest();
    xhr.current = x;
    const startedMs = Date.now();
    setUpload({ loaded: 0, total: file.size, startedMs });
    x.open("POST", "/api/admin/package");
    x.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      setPct(Math.round((e.loaded / e.total) * 100));
      setUpload({ loaded: e.loaded, total: e.total, startedMs });
    };
    x.upload.onload = () => setPhase("import");
    x.onload = () => {
      setPhase("idle");
      setPct(null);
      let data: { results?: Result[]; error?: string } = {};
      try {
        data = JSON.parse(x.responseText);
      } catch {
        /* sin cuerpo */
      }
      if (x.status >= 400 || !data.results) {
        setErr(data.error ?? "No se pudo importar el paquete");
        return;
      }
      setResults(data.results);
      log("info", "Biblioteca: paquete importado", { file: file.name, songs: data.results.length });
      onChange();
    };
    x.onabort = () => setPhase("idle");
    x.onerror = () => {
      setPhase("idle");
      setErr("Se cortó la subida: ¿Taki sigue abierto?");
    };
    x.send(file);
  };

  const count = (s: Result["state"]) => results?.filter((r) => r.state === s).length ?? 0;
  const sum = (k: "questions" | "facts") => results?.reduce((n, r) => n + (r.extras?.[k] ?? 0), 0) ?? 0;

  return (
    <section className="share-card">
      <span className="eyebrow">Importar</span>
      <h2>Trae canciones de otro Taki</h2>
      <p className="muted">
        Elige un archivo <b>.taki</b>. Las que ya tienes no se repiten; si el paquete trae la letra corregida y la tuya no, se usa la del
        paquete. La trivia se suma sin repetir preguntas ni datos curiosos.
      </p>
      <input
        ref={input}
        type="file"
        accept=".taki"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) send(f);
          e.target.value = "";
        }}
        data-testid="import-file"
      />
      {phase === "idle" ? (
        <div className="row" style={{ gap: 12 }}>
          <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
            Elegir paquete .taki
          </button>
        </div>
      ) : (
        <div className="col" style={{ gap: 8 }} data-testid="import-package-progress">
          <b>
            {phase === "upload" && upload
              ? `Subiendo ${pct ?? 0}% · ${fmtSize(upload.loaded)} de ${fmtSize(upload.total)}${uploadLeft(upload, now)}`
              : job && job.total
                ? `Agregando canciones: ${jobLine(job.done, job.total, job.startedMs, now)}`
                : "Abriendo el paquete…"}
          </b>
          <div className="bar" role="progressbar" aria-label="Avance de la importación">
            <span style={{ width: `${phase === "upload" ? (pct ?? 0) : job?.total ? (job.done / job.total) * 100 : 0}%` }} />
          </div>
          <button type="button" className="btn btn-sm danger" style={{ alignSelf: "start" }} onClick={cancel}>
            Cancelar
          </button>
        </div>
      )}
      {err && <span className="err-text">{err}</span>}
      {results && (
        <div className="col" style={{ gap: 8 }} data-testid="import-results">
          <b>
            {count("added")} agregadas · {count("lyricsUpdated")} con letra corregida · {count("exists")} ya estaban
            {count("duplicate") ? ` · ${count("duplicate")} otra versión` : ""}
            {count("failed") ? ` · ${count("failed")} con problemas` : ""}
          </b>
          {(sum("questions") > 0 || sum("facts") > 0) && (
            <span className="muted" data-testid="import-trivia">
              Trivia: {sum("questions")} {sum("questions") === 1 ? "pregunta nueva" : "preguntas nuevas"} · {sum("facts")}{" "}
              {sum("facts") === 1 ? "dato curioso nuevo" : "datos curiosos nuevos"}
            </span>
          )}
          <ol className="import-list">
            {results.map((r) => (
              <li key={r.id} className={r.state}>
                <span className={`st-badge ${r.state === "added" || r.state === "lyricsUpdated" ? "ready" : r.state}`}>
                  {STATE[r.state]}
                </span>
                <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                  <b className="ellipsis">{r.title}</b>
                  <span className="faint ellipsis" style={{ fontSize: 13 }}>
                    {r.detail ?? r.artist}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
