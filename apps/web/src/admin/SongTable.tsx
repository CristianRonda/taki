// Las canciones como una tabla compacta (como una lista de canciones de una app
// de música), la misma en Canciones, la búsqueda, un disco, un artista, una
// década o un género. Cada fila dice con un semáforo si hay que revisarla;
// ▶ (en lugar del número) la escucha con la letra; ✎ abre el editor de letra;
// ⋯ o el clic derecho abren el menú con lo demás.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { triviaChips } from "../lib/aiQueue";
import { log } from "../lib/logger";
import { Icon } from "../ui/bits";
import { PENCIL, MORE } from "./icons";
import { Cover } from "./Cover";
import { openLyricsEditor } from "./editorHost";
import type { AdminSong } from "./library";
import { ListenPanel, useListen } from "./LyricsReview";
import { PickLyricsDialog } from "./LyricsTools";
import { songLight } from "./songStatus";

const PLAY = "M8 5.5v13l10.5-6.5z";
const STOP = "M7.5 7.5h9v9h-9z";
const QUESTION = "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V15M12 19h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z";

/** La columna «Trivia», las casillas para elegir varias y el botón «Preguntas». */
export type TriviaCols = {
  selected: Set<string>;
  onSelect: (ids: string[], on: boolean) => void;
  onOpen: (s: AdminSong) => void;
};

export function SongTable({
  songs,
  first = 1,
  genreName,
  showAlbum = true,
  onOpen,
  onChanged,
  empty,
  trivia,
}: {
  songs: AdminSong[];
  /** El número de la primera fila (en la página 2 sigue donde quedó la 1). */
  first?: number;
  genreName?: (id: string | null) => string | undefined;
  /** Dentro de un disco la columna «Disco» sobra. */
  showAlbum?: boolean;
  onOpen: (s: AdminSong) => void;
  /** La letra o los datos cambiaron (se vuelve a pedir la lista). */
  onChanged: () => void;
  empty?: React.ReactNode;
  trivia?: TriviaCols;
}) {
  const allOn = !!trivia && songs.length > 0 && songs.every((s) => trivia.selected.has(s.id));
  return (
    <ul className={`song-table${showAlbum ? "" : " no-album"}${trivia ? " with-trivia" : ""}`} data-testid="admin-songs">
      {songs.length > 0 && (
        <li className="st-head">
          {trivia && (
            <input
              type="checkbox"
              className="st-sel"
              checked={allOn}
              onChange={() =>
                trivia.onSelect(
                  songs.map((s) => s.id),
                  !allOn,
                )
              }
              aria-label="Elegir todas las de esta página"
              data-testid="songs-select-all"
            />
          )}
          <span aria-hidden="true">#</span>
          <span />
          <span>Canción</span>
          {showAlbum && <span>Disco</span>}
          <span>Estado</span>
          {trivia && <span className="st-trivia-head">Trivia</span>}
          <span className="right">Dura</span>
          <span />
        </li>
      )}
      {songs.map((s, i) => (
        <SongRow
          key={s.id}
          s={s}
          n={first + i}
          genre={genreName?.(s.style)}
          showAlbum={showAlbum}
          onOpen={() => onOpen(s)}
          onChanged={onChanged}
          trivia={trivia}
        />
      ))}
      {songs.length === 0 && <li className="muted st-empty">{empty}</li>}
    </ul>
  );
}

type Menu = { x: number; y: number; only?: "status" };

