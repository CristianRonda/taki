// Escuchar 15 s de una canción antes de pedirla. Un solo reproductor para toda
// la página: tocar otra canción para la anterior.
import { useEffect, useState } from "react";
import { log } from "./logger";

export const PREVIEW_S = 15;

/** Desde dónde suena: a un tercio de la canción (suele caer en el coro). */
export function previewStart(durationS: number) {
  if (!durationS || durationS < PREVIEW_S * 2) return 0;
  return Math.round(Math.min(durationS * 0.33, durationS - PREVIEW_S - 2));
}

type State = { id: string | null; progress: number };
let audio: HTMLAudioElement | null = null;
let state: State = { id: null, progress: 0 };
let timer = 0;
const listeners = new Set<(s: State) => void>();
const emit = (s: State) => {
  state = s;
  for (const l of listeners) l(s);
};

export function stopPreview() {
  clearInterval(timer);
  audio?.pause();
  emit({ id: null, progress: 0 });
}

/** `src`: otro audio (por ejemplo el de YouTube, `/api/youtube/preview/<id>`). */
export function togglePreview(id: string, durationS: number, src?: string) {
  if (state.id === id) return stopPreview();
  stopPreview();
  audio ??= new Audio();
  const a = audio;
  const start = previewStart(durationS);
  // `#t=` hace que arranque ahí; play() va aquí mismo, dentro del toque, porque
  // el iPhone no deja sonar audio que no empezó con un toque.
  a.src = `${src ?? `/api/songs/${encodeURIComponent(id)}/audio`}#t=${start}`;
  a.volume = 0;
  emit({ id, progress: 0 });
  a.play().catch((e: Error) => {
    // Al tocar otra canción, el navegador corta esta carga con «AbortError»:
    // no es un error, y no hay que parar la nueva que ya está sonando.
    if (e.name === "AbortError" || state.id !== id) return;
    log("warn", "No se pudo escuchar la muestra", { id, error: String(e) });
    stopPreview();
  });
  a.addEventListener(
    "loadedmetadata",
    () => {
      if (Math.abs(a.currentTime - start) > 1) a.currentTime = start;
    },
    { once: true },
  );
  // Entra y sale suave; a los 15 s se detiene sola.
  timer = window.setInterval(() => {
    if (state.id !== id) return;
    const t = a.currentTime - start;
    a.volume = Math.max(0, Math.min(1, t / 1.2, (PREVIEW_S - t) / 1.5));
    emit({ id, progress: Math.max(0, Math.min(1, t / PREVIEW_S)) });
    if (t >= PREVIEW_S) stopPreview();
  }, 100);
}

/** El estado de la muestra. Con `id`: al desmontarse el botón de esa canción
 *  (salir de la pantalla), si es la que suena, se calla. Solo la suya: si se
 *  callara cualquiera, al filtrar la lista mientras suena una, los botones que
 *  salen la cortarían (y el siguiente toque en «Parar» la volvía a prender). */
export function usePreview(id?: string) {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  useEffect(
    () => () => {
      if (id !== undefined && state.id === id) stopPreview();
    },
    [id],
  );
  return s;
}
