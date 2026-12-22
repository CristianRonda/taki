import { playerColors } from "@taki/design-tokens";
import type { Character, RoomView } from "@taki/protocol";
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { fmtPoints } from "../lib/night";
import { Avatar } from "../ui/bits";
import { CHARACTERS, CharacterArt } from "../ui/characters";
import { Logo } from "../ui/common";

type Known = { name: string; color: string; character: Character; times: number; songs: number; bestVoice: number | null };

/** Entrar a la sala: nombre (con sugerencias de noches anteriores), color y personaje. */
export function Join({
  room,
  onJoin,
  error,
}: {
  room: RoomView | null;
  onJoin: (name: string, color: string, character: Character) => void;
  error: string | null;
}) {
  const taken = new Set(room?.players.filter((p) => p.connected).map((p) => p.color.toUpperCase()));
  const firstFree = playerColors.find((c) => !taken.has(c)) ?? playerColors[0];
  const [name, setName] = useState(localStorage.getItem("taki.lastName") ?? "");
  const [color, setColor] = useState<string>(localStorage.getItem("taki.lastColor") ?? firstFree);
  const saved = localStorage.getItem("taki.lastCharacter") as Character | null;
  const [character, setCharacter] = useState<Character>(saved && CHARACTERS.some((c) => c.id === saved) ? saved : "oso");
  const [known, setKnown] = useState<Known[]>([]);
  // «¡Hola de nuevo!»: este celular ya entró antes con un nombre.
  const [back, setBack] = useState<Known | null>(null);
  const [form, setForm] = useState(false);
  useEffect(() => {
    const last = localStorage.getItem("taki.lastName");
    if (!last) return;
    getJson<{ players: Known[] }>(`/api/players?q=${encodeURIComponent(last)}`)
      .then((r) => setBack(r.players.find((k) => k.name.toLowerCase() === last.toLowerCase()) ?? null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      getJson<{ players: Known[] }>(`/api/players?q=${encodeURIComponent(name.trim())}`)
        .then((r) => setKnown(r.players.filter((k) => k.name.toLowerCase() !== name.trim().toLowerCase() || name.length < 2)))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [name]);

  // Si alguien toma mi color mientras elijo, paso al siguiente libre.
  useEffect(() => {
    if (taken.has(color.toUpperCase())) setColor(firstFree);
  }, [room?.players]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    localStorage.setItem("taki.lastName", name.trim());
    localStorage.setItem("taki.lastColor", color);
    localStorage.setItem("taki.lastCharacter", character);
    onJoin(name.trim(), color, character);
  };

  const enterAs = (k: Known) => {
    const c = taken.has(k.color.toUpperCase()) ? firstFree : k.color;
    localStorage.setItem("taki.lastName", k.name);
    localStorage.setItem("taki.lastColor", c);
    localStorage.setItem("taki.lastCharacter", k.character);
    onJoin(k.name, c, k.character);
  };

  if (back && !form) return <Returning room={room} me={back} error={error} onEnter={enterAs} onNew={() => setForm(true)} />;

  return (
    <form className="ph" onSubmit={submit}>
      <div className="ph-head">
        <Logo size={30} />
        {room && (
          <span className="chip" style={{ marginLeft: "auto" }}>
            Sala <b>{room.code}</b>
          </span>
        )}
      </div>
      <h1>¿Quién canta?</h1>
      <label className="col" style={{ gap: 8 }}>
        <span className="soft">Tu nombre</span>
        <input
          className="field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          autoComplete="off"
          placeholder="Ej. Ana"
          name="name"
          autoFocus
        />
      </label>
      {known.length > 0 && (
        <div className="sugg" aria-label="Ya cantaron antes">
          {known.slice(0, 6).map((k) => (
            <button
              type="button"
              key={k.name}
              className="chip"
              onClick={() => {
                setName(k.name);
                if (!taken.has(k.color.toUpperCase())) setColor(k.color);
                setCharacter(k.character);
              }}
            >
              <i className="dot" style={{ color: k.color, width: 10, height: 10 }} />
              {k.name}
            </button>
          ))}
        </div>
      )}
      <div className="col" style={{ gap: 8 }}>
        <span className="soft">Tu color (pinta tu letra, tus notas y tu personaje)</span>
        <div className="colors" role="radiogroup" aria-label="Color">
          {playerColors.map((c) => (
            <button
              type="button"
              key={c}
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              className="color"
              disabled={taken.has(c)}
              style={{ background: c, color: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </div>
      <div className="col" style={{ gap: 8 }}>
        <span className="soft">Tu personaje en el escenario</span>
        <div className="chars" role="radiogroup" aria-label="Personaje">
          {CHARACTERS.map((c) => (
            <button
              type="button"
              key={c.id}
              role="radio"
              aria-checked={character === c.id}
              className="char"
              style={{ "--c": color } as React.CSSProperties}
              onClick={() => setCharacter(c.id)}
              data-testid={`char-${c.id}`}
            >
              <CharacterArt kind={c.id} color={color} size={120} bust />
              <b>{c.name}</b>
            </button>
          ))}
        </div>
        <span className="muted" style={{ fontSize: 13 }}>
          {CHARACTERS.find((c) => c.id === character)?.trait}
        </span>
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>
          {error}
        </p>
      )}
      <button className="btn btn-primary" style={{ minHeight: 56, fontSize: 18 }} disabled={!name.trim() || !room}>
        {room ? "Entrar" : "Conectando…"}
      </button>
    </form>
  );
}

/** «¡Hola de nuevo! ¿Eres Vale?»: entrar con un toque o buscar otro nombre. */
function Returning({
  room,
  me,
  error,
  onEnter,
  onNew,
}: {
  room: RoomView | null;
  me: Known;
  error: string | null;
  onEnter: (k: Known) => void;
  onNew: () => void;
}) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Known[]>([]);
  useEffect(() => {
    if (!q.trim()) return setList([]);
    const t = setTimeout(() => {
      getJson<{ players: Known[] }>(`/api/players?q=${encodeURIComponent(q.trim())}`)
        .then((r) => setList(r.players))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  const inRoom = (n: string) => room?.players.some((p) => p.connected && p.name.toLowerCase() === n.toLowerCase());
  const stats = [
    me.songs ? `${me.songs} ${me.songs === 1 ? "canción" : "canciones"}` : null,
    me.bestVoice ? `mejor voz ${fmtPoints(me.bestVoice)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="ph">
      <div className="ph-head">
        <Logo size={30} />
        {room && (
          <span className="chip" style={{ marginLeft: "auto" }}>
            Sala <b>{room.code}</b>
          </span>
        )}
      </div>
      <h1>¡Hola de nuevo!</h1>
      <section className="card col back-card" style={{ alignItems: "center", textAlign: "center" }}>
        <Avatar name={me.name} color={me.color} character={me.character} size={84} glow />
        <span className="muted">Este celular te recuerda</span>
        <b style={{ fontSize: 26 }}>¿Eres {me.name}?</b>
        {stats && <span className="soft">{stats}</span>}
        <button className="btn btn-primary big" disabled={!room} onClick={() => onEnter(me)} data-testid="enter-as">
          Sí, entrar como {me.name}
        </button>
      </section>
      {error && (
        <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>
          {error}
        </p>
      )}
      <div className="col" style={{ gap: 8 }}>
        <b>¿No eres {me.name}?</b>
        <label className="soft" htmlFor="who">
          Busca tu nombre
        </label>
        <input id="who" className="field" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder="Tu nombre" />
        {list.length > 0 && (
          <ul className="who-list" role="listbox" aria-label="Personas que ya han venido">
            {list.map((k) => {
              const here = inRoom(k.name);
              return (
                <li key={k.name} role="option" aria-selected={false}>
                  <button type="button" disabled={here || !room} onClick={() => onEnter(k)}>
                    <Avatar name={k.name} color={k.color} character={k.character} size={36} />
                    <span className="col grow" style={{ gap: 0, textAlign: "left" }}>
                      <b>{k.name}</b>
                      <span className="muted" style={{ fontSize: 13 }}>
                        {k.songs ? `${k.songs} canciones` : `Vino ${k.times} ${k.times === 1 ? "vez" : "veces"}`}
                      </span>
                    </span>
                    {here && <span style={{ color: "var(--gold)", fontSize: 13 }}>En la sala</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <button className="btn btn-ghost" onClick={onNew}>
        Soy nuevo, crear mi perfil
      </button>
      <span className="muted" style={{ textAlign: "center", fontSize: 13 }}>
        Tu color y tu historial se guardan para la próxima
      </span>
    </div>
  );
}
