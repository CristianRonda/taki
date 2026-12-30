// El /llms.txt de la raíz (formato de llmstxt.org), escrito a mano: qué es Taki y adónde ir.
// El manual y la wiki arman el suyo (packages/site-kit/src/astro-ai-docs.ts), y
// scripts/build-site.sh une sus llms-full.txt en el /llms-full.txt de la raíz.
import { INSTALL_PATH, LICENSE_URL, MANUAL_PATH, PRIVACY_URL, RELEASES_URL, REPO_URL, WIKI_PATH } from "./links";
import { SUPPORT_PATH } from "./support";

export function landingLlmsTxt(site: URL): string {
  const abs = (path: string) => new URL(path, site).href;
  return `# Taki

> Karaoke gratis y de código abierto para la casa. La compu se conecta a la TV y hace de servidor en la WiFi; los invitados entran desde el celular con un QR, agregan canciones con un link de YouTube y cantan con la letra a tiempo y su voz puntuada en vivo. La música, la biblioteca y los nombres se quedan en la compu.

Taki funciona en Mac, Windows y Linux. Todo el sitio está en español. Cada página del manual y de la wiki tiene su versión en Markdown: cambia la barra final de la dirección por \`.md\`.

## Empezar

- [Descargar Taki](${abs("/#descargar")}): los instaladores de la última versión (también en ${RELEASES_URL})
- [Instalar Taki](${abs(INSTALL_PATH.replace(/\/$/, ".md"))}): paso a paso en cada sistema
- [Manual de usuario](${abs(MANUAL_PATH)}): cómo armar la noche, cantar desde el celular y manejar la biblioteca
- [Wiki técnica](${abs(WIKI_PATH)}): cómo funciona Taki por dentro, para quien desarrolla

## Documentación para agentes

- [Manual, índice](${abs(`${MANUAL_PATH}llms.txt`)}): las páginas del manual en Markdown
- [Manual completo](${abs(`${MANUAL_PATH}llms-full.txt`)}): todo el manual en un archivo
- [Wiki, índice](${abs(`${WIKI_PATH}llms.txt`)}): las páginas de la wiki en Markdown
- [Wiki completa](${abs(`${WIKI_PATH}llms-full.txt`)}): toda la wiki en un archivo
- [Todo junto](${abs("/llms-full.txt")}): el manual y la wiki en un solo archivo

## Proyecto

- [Código en GitHub](${REPO_URL}): el repositorio de Taki
- [Licencia AGPL-3.0](${LICENSE_URL}): código abierto, con una licencia comercial aparte
- [Privacidad](${PRIVACY_URL}): qué guarda Taki y qué sale a internet
- [Apoyar a Taki](${abs(SUPPORT_PATH)}): invitar un café con Deuna (Ecuador) o PayPal
`;
}
