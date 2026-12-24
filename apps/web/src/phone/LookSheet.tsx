// «Cambiar mi avatar»: color y personaje sin salir de la sala. Se guarda
// también para la próxima noche.
import type { Character, ClientMsg, Player, RoomView } from "@taki/protocol";
import { useState } from "react";
import { Avatar } from "../ui/bits";
import { CharacterPicker, ColorPicker } from "../ui/LookPicker";

export function LookSheet({ room, me, send, onClose }: { room: RoomView; me: Player; send: (m: ClientMsg) => void; onClose: () => void }) {
  const [color, setColor] = useState(me.color);
  const [character, setCharacter] = useState<Character>(me.character);
  const taken = new Set(room.players.filter((p) => p.connected && p.id !== me.id).map((p) => p.color.toUpperCase()));
  const changed = color.toUpperCase() !== me.color.toUpperCase() || character !== me.character;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <section
        className="sheet look-sheet"
        role="dialog"
        aria-label="Cambiar mi avatar"
        onClick={(e) => e.stopPropagation()}
        data-testid="look-sheet"
      >
        <div className="row" style={{ gap: 12, alignItems: "center" }}>
          <Avatar name={me.name} color={color} character={character} size={56} glow />
          <div className="col" style={{ gap: 2 }}>
            <b style={{ fontSize: 20 }}>Cambia tu avatar</b>
            <span className="soft">Tu color pinta tu letra, tus notas y tu personaje.</span>
          </div>
        </div>
        <ColorPicker value={color} onChange={setColor} taken={taken} />
        <CharacterPicker value={character} onChange={setCharacter} color={color} />
        <button
          className="btn btn-primary"
          disabled={!changed}
          onClick={() => {
            localStorage.setItem("taki.lastColor", color);
            localStorage.setItem("taki.lastCharacter", character);
            send({ type: "setLook", color, character });
            onClose();
          }}
          data-testid="look-save"
        >
          Guardar
        </button>
        <button className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
      </section>
    </div>
  );
}
