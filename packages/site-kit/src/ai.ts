// Lo que necesita el botón «Copiar para IA» del manual y de la wiki (AiActions.astro):
// dónde está el .md de cada página y cómo abrir un chat que ya sepa de qué página hablas.

export type Chat = "chatgpt" | "claude";

const CHAT_URL: Record<Chat, string> = {
  chatgpt: "https://chatgpt.com/?q=",
  claude: "https://claude.ai/new?q=",
};

// Corto a propósito: el chat lee la página por su cuenta y la persona sigue con su pregunta.
export function chatPrompt(pageUrl: string): string {
  return `Lee esta página de la documentación de Taki y ayúdame con lo que te pregunte: ${pageUrl}`;
}

export function chatUrl(chat: Chat, pageUrl: string): string {
  return CHAT_URL[chat] + encodeURIComponent(chatPrompt(pageUrl));
}

// Cada página tiene su Markdown al lado: /manual/empezar/instalar/ → /manual/empezar/instalar.md.
// La portada de la sección queda dentro de su carpeta (/manual/ → /manual/index.md) para que
// /manual.md no choque con la landing.
export function markdownPath(pathname: string, base: string): string {
  const root = base.replace(/\/+$/, "");
  const path = pathname.split(/[?#]/)[0].replace(/(\/index\.html|\.html|\/)$/, "");
  if (path === root || path === "") return `${root}/index.md`;
  return `${path}.md`;
}

// La misma regla, pero con los archivos ya armados: empezar/instalar/index.html → empezar/instalar.md.
export function markdownFile(htmlFile: string): string | null {
  if (htmlFile === "index.html") return "index.md";
  if (!htmlFile.endsWith("/index.html")) return null;
  return `${htmlFile.slice(0, -"/index.html".length)}.md`;
}
