# Taki — guía para Claude

Las reglas para cualquier agente de IA (módulos, estilo de código, pruebas, seguridad y
git) están en `AGENTS.md`, que se importa aquí:

@AGENTS.md

## Lo más importante, en corto

- `bash scripts/check.sh` antes de commitear.
- Textos en **español ecuatoriano con tuteo**, nunca voseo; código en inglés.
- Reglas del juego en `taki-core` con tests; colores solo desde `packages/design-tokens`.
- El mutex de la sala nunca dos veces en la misma expresión.
- Commits en español (`feat: …`), sin `Co-Authored-By`. Sin push ni tags si no lo piden.
- Licencia AGPL-3.0 + comercial ([LICENSING.md](LICENSING.md)): no copies código de licencias incompatibles (GPL, AGPL de otros, sin licencia).
