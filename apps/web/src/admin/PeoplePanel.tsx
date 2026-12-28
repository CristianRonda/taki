// Las personas: quién está ahora en la sala (para sacar a alguien) y a quiénes
// recuerda Taki de noches anteriores (para olvidarlos).
import type { Character } from "@taki/protocol";
import { useEffect, useState } from "react";
import { fmtPoints } from "../lib/night";
import { log } from "../lib/logger";
import { Avatar } from "../ui/bits";
import { ask } from "../ui/Ask";

type Here = { id: string; name: string; color: string; character: Character; connected: boolean; host: boolean };
type Known = {
  key: string;
  name: string;
  color: string;
  character: Character;
  times: number;
  songs: number;
  bestVoice: number | null;
  lastSeen: string;
};

async function call(url: string, method: string) {
  const r = await fetch(url, { method });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
  return data;
}

const ago = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`;
};

export function PeoplePanel() {
  const [here, setHere] = useState<Here[]>([]);
  const [known, setKnown] = useState<Known[]>([]);
  const [code, setCode] = useState("");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  const load = () =>
    fetch("/api/admin/people")
      .then((r) => r.json())
      .then((d: { known: Known[]; room: Here[]; code: string }) => {
        setKnown(d.known);
        setHere(d.room);
        setCode(d.code);
      })
      .catch((e) => {
        log("error", "Personas: no se pudo cargar la lista", { error: String(e) });
        setMsg({ text: "No se pudo cargar la lista de personas", err: true });
      });

  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const kick = async (p: Here) => {
    if (!(await ask(`¿Sacar a ${p.name} de la sala?`, { detail: "Su celular vuelve a la pantalla de entrar.", ok: "Sacar", danger: true })))
      return;
    try {
      await call(`/api/admin/room/players/${encodeURIComponent(p.id)}/kick`, "POST");
      setMsg({ text: `${p.name} salió de la sala` });
      log("info", "Personas: sacada de la sala", { name: p.name });
      void load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };

  const forget = async (k: Known) => {
    if (
      !(await ask(`¿Borrar a ${k.name}?`, {
        detail: `Taki deja de sugerir su nombre y se borra su historial (${k.songs} canciones).`,
        ok: "Borrar",
        danger: true,
      }))
    )
      return;
    try {
      await call(`/api/admin/people/${encodeURIComponent(k.key)}`, "DELETE");
      setMsg({ text: `${k.name} borrado` });
      log("info", "Personas: borrada", { name: k.name });
      void load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };

  const shown = known.filter((k) => !q || k.name.toLowerCase().includes(q.toLowerCase()));
  const inRoom = new Set(here.map((h) => h.name.toLowerCase()));

  return (
    <section className="col people-admin" style={{ gap: 16 }} data-testid="people-admin">
      <p className="muted" style={{ margin: 0, maxWidth: 760 }}>
        Arriba, quién está en la sala ahora: si alguien quedó colgado o no debía entrar, sácalo y su lugar queda libre. Abajo, todas las
        personas que Taki recuerda para sugerir su nombre, color y personaje la próxima vez.
      </p>

      <div className="col" style={{ gap: 8 }}>
        <h3 className="people-h">
          En la sala {code} <span className="count soft">{here.length}</span>
        </h3>
        {here.length === 0 ? (
          <span className="faint">Todavía no entra nadie.</span>
        ) : (
          <div className="genre-list" data-testid="people-room">
            {here.map((p) => (
              <div key={p.id} className="genre-row">
                <Avatar name={p.name} color={p.color} character={p.character} size={36} />
                <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                  <b>
                    {p.name}
                    {p.host && (
                      <span className="tag" style={{ marginLeft: 8 }}>
                        Anfitrión
                      </span>
                    )}
                  </b>
                  <span className="faint" style={{ fontSize: 13 }}>
                    {p.connected ? "Conectado" : "Desconectado"}
                  </span>
                </div>
                <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => kick(p)} data-testid={`kick-${p.name}`}>
                  Sacar de la sala
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="col" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <h3 className="people-h grow">
            Recordados <span className="count soft">{known.length}</span>
          </h3>
          <input
            className="field"
            type="search"
            placeholder="Buscar persona"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ width: 240, minHeight: 40 }}
          />
        </div>
        {msg && <span className={msg.err ? "err-text" : "ok-text"}>{msg.text}</span>}
        <div className="genre-list" data-testid="people-known">
          {shown.map((k) => (
            <div key={k.key} className="genre-row">
              <Avatar name={k.name} color={k.color} character={k.character} size={36} />
              <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                <b>
                  {k.name}
                  {inRoom.has(k.name.toLowerCase()) && (
                    <span className="tag" style={{ marginLeft: 8 }}>
                      En la sala
                    </span>
                  )}
                </b>
                <span className="faint ellipsis" style={{ fontSize: 13 }}>
                  {k.times} {k.times === 1 ? "noche" : "noches"} · {k.songs} {k.songs === 1 ? "canción" : "canciones"}
                  {k.bestVoice != null && ` · mejor voz ${fmtPoints(k.bestVoice)}`} · vino {ago(k.lastSeen)}
                </span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => forget(k)} data-testid={`forget-${k.name}`}>
                Borrar
              </button>
            </div>
          ))}
          {shown.length === 0 && <span className="faint">{q ? "Nadie con ese nombre." : "Taki todavía no recuerda a nadie."}</span>}
        </div>
      </div>
    </section>
  );
}