function SongRow({
  s,
  n,
  genre,
  showAlbum,
  onOpen,
  onChanged,
  trivia,
}: {
  s: AdminSong;
  n: number;
  genre?: string;
  showAlbum: boolean;
  onOpen: () => void;
  onChanged: () => void;
  trivia?: TriviaCols;
}) {
  const player = useListen(s);
  const [menu, setMenu] = useState<Menu | null>(null);
  const rowRef = useRef<HTMLLIElement>(null);
  const [picking, setPicking] = useState(false);
  const st = songLight(s);
  const [busy, setBusy] = useState(false);
  /** Cambiar el estado: «está bien» (POST) o «volver a revisarla» (DELETE). */
  const setStatus = async (ok: boolean) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/songs/${s.id}/lyrics/ok`, { method: ok ? "POST" : "DELETE" });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      log("info", ok ? "Biblioteca: letra marcada como bien" : "Biblioteca: letra para revisar de nuevo", { id: s.id });
      onChanged();
    } catch (e) {
      log("error", "Biblioteca: no se pudo cambiar el estado", { id: s.id, error: String(e) });
    } finally {
      setBusy(false);
    }
  };
  /** «Ya está bien»: se quita la marca que pusieron desde la noche. */
  const clearReport = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/songs/${s.id}/report`, { method: "DELETE" });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      log("info", "Biblioteca: canción informada, ya está bien", { id: s.id });
      onChanged();
    } catch (e) {
      log("error", "Biblioteca: no se pudo quitar la marca", { id: s.id, error: String(e) });
    } finally {
      setBusy(false);
    }
  };
  const canOk = s.lyricLines > 0 && !(st.light === "green" && s.review?.by === "user");
  const statusItems = [
    ...(s.report ? [{ label: "Ya está bien (quitar lo informado)", run: () => void clearReport(), disabled: false }] : []),
    { label: "La letra está bien ✓", run: () => void setStatus(true), disabled: !canOk },
    { label: "Volver a revisarla", run: () => void setStatus(false), disabled: !s.review },
  ];
  const canPlay = !s.audioMissing;
  const edit = () => openLyricsEditor({ songId: s.id, title: s.title, onClose: (saved) => saved && onChanged() });
  const interactive = (t: EventTarget) => (t as HTMLElement).closest("button, a, input, select, .listen-panel");

  return (
    <li
      ref={rowRef}
      className={`st-row${canPlay ? " can-play" : ""}${player.on ? " playing" : ""}${menu ? " menu-open" : ""}${trivia?.selected.has(s.id) ? " selected" : ""}`}
      data-song={s.id}
      onClick={(e) => !interactive(e.target) && onOpen()}
      onDoubleClick={(e) => !interactive(e.target) && s.lyricLines > 0 && edit()}
      onContextMenu={(e) => {
        if (interactive(e.target) && (e.target as HTMLElement).closest(".listen-panel")) return;
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {trivia && (
        <input
          type="checkbox"
          className="st-sel"
          checked={trivia.selected.has(s.id)}
          onChange={(e) => trivia.onSelect([s.id], e.target.checked)}
          aria-label={`Elegir ${s.title}`}
        />
      )}
      <span className="review-n st-n" aria-hidden="true">
        {n}
      </span>
      {canPlay && (
        <button
          type="button"
          className={`review-play st-play${player.on ? " on" : ""}`}
          onClick={player.toggle}
          aria-pressed={player.on}
          aria-expanded={player.on}
          aria-label={player.on ? `Parar ${s.title}` : `Escuchar ${s.title} con su letra`}
          data-tip={player.on ? "Parar" : "Escuchar con la letra"}
        >
          <Icon d={player.on ? STOP : PLAY} size={16} />
        </button>
      )}
      <Cover src={s.cover} label={s.title} theme={s.genre} size={40} />
      <div className="st-what">
        <b className="ellipsis">
          {s.title}
          {s.inQueue && <span className="tag queue">En la cola</span>}
        </b>
        <span className="muted ellipsis">{s.artist}</span>
      </div>
      {showAlbum && <span className="st-album faint ellipsis">{[s.album, s.year, genre].filter(Boolean).join(" · ") || "—"}</span>}
      <button
        type="button"
        className={`review-light st-light ${st.light}${busy ? " busy" : ""}`}
        data-tip={st.tip}
        aria-label={`${st.label}: ${st.tip}. Toca para cambiar el estado`}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.left, y: r.bottom + 4, only: "status" });
        }}
      >
        <i />
        <span className="ellipsis">{busy ? "Guardando…" : st.label}</span>
      </button>
      {trivia && (
        <span className="st-trivia" data-testid="song-trivia-chips">
          {triviaChips(s.trivia).map((c) => (
            <span
              key={c.label}
              className="st-chip"
              title={c.tip}
              style={{ color: c.color, background: `color-mix(in srgb, ${c.color} 13%, transparent)` }}
            >
              <Icon d={c.icon} size={13} />
              {c.label}
            </span>
          ))}
        </span>
      )}
      <span className="st-time faint">{fmtTime(s.durationS)}</span>
      <div className="st-actions">
        {trivia && (
          <button
            type="button"
            className="st-pill"
            onClick={() => trivia.onOpen(s)}
            aria-label={`Preguntas y datos de ${s.title}`}
            data-tip="Preguntas, datos curiosos y lo de la IA"
            data-testid="song-trivia-open"
          >
            <Icon d={QUESTION} size={14} />
            Preguntas
          </button>
        )}
        <button
          type="button"
          className="st-btn"
          onClick={edit}
          disabled={s.lyricLines === 0}
          aria-label={`Editar la letra de ${s.title}`}
          data-tip={s.lyricLines === 0 ? "No tiene letra todavía" : "Editar letra"}
        >
          <Icon d={PENCIL} size={16} />
        </button>
        <button
          type="button"
          className="st-btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu((m) => (m ? null : { x: r.right, y: r.bottom + 4 }));
          }}
          aria-label={`Más opciones de ${s.title}`}
          aria-haspopup="menu"
          aria-expanded={!!menu}
          data-tip="Más opciones (o clic derecho)"
        >
          <Icon d={MORE} size={16} />
        </button>
      </div>
      <div className={`review-player${player.on ? " open" : ""}`} aria-hidden={!player.on}>
        <div>{player.on && <ListenPanel s={s} p={player} />}</div>
      </div>
      {menu && (
        <SongMenu
          at={menu}
          anchor={rowRef}
          title={s.title}
          onClose={() => setMenu(null)}
          items={
            menu.only === "status"
              ? statusItems
              : [
                  { label: "Ver y corregir los datos", hint: "Clic", run: onOpen },
                  { label: "Editar letra", hint: "Doble clic", run: edit, disabled: s.lyricLines === 0 },
                  { label: player.on ? "Parar" : "Escuchar con la letra", run: player.toggle, disabled: !canPlay },
                  { label: "Elegir otra letra", run: () => setPicking(true) },
                  ...(trivia ? [{ label: "Preguntas y datos curiosos", run: () => trivia.onOpen(s) }] : []),
                  ...statusItems,
                  { label: "Copiar «título – artista»", run: () => void navigator.clipboard?.writeText(`${s.title} – ${s.artist}`) },
                ]
          }
        />
      )}
      {picking && (
        <PickLyricsDialog
          songId={s.id}
          title={s.title}
          durationS={s.durationS}
          onClose={(text) => {
            setPicking(false);
            if (text) onChanged();
          }}
        />
      )}
    </li>
  );
}

