// Música bajita de las pantallas de espera: la pista sin voz de una canción de la
// biblioteca, con fade al entrar (2 s) y al salir (1,5 s). Nunca la misma pista en
// dos esperas seguidas.
import { useEffect, useRef, useState } from "react";
import { log } from "../../lib/logger";

export type WaitTrack = { id: string; title: string; artist: string; url: string; startMs: number };

let lastId: string | null = null;

function fade(a: HTMLAudioElement, to: number, ms: number, done?: () => void) {
  const from = a.volume;
  const t0 = performance.now();
  const step = () => {
    if (a.dataset.fadeId !== String(t0)) return;
    const k = Math.min(1, (performance.now() - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
    if (k < 1) requestAnimationFrame(step);
    else done?.();
  };
  a.dataset.fadeId = String(t0);
  requestAnimationFrame(step);
}

/**
 * `prefer`: ids a probar en orden (la fila, la que se acaba de cantar…).
 * `not`: ids que no (la que se está preparando). `chorus`: empezar desde el coro.
 */
export function useWaitMusic({
  prefer = [],
  not = [],
  chorus = false,
  volume = 0.15,
  on = true,
}: {
  prefer?: string[];
  not?: string[];
  chorus?: boolean;
  volume?: number;
  on?: boolean;
}) {
  const [track, setTrack] = useState<WaitTrack | null>(null);
  const el = useRef<HTMLAudioElement | null>(null);
  const key = `${prefer.join(",")}|${not.join(",")}|${chorus}`;

  useEffect(() => {
    if (!on) return;
    let dead = false;
    const skip = [...not, ...(lastId ? [lastId] : [])];
    const q = new URLSearchParams({ prefer: prefer.join(","), not: skip.join(","), chorus: chorus ? "true" : "false" });
    fetch(`/api/wait-music?${q}`)
      .then((r) => r.json())
      .then((t: WaitTrack | null) => {
        if (dead || !t) return;
        const a = new Audio(t.url);
        a.loop = true;
        a.volume = 0;
        a.currentTime = t.startMs / 1000;
        el.current = a;
        a.play()
          .then(() => {
            if (dead) return;
            lastId = t.id;
            setTrack(t);
            fade(a, volume, 2000);
          })
          .catch((e) => log("warn", "Espera: la TV no dejó sonar la música", { error: String(e) }));
      })
      .catch((e) => log("warn", "Espera: no hay música", { error: String(e) }));
    return () => {
      dead = true;
      const a = el.current;
      el.current = null;
      setTrack(null);
      if (a) fade(a, 0, 1500, () => a.pause());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);

  // Subir o bajar sin cambiar de pista (por ejemplo, al abrir la votación).
  useEffect(() => {
    if (el.current && track) fade(el.current, volume, 600);
  }, [volume, track]);

  return track;
}
