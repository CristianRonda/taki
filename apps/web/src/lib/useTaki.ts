import {
  TakiClient,
  type ClientRole,
  type ClientState,
  type LibraryMatch,
  type Me,
  type ReactionKind,
  type RevealedVote,
  type VoiceLive,
  type RoomView,
  type ServerInfo,
  type ServerMsg,
} from "@taki/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import { log, setLogContext } from "./logger";

const TOKEN_KEY = "taki.token";

// Llegó por el link «Abrir con micrófono» (HTTPS, otro origen): trae su token
// para seguir siendo la misma persona sin entrar de nuevo.
{
  const u = new URL(location.href);
  const t = u.searchParams.get("t");
  if (t) {
    localStorage.setItem(TOKEN_KEY, t);
    u.searchParams.delete("t");
    history.replaceState(null, "", u);
  }
}

export type ReactionEvent = { id: number; kind: ReactionKind; to: string[] };

export interface Taki {
  client: TakiClient;
  state: ClientState;
  room: RoomView | null;
  me: Me | null;
  info: ServerInfo | null;
  hostToken: string | null;
  /** Diferencia de reloj servidor − este dispositivo (ms). */
  clockOffset: number;
  reactions: ReactionEvent[];
  lastError: { code: string; message: string; at: number } | null;
  duplicate: Duplicate | null;
  clearDuplicate: () => void;
  lastAdded: { itemId: string; title: string; at: number } | null;
  /** Puntaje en vivo de quienes cantan con el micrófono (por jugador). */
  voice: Record<string, VoiceLive & { at: number }>;
  /** Mis votos, si elegí «Ver solo yo». */
  myVotes: { title: string; votes: RevealedVote[]; at: number } | null;
  clearMyVotes: () => void;
  /** La última vez que alguien movió la letra (para volver a pedirla). */
  lyricsShift: { songId: string; offsetMs: number; at: number } | null;
  /** La última vez que alguien reinició la canción. */
  restart: { itemId: string; at: number } | null;
  /** Alguien le pide el control al anfitrión (`to`). */
  hostRequest: { from: string; to: string; at: number } | null;
  clearHostRequest: () => void;
  /** El anfitrión no pasó el control a `to`. */
  hostDeclined: { to: string; hostName: string; at: number } | null;
}

export type Duplicate = {
  title: string;
  artist: string;
  url: string | null;
  itemId: string | null;
  singers: string[];
  position: number | null;
  library: LibraryMatch | null;
};

let seq = 0;

/** Cuánto puede estar oculto el celular antes de soltar la conexión. */
const AWAY_MS = 8_000;

