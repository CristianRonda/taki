// Que la pantalla del celular no se apague en medio de la noche.
// Con conexión segura (https) usa Wake Lock; si no hay (iPhone por http, navegadores
// viejos), reproduce en bucle un video mudo y diminuto, que también la mantiene prendida.
import { useEffect } from "react";
import { log } from "./logger";

type Sentinel = { release(): Promise<void>; addEventListener(t: "release", f: () => void): void };

export function useKeepAwake(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let lock: Sentinel | null = null;
    let video: HTMLVideoElement | null = null;
    let stopped = false;
    const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<Sentinel> } }).wakeLock;

    const useVideo = () => {
      if (video) return void video.play().catch(() => {});
      video = document.createElement("video");
      video.src = "/awake.mp4";
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("aria-hidden", "true");
      Object.assign(video.style, { position: "fixed", width: "1px", height: "1px", opacity: "0.01", pointerEvents: "none", bottom: "0" });
      document.body.appendChild(video);
      video.play().catch(() => {});
    };

    const acquire = async () => {
      if (stopped || document.hidden) return;
      if (wl && window.isSecureContext) {
        try {
          lock = await wl.request("screen");
          lock.addEventListener("release", () => (lock = null));
          return;
        } catch (e) {
          log("info", "Wake Lock no disponible; uso el video", { error: String(e) });
        }
      }
      useVideo();
    };

    // El navegador suelta el bloqueo al cambiar de app: se vuelve a pedir al regresar.
    // El video necesita un toque del usuario para arrancar en iPhone.
    const onVisible = () => !lock && acquire();
    const onTouch = () => !lock && acquire();
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("pointerdown", onTouch, { passive: true });
    void acquire();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("pointerdown", onTouch);
      lock?.release().catch(() => {});
      video?.pause();
      video?.remove();
    };
  }, [on]);
}