/** El menú de una canción, en la pantalla (fijo): del ⋯ o del clic derecho. */
function SongMenu({
  at,
  anchor,
  title,
  items,
  onClose,
}: {
  at: Menu;
  /** La fila de la que salió: si se desplaza su lista, el menú se cierra. */
  anchor: React.RefObject<HTMLElement | null>;
  title: string;
  items: { label: string; hint?: string; run: () => void; disabled?: boolean }[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  // Que no se salga de la pantalla.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)),
      top: at.y + r.height > innerHeight - 8 ? Math.max(8, at.y - r.height) : at.y,
    });
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [at.x, at.y]);
  useEffect(() => {
    const out = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        const i = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
      }
    };
    // Se cierra si la fila se movió (el menú quedaría en el aire). No basta con
    // escuchar el scroll: el navegador lo avisa un cuadro después, y un scroll de
    // justo antes de abrir (o de otro panel, como la burbuja) lo cerraría solo.
    const startTop = anchor.current?.getBoundingClientRect().top;
    const scroll = () => {
      const top = anchor.current?.getBoundingClientRect().top;
      if (top == null || startTop == null || Math.abs(top - startTop) > 2) onClose();
    };
    addEventListener("pointerdown", out, true);
    addEventListener("keydown", key, true);
    addEventListener("scroll", scroll, true);
    return () => {
      removeEventListener("pointerdown", out, true);
      removeEventListener("keydown", key, true);
      removeEventListener("scroll", scroll, true);
    };
  }, [onClose]);
  return createPortal(
    <div ref={ref} className="line-menu-pop song-menu" style={pos} role="menu" aria-label={`Opciones de ${title}`}>
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          onClick={() => {
            onClose();
            it.run();
          }}
        >
          {it.label}
          {it.hint && <kbd>{it.hint}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}

function fmtTime(s: number) {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
