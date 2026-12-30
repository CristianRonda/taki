# Contribuir a Taki

¡Gracias por querer ayudar! Taki es un karaoke para la casa, de código abierto con la
licencia [AGPL-3.0](LICENSE).

## Antes de empezar

- **Ideas y errores:** abre un issue. Para un error, adjunta el reporte de **/debug**
  (en la TV aprieta `D` → **Copiar reporte**). Detalle en [docs/DEBUGGING.md](docs/DEBUGGING.md).
- **Cambios grandes:** abre primero un issue para conversarlo, así no trabajas en algo que
  no va a entrar.
- **Fallas de seguridad:** no abras un issue público; sigue [SECURITY.md](SECURITY.md).

## El CLA

La primera vez que mandes un pull request, un bot te pide firmar el
[Acuerdo de Licencia del Contribuidor](CLA.md) con un comentario. Es necesario para que
Taki pueda ofrecer, además de la AGPL, una licencia comercial ([LICENSING.md](LICENSING.md)).
Sin la firma no se puede unir tu cambio. Si el bot no reacciona, revisa que copiaste la frase exacta, o comenta `recheck`.

## Armar el entorno

```bash
bash scripts/bootstrap.sh     # instala lo necesario
bash scripts/dev.sh --demo    # servidor + web sin internet (modo demo)
```

La arquitectura está en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) y la wiki técnica en
[docs/README.md](docs/README.md).

## Reglas

Las reglas completas (dónde va cada cosa, estilo de código, pruebas, seguridad y git) están
en [AGENTS.md](AGENTS.md); valen igual para personas y agentes de IA. Lo más importante:

- **Código en inglés**; comentarios, logs y textos de la app en **español ecuatoriano con
  tuteo** («Pega el link», nunca «pegá»).
- Las reglas del juego van en `crates/taki-core`, siempre con test.
- Colores y tipografía solo desde `packages/design-tokens`.
- Un arreglo lleva un test que fallaba antes; algo que se ve en pantalla lleva su e2e.
- Commits en español con formato convencional: `feat: …`, `fix: …`, `docs: …`, `test: …`.

## Antes de mandar el pull request

```bash
bash scripts/check.sh
```

Tiene que pasar entero: formato, clippy, tests de Rust y JS, build, Doctor y e2e. Si
cambias algo que ve la gente, súmalo al [CHANGELOG](CHANGELOG.md) en «Sin publicar».

## Conducta

Participar en Taki es aceptar el [Código de conducta](CODE_OF_CONDUCT.md).