export function useTaki(role: ClientRole): Taki {
  const client = useMemo(
    () =>
      new TakiClient({
        url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`,
        role,
        getToken: () => localStorage.getItem(TOKEN_KEY),
        log: (level, msg, ctx) => log(level, msg, ctx),
      }),
    [role],
  );
  const [state, setState] = useState<ClientState>("connecting");
  const [room, setRoom] = useState<RoomView | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [clockOffset, setOffset] = useState(0);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [lastError, setError] = useState<Taki["lastError"]>(null);
  const [duplicate, setDuplicate] = useState<Taki["duplicate"]>(null);
  const [lastAdded, setAdded] = useState<Taki["lastAdded"]>(null);
  const [voice, setVoice] = useState<Taki["voice"]>({});
  const [myVotes, setMyVotes] = useState<Taki["myVotes"]>(null);
  const [lyricsShift, setLyricsShift] = useState<Taki["lyricsShift"]>(null);
  const [restart, setRestart] = useState<Taki["restart"]>(null);
  const [hostRequest, setHostRequest] = useState<Taki["hostRequest"]>(null);
  const [hostDeclined, setHostDeclined] = useState<Taki["hostDeclined"]>(null);
  const roomRef = useRef<RoomView | null>(null);

  useEffect(() => {
    const onMsg = (m: ServerMsg) => {
      const applyRoom = (r: RoomView) => {
        roomRef.current = r;
        setRoom(r);
        setOffset(r.serverNow - Date.now());
      };
      switch (m.type) {
        case "welcome":
          applyRoom(m.room);
          setInfo(m.info);
          if (m.hostToken) setHostToken(m.hostToken);
          if (m.me) {
            localStorage.setItem(TOKEN_KEY, m.me.token);
            setMe(m.me);
            const p = m.room.players.find((x) => x.id === m.me!.playerId);
            setLogContext({ player: p?.name, playerId: m.me.playerId });
          } else if (role === "phone" && localStorage.getItem(TOKEN_KEY)) {
            // El token ya no sirve (el servidor se reinició): a entrar de nuevo.
            log("info", "El token guardado ya no sirve; hay que entrar de nuevo");
            localStorage.removeItem(TOKEN_KEY);
            setMe(null);
          }
          break;
        case "room":
          // Canción nueva: los puntajes en vivo empiezan de cero.
          if (roomRef.current?.phase.phase === "playing" && m.room.phase.phase !== "playing") setVoice({});
          applyRoom(m.room);
          break;
        case "voice":
          setVoice((v) => ({ ...v, [m.player]: { ...m.live, at: Date.now() } }));
          break;
        case "hostRequest":
          setHostRequest({ from: m.from, to: m.to, at: Date.now() });
          break;
        case "hostDeclined":
          setHostDeclined({ to: m.to, hostName: m.hostName, at: Date.now() });
          break;
        case "restarted":
          setVoice({});
          setRestart({ itemId: m.itemId, at: Date.now() });
          break;
        case "lyricsShifted":
          setLyricsShift({ songId: m.songId, offsetMs: m.offsetMs, at: Date.now() });
          break;
        case "myVotes":
          setMyVotes({ title: m.title, votes: m.votes, at: Date.now() });
          break;
        case "hostToken":
          setHostToken(m.hostToken);
          break;
        case "kicked":
          // Desde el admin de la compu: el celular vuelve a la pantalla de entrar.
          log("info", "Me sacaron de la sala");
          localStorage.removeItem(TOKEN_KEY);
          setMe(null);
          setError({ code: "kicked", message: "Te sacaron de la sala. Si fue un error, vuelve a entrar.", at: Date.now() });
          break;
        case "reaction": {
          const ev = { id: ++seq, kind: m.kind, to: m.to };
          setReactions((r) => [...r.slice(-30), ev]);
          break;
        }
        case "duplicate": {
          const { type: _t, ...d } = m;
          setDuplicate(d);
          break;
        }
        case "added":
          setAdded({ itemId: m.itemId, title: m.title, at: Date.now() });
          break;
        case "error":
          setError({ code: m.code, message: m.message, at: Date.now() });
          break;
      }
    };
    const off1 = client.on(onMsg);
    const off2 = client.onState(setState);
    client.connect();
    setLogContext({ role });
    // Un celular con la pantalla apagada o en otra app no está jugando: tras 8 s
    // oculto suelta la conexión (la sala deja de esperarlo) y vuelve al mostrarse.
    let hidden: ReturnType<typeof setTimeout> | null = null;
    const onVis = () => {
      if (hidden) clearTimeout(hidden);
      hidden = null;
      if (document.visibilityState === "hidden") hidden = setTimeout(() => client.goAway(), AWAY_MS);
      else client.back();
    };
    if (role === "phone") document.addEventListener("visibilitychange", onVis);
    return () => {
      off1();
      off2();
      if (hidden) clearTimeout(hidden);
      document.removeEventListener("visibilitychange", onVis);
      client.close();
    };
  }, [client, role]);

  return {
    client,
    state,
    room,
    me,
    info,
    hostToken,
    clockOffset,
    reactions,
    lastError,
    duplicate,
    clearDuplicate: () => setDuplicate(null),
    lastAdded,
    voice,
    myVotes,
    clearMyVotes: () => setMyVotes(null),
    lyricsShift,
    restart,
    hostRequest,
    clearHostRequest: () => setHostRequest(null),
    hostDeclined,
  };
}

/** Reloj que avanza cada `ms` (para cuentas regresivas). */
export function useNow(ms = 250) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
