import {
  TakiClient,
  type ClientRole,
  type ClientState,
  type Me,
  type ReactionKind,
  type RoomView,
  type ServerInfo,
  type ServerMsg,
} from "@taki/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import { log, setLogContext } from "./logger";

const TOKEN_KEY = "taki.token";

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
  duplicate: { itemId: string; title: string; singers: string[] } | null;
  clearDuplicate: () => void;
  lastAdded: { itemId: string; title: string; at: number } | null;
}

let seq = 0;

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
          applyRoom(m.room);
          break;
        case "hostToken":
          setHostToken(m.hostToken);
          break;
        case "reaction": {
          const ev = { id: ++seq, kind: m.kind, to: m.to };
          setReactions((r) => [...r.slice(-30), ev]);
          break;
        }
        case "duplicate":
          setDuplicate({ itemId: m.itemId, title: m.title, singers: m.singers });
          break;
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
    return () => {
      off1();
      off2();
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
