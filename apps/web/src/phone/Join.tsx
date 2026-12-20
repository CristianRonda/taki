import { playerColors } from "@taki/design-tokens";
import type { Gender, RoomView } from "@taki/protocol";
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { Logo } from "../ui/common";

type Known = { name: string; color: string; gender: Gender; times: number };

/** Entrar a la sala: nombre (con sugerencias de noches anteriores), color y avatar. */
export function Join({
  room,
  onJoin,
  error,
}: {
  room: RoomView | null;
  onJoin: (name: string, color: string, gender: Gender) => void;
  error: string | null;
}) {
  const taken = new Set(room?.players.filter((p) => p.connected).map((p) => p.color.toUpperCase()));
  const firstFree = playerColors.find((c) => !taken.has(c)) ?? playerColors[0];
  const [name, setName] = useState(localStorage.getItem("taki.lastName") ?? "");
  const [color, setColor] = useState<string>(localStorage.getItem("taki.lastColor") ?? firstFree);
  const [gender, setGender] = useState<Gender>((localStorage.getItem("taki.lastGender") as Gender) ?? "f");
  const [known, setKnown] = useState<Known[]>([]);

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
    localStorage.setItem("taki.lastGender", gender);
    onJoin(name.trim(), color, gender);
  };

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
                setGender(k.gender);
              }}
            >
              <i className="dot" style={{ color: k.color, width: 10, height: 10 }} />
              {k.name}
            </button>
          ))}
        </div>
      )}
      <div className="col" style={{ gap: 8 }}>
        <span className="soft">Tu color (pinta tu letra, tus notas y tu avatar)</span>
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
        <span className="soft">Tu avatar en el escenario</span>
        <div className="seg" role="radiogroup" aria-label="Avatar">
          <button type="button" role="radio" aria-checked={gender === "f"} onClick={() => setGender("f")}>
            Mujer
          </button>
          <button type="button" role="radio" aria-checked={gender === "m"} onClick={() => setGender("m")}>
            Hombre
          </button>
        </div>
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
