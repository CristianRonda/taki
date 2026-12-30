// Qué manda «Descargar» a la analítica: desde dónde se tocó, para qué sistema y qué versión.
// Las tarjetas de descargas dicen su sistema; el hero, la barra y el pie, el que se detectó.
import { detectArch } from "@taki/site-kit/events";
import { type Os, detectOs } from "./os";

export type DownloadFrom = "hero" | "nav" | "downloads" | "footer";

export interface DownloadClick {
  from: string;
  /** El sistema de la tarjeta, si se tocó una tarjeta de «Bájalo gratis». */
  cardOs?: string;
  ua: string;
  platform?: string;
  version: string;
}

const OSES: readonly Os[] = ["mac", "windows", "linux"];

export function downloadProps(c: DownloadClick) {
  const card = OSES.find((o) => o === c.cardOs);
  const os = card ?? detectOs(c.ua, c.platform) ?? "unknown";
  // La arquitectura solo vale si la tarjeta es del mismo sistema que el navegador.
  const sameOs = !card || card === detectOs(c.ua, c.platform);
  return { os, arch: sameOs ? detectArch(c.ua) : "unknown", version: c.version, from: c.from };
}
