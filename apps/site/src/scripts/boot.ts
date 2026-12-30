// Decide qué efectos carga la landing según el aparato. El HTML ya se ve completo sin
// esto; aquí solo se suman el botón con el nombre de tu sistema, el logo de notas y la
// historia 3D. Todo pesado se carga después del primer pintado.
import { type DeviceHints, canEnhance, canUseCursorNotes } from "../lib/enhance";
import { OS_LABEL, detectOs } from "../lib/os";

interface NavigatorHints extends Navigator {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
}

function hasWebgl(): boolean {
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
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
    webgl: hasWebgl(),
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

afterFirstPaint(() => {
  const hints = readHints();
  const enhance = canEnhance(hints);
  document.documentElement.dataset.enhance = enhance ? "on" : "off";
  if (!enhance) return;
  if (document.querySelector("[data-hero]")) {
    void import("./hero-notes").then((m) => m.startHeroNotes({ cursorNotes: canUseCursorNotes(hints) }));
  }
  // La historia 3D va bajo el mismo permiso que el logo de notas. Si falla (sin WebGL de
  // verdad, por ejemplo), la sección se queda con la TV y el celular de CSS.
  if (document.querySelector("[data-story]")) {
    void import("./story3d").then((m) => m.startStory3d());
  }
});
