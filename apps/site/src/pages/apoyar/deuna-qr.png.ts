// El PNG del QR de Deuna para «Guardar QR»: en el celular, la galería guarda un PNG pero no un
// SVG. Sale en el build del mismo dato que el SVG de la página (qr.ts).
import type { APIRoute } from "astro";
import { qrPng } from "../../lib/qr";

export const GET: APIRoute = async () => new Response(new Uint8Array(await qrPng()), { headers: { "Content-Type": "image/png" } });
