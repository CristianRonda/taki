// El QR de Deuna, dibujado en el build desde DEUNA_QR (support.ts). Se dibuja de nuevo en vez
// de usar la captura de la app: así sale nítido a cualquier tamaño, sin el logo de Deuna ni el
// lápiz que tapaba parte del código. Nivel Q (25 % de corrección): se lee aunque la pantalla
// tenga reflejos o el celular lo escanee torcido. Módulos oscuros sobre fondo claro, porque hay
// lectores que no leen los QR invertidos.
import { color } from "@taki/design-tokens";
import QRCode from "qrcode";
import { DEUNA_QR } from "./support";

const OPTIONS = {
  errorCorrectionLevel: "Q",
  margin: 4,
  color: { dark: color["surface-0"], light: color.ink },
} as const;

export function qrSvg(data: string = DEUNA_QR): Promise<string> {
  return QRCode.toString(data, { ...OPTIONS, type: "svg" });
}

/** El PNG para «Guardar QR»: 720 px, de sobra para escanearlo desde la galería. */
export function qrPng(data: string = DEUNA_QR): Promise<Buffer> {
  return QRCode.toBuffer(data, { ...OPTIONS, type: "png", width: 720 });
}
