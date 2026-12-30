// /llms.txt: el resumen de Taki para agentes de IA (src/lib/llms.ts).
import type { APIRoute } from "astro";
import { landingLlmsTxt } from "../lib/llms";

export const GET: APIRoute = ({ site }) =>
  new Response(landingLlmsTxt(site!), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
