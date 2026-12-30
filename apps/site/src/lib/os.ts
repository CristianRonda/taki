// Qué instalador ofrecer en el botón principal. Taki corre en la compu, así que en un
// celular o tablet no se ofrece ninguno (el botón lleva a la página de descargas). La
// detección vive en site-kit porque también la usa la analítica del manual y la wiki.
import type { Os } from "@taki/site-kit/events";

export { type Os, detectOs } from "@taki/site-kit/events";
export const OS_LABEL: Record<Os, string> = { mac: "Mac", windows: "Windows", linux: "Linux" };
