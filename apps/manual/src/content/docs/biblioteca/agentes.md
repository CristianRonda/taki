---
title: "Agentes de IA (MCP)"
description: "Conectar Claude, Codex, OpenCode, Cursor u otro agente para que te ayude a armar y arreglar la biblioteca."
sidebar: { order: 6 }
keywords: [mcp, agente, ia, claude, codex, opencode, cursor, gemini, chatgpt, automatizar, agregar muchas, arreglar letras, asistente]
---

:::note[Dónde]
En **la compu**, con Taki abierto, desde tu agente de IA (Claude, Codex, OpenCode,
Cursor, Gemini CLI…).
:::

Taki trae un servidor **MCP**, la forma en que los agentes de IA usan programas. Con
él le puedes pedir a tu agente cosas como:

- «Agrega 15 clásicos de rock en español de los 80 que no tenga».
- «¿Qué canciones tienen la letra desfasada? Arréglalas».
- «Completa el año y el disco de las canciones de Soda Stereo».
- «¿Por qué no se pudo cargar la última canción?».

El agente usa las mismas herramientas que tú en la biblioteca: buscar, agregar desde
YouTube, corregir datos, sincronizar letras, correr el Doctor y leer los logs. **No
puede borrar canciones ni sacar a nadie de la sala**: eso queda para ti.

## Conectarlo

Taki tiene que estar abierto en la compu: el agente habla con él. Se conecta con el
comando `mcp` de la app:

| Compu   | Comando                                                       |
| ------- | ------------------------------------------------------------- |
| Mac     | `/Applications/Taki.app/Contents/MacOS/taki-desktop mcp`      |
| Windows | `%LOCALAPPDATA%\Taki\taki-desktop.exe mcp` (donde se instaló) |
| Linux   | `taki-desktop mcp`                                            |
| Consola | `taki mcp` (si usas el programa `taki` sin la app)            |

En **Claude Code**, por ejemplo en la Mac:

```sh
claude mcp add taki -- /Applications/Taki.app/Contents/MacOS/taki-desktop mcp
```

En **Claude Desktop**, **Cursor** o **Gemini CLI**, en su archivo de configuración de
MCP (`claude_desktop_config.json`, `mcp.json` o `settings.json`):

```json
{
  "mcpServers": {
    "taki": { "command": "/Applications/Taki.app/Contents/MacOS/taki-desktop", "args": ["mcp"] }
  }
}
```

En **Codex**, en `~/.codex/config.toml`:

```toml
[mcp_servers.taki]
command = "/Applications/Taki.app/Contents/MacOS/taki-desktop"
args = ["mcp"]
```

En **OpenCode**, en `opencode.json`:

```json
{ "mcp": { "taki": { "type": "local", "command": ["/Applications/Taki.app/Contents/MacOS/taki-desktop", "mcp"] } } }
```

Si Taki usa otro puerto que el 7777, agrega la variable `TAKI_PORT` con ese número en la
configuración del agente.

## Qué puede hacer

| Herramienta                                    | Para qué                                                       |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `taki_status`                                  | Versión, cuántas canciones hay y lo que corre en segundo plano |
| `search_library`, `get_song`, `list_genres`    | Buscar en la biblioteca, ver una canción y los géneros         |
| `search_youtube`, `add_songs`, `import_status` | Buscar en YouTube, agregar con los links y ver cómo va         |
| `edit_song`                                    | Corregir título, artista, disco, año o género                  |
| `resync_lyrics`, `reanalyze_song`              | Sincronizar la letra con el audio o volver a analizar          |
| `lyrics_review_status`, `fix_all_lyrics`       | La revisión de letras y «Arreglar todas»                       |
| `run_doctor`, `read_logs`, `debug_report`      | Revisar la compu y entender un error                           |

## Preguntas frecuentes

**¿Funciona con ChatGPT?** Todavía no: ChatGPT solo se conecta a servidores en internet, y
Taki solo atiende a la casa. Sí funciona con Codex, el agente de OpenAI para la compu.

**¿El agente ve a mis invitados?** No: las herramientas no dan los nombres de la gente
ni sus grabaciones. Solo ven la biblioteca y el estado de Taki.

**¿Se puede usar desde otra compu?** No. Igual que la biblioteca, solo desde la compu
donde corre Taki.

**Dice «Taki no está abierto en esta compu».** Abre Taki (o revisa que no lo hayas
cerrado con **Salir de Taki**) y vuelve a pedírselo.
