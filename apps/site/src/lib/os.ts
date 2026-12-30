// Qué instalador ofrecer en el botón principal. Taki corre en la compu, así que en un
// celular o tablet no se ofrece ninguno (el botón lleva a la página de descargas).
export type Os = "mac" | "windows" | "linux";
export const OS_LABEL: Record<Os, string> = { mac: "Mac", windows: "Windows", linux: "Linux" };

export function detectOs(ua: string, platform = ""): Os | null {
  if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua) || /iPad|iPhone/i.test(platform)) return null;
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Windows NT/i.test(ua)) return "windows";
  if (/Linux|X11|CrOS/i.test(ua)) return "linux";
  return null;
}
