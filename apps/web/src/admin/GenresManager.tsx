// Los géneros de la biblioteca: los que trae Taki y los que crea el usuario.
// Cada uno tiene palabras clave (para reconocer las canciones solas) y un tema
// visual (los colores en la TV).
import { useState } from "react";
import { THEMES, themeVars } from "../lib/genre";
import { log } from "../lib/logger";
import type { LibraryGenre } from "./library";
import { ask } from "../ui/Ask";

type Draft = { id: string | null; name: string; theme: string; keywords: string };

const EMPTY: Draft = { id: null, name: "", theme: "pop", keywords: "" };

async function send(url: string, method: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
  return data as { classified?: number };
}

export function GenresManager({ genres, onChange }: { genres: LibraryGenre[]; onChange: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = genres.filter((g) => !q || `${g.name} ${g.keywords.join(" ")}`.toLowerCase().includes(q.toLowerCase()));

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const body = { name: draft.name, theme: draft.theme, keywords: draft.keywords.split(",").map((k) => k.trim()) };
      const r = draft.id ? await send(`/api/admin/genres/${draft.id}`, "PUT", body) : await send("/api/admin/genres", "POST", body);
      const n = r.classified ?? 0;
      setMsg({ text: `Guardado ✓${n ? ` · ${n} ${n === 1 ? "canción tomó" : "canciones tomaron"} este género` : ""}` });
      log("info", "Biblioteca: género guardado", { name: draft.name });
      setDraft(null);
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (g: LibraryGenre) => {
    if (!(await ask(`¿Borrar el género «${g.name}»?`, { detail: "Sus canciones quedan sin género.", ok: "Borrar", danger: true }))) return;
    try {
      await send(`/api/admin/genres/${g.id}`, "DELETE");
      setMsg({ text: `«${g.name}» borrado` });
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };

  const apply = async () => {
    setBusy(true);
    try {
      const r = await send("/api/admin/genres/apply", "POST");
      const n = r.classified ?? 0;
      setMsg({
        text: n ? `${n} ${n === 1 ? "canción clasificada" : "canciones clasificadas"} ✓` : "No había canciones sin género que calcen",
      });
      onChange();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="col genres-admin" style={{ gap: 16 }} data-testid="genres-admin">
      <p className="muted" style={{ margin: 0, maxWidth: 760 }}>
        Las canciones nuevas se clasifican solas: Taki busca las <b>palabras clave</b> de cada género en lo que dicen iTunes, MusicBrainz y
        YouTube (gana la más específica: «pop latino» antes que «pop»). El <b>tema visual</b> son los colores con que se ve en la TV.
      </p>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setDraft(EMPTY)} data-testid="new-genre">
          Nuevo género
        </button>
        <button type="button" className="btn btn-sm" onClick={apply} disabled={busy}>
          Clasificar las canciones sin género
        </button>
        <input
          className="field"
          type="search"
          placeholder="Buscar género"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ width: 240, minHeight: 40 }}
        />
        {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}
      </div>

      {draft && (
        <form
          className="card col genre-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          aria-label={draft.id ? "Editar género" : "Nuevo género"}
        >
          <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
            <label className="grow">
              Nombre
              <input
                className="field"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Ej. Rock andino"
                required
                autoFocus
              />
            </label>
            <label>
              Tema visual
              <select className="field" value={draft.theme} onChange={(e) => setDraft({ ...draft, theme: e.target.value })}>
                {THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="swatch" style={themeVars(draft.theme === "neon" ? null : draft.theme)} aria-hidden="true" />
          </div>
          <label>
            Palabras clave, separadas por coma
            <input
              className="field"
              value={draft.keywords}
              onChange={(e) => setDraft({ ...draft, keywords: e.target.value })}
              placeholder="Ej. rock andino, andean rock"
            />
          </label>
          <div className="row" style={{ gap: 10 }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !draft.name.trim()}>
              {draft.id ? "Guardar género" : "Crear género"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      <div className="genre-list">
        {shown.map((g) => {
          const theme = THEMES.find((t) => t.id === g.theme);
          return (
            <div key={g.id} className="genre-row" style={themeVars(g.theme === "neon" ? null : g.theme)}>
              <span className="swatch" aria-hidden="true" />
              <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                <b>
                  {g.name}
                  {!g.builtin && (
                    <span className="tag" style={{ marginLeft: 8 }}>
                      Tuyo
                    </span>
                  )}
                </b>
                <span className="faint ellipsis" style={{ fontSize: 13 }}>
                  {theme?.name} · {g.keywords.join(", ")}
                </span>
              </div>
              <span className="muted" style={{ fontSize: 14, whiteSpace: "nowrap" }}>
                {g.songs} {g.songs === 1 ? "canción" : "canciones"}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDraft({ id: g.id, name: g.name, theme: g.theme, keywords: g.keywords.join(", ") })}
              >
                Editar
              </button>
              {!g.builtin && (
                <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => remove(g)}>
                  Borrar
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
