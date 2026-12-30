// Decide qué efectos carga la landing según el aparato. El HTML ya se ve completo sin
// esto; aquí solo se suman el botón con el nombre de tu sistema, el logo de notas y la
// historia 3D. Todo pesado se carga después del primer pintado. El scroll suave (Lenis) va
// con la historia 3D: sin ella, el scroll es el nativo.
import { type DeviceHints, canEnhance, canUseCursorNotes, needsFpsProbe } from "../lib/enhance";
import { OS_LABEL, detectOs } from "../lib/os";
// Lo que mide la analítica: clics, secciones, preguntas y scroll (no hace nada sin consentimiento).
import { startSiteTracking } from "@taki/site-kit/tracker";

interface NavigatorHints extends Navigator {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
}

// Solo WebGL 2: three 0.170 ya no dibuja con WebGL 1. El contexto de prueba se suelta al
// tiro, porque el navegador deja tener pocos a la vez.
function hasWebgl2(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function readHints(): DeviceHints {
  const nav = navigator as NavigatorHints;
  return {
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    saveData: nav.connection?.saveData === true,
    deviceMemory: nav.deviceMemory,
    coarsePointer: matchMedia("(pointer: coarse)").matches,
    webgl: hasWebgl2(),
  };
}

// El botón dice tu sistema en cuanto se puede; sin sistema conocido (un celular, por
// ejemplo) se queda con «Descargar gratis» del HTML. El enlace no cambia. data-os en
// <html> le dice al CSS qué tarjeta de descargas resaltar.
function nameDownload(): void {
  const os = detectOs(navigator.userAgent, navigator.platform);
  if (!os) return;
  document.documentElement.dataset.os = os;
  for (const el of document.querySelectorAll<HTMLElement>("[data-download-label]")) {
    el.textContent = `Descargar para ${OS_LABEL[os]}`;
  }
}

function afterFirstPaint(run: () => void): void {
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 1500 });
  else setTimeout(run, 200);
}

nameDownload();
startSiteTracking();

afterFirstPaint(() => {
  const hints = readHints();
  const enhance = canEnhance(hints);
  document.documentElement.dataset.enhance = enhance ? "on" : "off";
  if (!enhance) return;
  // Si el logo de notas falla (o no baja su archivo), se queda el logo fijo del HTML: el
  // aviso de «baja» solo sale con [data-hero-live], que pone hero-notes cuando ya pinta.
  if (document.querySelector("[data-hero]")) {
    import("./hero-notes")
      .then((m) => m.startHeroNotes({ cursorNotes: canUseCursorNotes(hints) }))
      .catch((e) => console.warn("El logo de notas no pudo arrancar; se queda el logo fijo.", e));
  }
  // La historia 3D va bajo el mismo permiso que el logo de notas. Si falla (sin WebGL de
  // verdad, un archivo que no baja tras una publicación nueva…), data-enhance vuelve a
  // «off» y la sección pasa sus videos en la TV y el celular de CSS.
  if (document.querySelector("[data-story]")) {
    import("./story3d")
      .then((m) => m.startStory3d({ fpsProbe: needsFpsProbe(hints) }))
      .catch((e) => {
        console.warn("La historia 3D no pudo arrancar; se queda la versión sin 3D.", e);
        document.documentElement.dataset.enhance = "off";
      });
  }
});
