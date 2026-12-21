// «Compartir»: exportar canciones a un paquete `.taki` (listas para cantar en
// otra compu con Taki) e importar paquetes sin crear duplicados.
import { useEffect, useRef, useState } from "react";
import { getJson } from "../lib/api";
import { log } from "../lib/logger";
import type { Group, LibraryGenre } from "./library";

type Scope = "all" | "genre" | "artist" | "decade";
type Result = {
  id: string;
  title: string;
  artist: string;
  state: "added" | "exists" | "lyricsUpdated" | "duplicate" | "failed";
  detail: string | null;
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
  const [started, setStarted] = useState(false);

  useEffect(() => {
    setValue("");
    setStarted(false);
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
  const href = `/api/admin/export?${q}&name=${encodeURIComponent(label)}`;

  return (
    <section className="share-card">
      <span className="eyebrow">Exportar</span>
      <h2>Llévate tus canciones</h2>
      <p className="muted">
        Un archivo <b>.taki</b> con todo lo de cada canción: audio, pista sin voz, voz, letra corregida, voces y portada. En la otra compu
        se importa y queda lista para cantar, sin internet.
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
      <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
        <a
          className={`btn btn-primary${ready && est?.songs ? "" : " disabled"}`}
          href={ready && est?.songs ? href : undefined}
          aria-disabled={!(ready && est?.songs)}
          onClick={() => {
            setStarted(true);
            log("info", "Biblioteca: exportar paquete", { scope, value, songs: est?.songs });
          }}
          data-testid="export-package"
        >
          Exportar {est ? `${est.songs} ${est.songs === 1 ? "canción" : "canciones"}` : ""}
        </a>
        <span className="muted" style={{ fontSize: 14 }} data-testid="export-estimate">
          {!ready ? "Elige cuál" : est ? (est.songs ? `≈ ${fmtSize(est.bytes)}` : "No hay canciones") : "Calculando…"}
        </span>
      </div>
      {started && (
        <span className="ok-text">Armando el paquete: el navegador lo descarga apenas esté (con muchas canciones tarda un poco).</span>
      )}
    </section>
  );
}

function ImportCard({ onChange }: { onChange: () => void }) {
  const [pct, setPct] = useState<number | null>(null);
  const [phase, setPhase] = useState<"idle" | "upload" | "import">("idle");
  const [results, setResults] = useState<Result[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const send = (file: File) => {
    setErr(null);
    setResults(null);
    setPhase("upload");
    setPct(0);
    const x = new XMLHttpRequest();
    x.open("POST", "/api/admin/package");
    x.upload.onprogress = (e) => e.lengthComputable && setPct(Math.round((e.loaded / e.total) * 100));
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
    x.onerror = () => {
      setPhase("idle");
      setErr("Se cortó la subida: ¿Taki sigue abierto?");
    };
    x.send(file);
  };

  const count = (s: Result["state"]) => results?.filter((r) => r.state === s).length ?? 0;

  return (
    <section className="share-card">
      <span className="eyebrow">Importar</span>
      <h2>Trae canciones de otro Taki</h2>
      <p className="muted">
        Elige un archivo <b>.taki</b>. Las que ya tienes no se repiten; si el paquete trae la letra corregida y la tuya no, se usa la del
        paquete.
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
      <div className="row" style={{ gap: 12 }}>
        <button type="button" className="btn btn-primary" onClick={() => input.current?.click()} disabled={phase !== "idle"}>
          {phase === "upload" ? `Subiendo… ${pct ?? 0}%` : phase === "import" ? "Agregando canciones…" : "Elegir paquete .taki"}
        </button>
      </div>
      {phase === "upload" && pct != null && (
        <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${pct}%` }} />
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
