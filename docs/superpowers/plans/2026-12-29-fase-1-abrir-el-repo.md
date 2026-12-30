# Fase 1 — Preparar el repo para abrirlo · plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar el repo `taki` listo para hacerse público con licencia AGPL-3.0, licencia comercial aparte y CLA, con las descargas en sus propios Releases.

**Architecture:** Cambios de texto, metadatos y workflows; nada de código de la app. La licencia cambia en un commit con todos sus metadatos; las reglas de contribución en otro; las descargas en otro. Los pasos que tocan GitHub fuera del repo (visibilidad, secretos, `taki-descargas`) son del dueño o con su confirmación.

**Tech Stack:** Git, GitHub Actions, `contributor-assistant/github-action`, `gitleaks`, Bun 1.3 (`Bun.YAML` para validar workflows), Cargo.

Spec: `docs/superpowers/specs/2026-12-29-landing-open-source-design.md` (Fase 1).

## Global Constraints

- Licencia del código: **AGPL-3.0-only** (SPDX `AGPL-3.0-only`), texto oficial de la FSF sin cambios, en `LICENSE`.
- Licencia comercial aparte, la vende el dueño.
- **`CONTACTO_TAKI` = `taki@de-ley.com`** (decisión del dueño): contacto público para licencias comerciales, seguridad y conducta. En cada paso, `CONTACTO_TAKI` se reemplaza por `taki@de-ley.com`. Ningún archivo usa otra dirección. El reenvío de ese correo (Cloudflare Email Routing) se configura en la Fase 3, antes de hacer público el repo.
- CLA obligatorio en los PR, con CLA Assistant; firmas en la rama `cla-signatures`.
- `robots.txt` deja pasar a todos los bots (decisión del dueño).
- Textos en español ecuatoriano con tuteo, nunca voseo. Commits en español (`feat:`, `docs:`, `chore:`), **sin línea `Co-Authored-By`**. Sin push ni tags.
- No commitear `marketing/` ni claves.
- Antes de cada commit con workflows: validar el YAML; al final de la fase, `bash scripts/check.sh` completo.
- Cualquier acción fuera del repo (visibilidad, secretos, otro repo) **solo con confirmación explícita del dueño en ese momento**.

---

### Task 1: Licencia AGPL-3.0 y metadatos

**Files:**
- Create: `LICENSE` (texto oficial AGPL-3.0)
- Create: `LICENSING.md`
- Delete: `LICENSE.md`, `NO-AI-TRAINING.md`
- Modify: `Cargo.toml:9`, `apps/desktop/src-tauri/Cargo.toml:6`, `package.json:4`
- Modify: `apps/manual/public/robots.txt`, `apps/wiki/public/robots.txt`

**Interfaces:**
- Produces: `LICENSE` y `LICENSING.md`, que enlazan las tareas 2 y 3.

- [ ] **Step 1: Comprobar el estado de partida (debe fallar)**

Run: `test -f LICENSE && grep -q "GNU AFFERO GENERAL PUBLIC LICENSE" LICENSE && echo OK || echo FALTA`
Expected: `FALTA`

- [ ] **Step 2: Bajar el texto oficial de la AGPL-3.0**

```bash
curl -fsSL https://www.gnu.org/licenses/agpl-3.0.txt -o LICENSE
head -3 LICENSE
```

Expected: la segunda línea contiene `GNU AFFERO GENERAL PUBLIC LICENSE` y la tercera `Version 3, 19 November 2007`.

- [ ] **Step 3: Escribir `LICENSING.md`** (con `CONTACTO_TAKI` reemplazado)

```markdown
# Licencias de Taki

Taki es **código abierto** con la licencia
[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

Copyright © 2026 Cristian Ronda.

## Qué puedes hacer con la AGPL

- **Usar Taki** en tu casa, en tu trabajo o donde quieras, gratis.
- **Leer, cambiar y compartir** el código.
- **Distribuir** tu versión, incluso cobrando por ella, **siempre que** publiques su
  código completo con la misma licencia AGPL-3.0 y conserves los avisos de autoría.
- Si ofreces una versión modificada de Taki **por la red** (como servicio en línea), tienes
  que dar su código a quienes la usen (sección 13 de la AGPL).

La AGPL no da garantías: Taki se entrega «tal cual».

## Licencia comercial

Si quieres usar Taki o parte de su código en un producto o servicio **sin publicar tu
código** con la AGPL (por ejemplo, en una app cerrada, un equipo de karaoke o un servicio
para bares), necesitas una **licencia comercial**. Escribe a **CONTACTO_TAKI** con el
asunto «Licencia comercial de Taki» y cuéntanos qué quieres hacer.

## Contribuciones

Para que Taki pueda ofrecer las dos licencias, cada contribución se acepta con el
[Acuerdo de Licencia del Contribuidor (CLA)](CLA.md). Cómo contribuir:
[CONTRIBUTING.md](CONTRIBUTING.md).

## Lo que no es nuestro

- Las herramientas que instala el Doctor (yt-dlp, ffmpeg, whisper.cpp, audio-separator y
  sus modelos) tienen sus propias licencias y autores.
- Las tipografías Inter y Space Grotesk usan la licencia SIL Open Font License 1.1.
- Las canciones que bajas no son de Taki: revisa [los términos](docs/legal/terminos.md).
- El nombre y el logo de Taki no se pueden usar para que otra versión parezca la oficial.
```

- [ ] **Step 4: Borrar la licencia anterior**

```bash
git rm -q LICENSE.md NO-AI-TRAINING.md
```

- [ ] **Step 5: Cambiar los metadatos**

`Cargo.toml` (línea 9, en `[workspace.package]`) y `apps/desktop/src-tauri/Cargo.toml` (línea 6):

```toml
license = "AGPL-3.0-only"
```

`package.json` (línea 4):

```json
  "license": "AGPL-3.0-only",
```

- [ ] **Step 6: Abrir `robots.txt` a todos**

Contenido completo de `apps/manual/public/robots.txt` y de `apps/wiki/public/robots.txt`:

```text
# Taki es código abierto (AGPL-3.0). Cualquier buscador o agente puede leer este sitio.
User-agent: *
Allow: /
```

- [ ] **Step 7: Verificar**

```bash
grep -q "GNU AFFERO GENERAL PUBLIC LICENSE" LICENSE && echo OK
cargo metadata --no-deps --format-version 1 | grep -o '"license":"[^"]*"' | sort -u
grep -c "Disallow" apps/manual/public/robots.txt apps/wiki/public/robots.txt
grep -c "CONTACTO_TAKI" LICENSING.md
```

Expected: `OK`; una sola línea `"license":"AGPL-3.0-only"`; `0` en los dos robots; `0` (el marcador ya se reemplazó).

- [ ] **Step 8: Commit**

```bash
git add LICENSE LICENSING.md Cargo.toml apps/desktop/src-tauri/Cargo.toml package.json apps/manual/public/robots.txt apps/wiki/public/robots.txt
git commit -m "chore: Taki pasa a código abierto con la licencia AGPL-3.0 y licencia comercial aparte"
```

---

### Task 2: Reglas para contribuir (CLA, guía, conducta, seguridad)

**Files:**
- Create: `CLA.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`
- Create: `.github/workflows/cla.yml`, `.github/pull_request_template.md`

**Interfaces:**
- Consumes: `LICENSE`, `LICENSING.md` (Task 1).
- Produces: `CONTRIBUTING.md` y `CLA.md`, que enlaza el README (Task 3). URL del CLA en el workflow: `https://github.com/CristianRonda/taki/blob/main/CLA.md`. Frase de firma: `He leído el CLA y lo acepto.`

- [ ] **Step 1: Escribir `CLA.md`**

```markdown
# Acuerdo de Licencia del Contribuidor (CLA) de Taki

Versión 1.0 · 2026-12-29

Gracias por querer mejorar Taki. Este acuerdo es entre **tú** (quien contribuye) y
**Cristian Ronda** (el titular de Taki). Lo firmas una sola vez, comentando en tu primer
pull request la frase que te pide el bot. Vale para todas tus contribuciones futuras.

## 1. Definiciones

- **Contribución:** cualquier código, documentación, diseño, traducción u otro material
  que envías a Taki (por pull request, issue, parche o de otra forma) para que se incluya.
- **Taki:** el proyecto que vive en `github.com/CristianRonda/taki`.

## 2. Sigues siendo el autor

Conservas los derechos de autor de tu contribución. Este acuerdo no te los quita: le da
permisos al titular de Taki.

## 3. Licencia de derechos de autor

Le das al titular de Taki una licencia **perpetua, mundial, no exclusiva, gratuita,
irrevocable y transferible** para usar, copiar, modificar, mostrar, distribuir y
sublicenciar tu contribución y sus obras derivadas, **con cualquier licencia**, incluida la
AGPL-3.0 y **licencias comerciales o cerradas**.

## 4. Licencia de patentes

Si tu contribución está cubierta por una patente tuya, le das al titular de Taki y a
quienes reciban Taki una licencia de patente perpetua, mundial, no exclusiva, gratuita e
irrevocable para hacer, usar, vender y distribuir tu contribución como parte de Taki. Si
demandas a alguien diciendo que Taki infringe una patente, esta licencia termina para ti.

## 5. Lo que garantizas

- La contribución es **tuya**, o tienes permiso para enviarla con este acuerdo.
- Si la hiciste en tu trabajo, tu empleador te autorizó o no tiene derechos sobre ella.
- Si incluye material de otros, lo indicas en el pull request con su licencia.
- No sabes de nada en la contribución que infrinja derechos de otras personas.

## 6. Sin otras obligaciones

El titular de Taki no está obligado a usar tu contribución. Tu contribución se entrega «tal
cual», sin garantías, salvo las del punto 5.

## 7. Ley aplicable

Este acuerdo se rige por las leyes de la República del Ecuador.

Para firmarlo, comenta en tu pull request:

> He leído el CLA y lo acepto.
```

- [ ] **Step 2: Escribir `CONTRIBUTING.md`**

````markdown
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
Sin la firma no se puede unir tu cambio.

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
````

- [ ] **Step 3: Bajar el Código de conducta (Contributor Covenant 2.1) y poner el contacto**

```bash
curl -fsSL https://www.contributor-covenant.org/es/version/2/1/code_of_conduct/code_of_conduct.md -o CODE_OF_CONDUCT.md \
  || curl -fsSL https://www.contributor-covenant.org/version/2/1/code_of_conduct/code_of_conduct.md -o CODE_OF_CONDUCT.md
grep -n -E "\[(INSERT|INSERTAR)" CODE_OF_CONDUCT.md
```

Reemplazar el marcador del método de contacto que muestra el `grep` por `CONTACTO_TAKI`
(con el Edit tool, ya con la dirección real), y verificar:

```bash
grep -c -E "\[(INSERT|INSERTAR)" CODE_OF_CONDUCT.md
```

Expected: `0`. Si falló la URL en español, queda la versión oficial en inglés.

- [ ] **Step 4: Escribir `SECURITY.md`**

```markdown
# Seguridad

Si encuentras una falla de seguridad en Taki, **no abras un issue público**.

## Cómo reportarla

1. Usa **«Report a vulnerability»** en la pestaña **Security** del repo (reporte privado de
   GitHub), o escribe a **CONTACTO_TAKI** con el asunto «Seguridad de Taki».
2. Cuenta qué encontraste, cómo reproducirlo y qué versión de Taki usas.

Te respondemos en un plazo de 7 días. Cuando esté arreglado, te damos crédito en el
CHANGELOG si quieres.

## Qué nos importa

Taki corre como servidor en la red de la casa. Nos interesan sobre todo:

- saltarse la revisión de `Host` y `Origin` (`crates/taki-server/src/guard.rs`);
- leer o escribir archivos fuera de la carpeta de datos de Taki;
- ejecutar comandos a través de los instaladores del Doctor o de yt-dlp;
- que se filtren claves (Groq, PostHog) o datos personales en los logs o en la telemetría.

## Versiones con soporte

Solo la última versión publicada en los
[Releases](https://github.com/CristianRonda/taki/releases/latest).
```

- [ ] **Step 5: Workflow del CLA** — `.github/workflows/cla.yml`

```yaml
name: CLA

# Pide firmar el CLA (CLA.md) en cada pull request. Las firmas se guardan en la rama
# cla-signatures de este repo. Usa pull_request_target para poder comentar también en
# PRs de forks; no hace checkout del código del PR, así que no ejecuta código ajeno.

on:
  issue_comment:
    types: [created]
  pull_request_target:
    types: [opened, closed, synchronize]

permissions:
  actions: write
  contents: write
  pull-requests: write
  statuses: write

jobs:
  cla:
    runs-on: ubuntu-latest
    if: github.event_name == 'pull_request_target' || github.event.comment.body == 'recheck' || github.event.comment.body == 'He leído el CLA y lo acepto.'
    steps:
      - uses: contributor-assistant/github-action@v2.6.1
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        with:
          path-to-signatures: signatures/version1/cla.json
          path-to-document: https://github.com/CristianRonda/taki/blob/main/CLA.md
          branch: cla-signatures
          allowlist: CristianRonda,dependabot[bot],github-actions[bot]
          custom-pr-sign-comment: He leído el CLA y lo acepto.
          custom-notsigned-prcomment: >-
            ¡Gracias por tu pull request! Antes de unirlo necesitamos que firmes el
            [Acuerdo de Licencia del Contribuidor](https://github.com/CristianRonda/taki/blob/main/CLA.md).
            Para firmarlo, comenta exactamente la frase de abajo. Se firma una sola vez.
          custom-allsigned-prcomment: Todas las personas de este pull request firmaron el CLA. ¡Gracias!
          lock-pullrequest-aftermerge: false
```

- [ ] **Step 6: Plantilla de pull request** — `.github/pull_request_template.md`

```markdown
## Qué cambia

<!-- Cuéntalo en una o dos frases, para alguien que usa Taki. -->

## Cómo lo probé

- [ ] `bash scripts/check.sh` pasa entero
- [ ] Si se ve en pantalla: tiene su e2e y revisé las capturas
- [ ] Si lo nota la gente: está en el CHANGELOG, en «Sin publicar»

La primera vez, un bot te pide firmar el [CLA](../CLA.md) con un comentario.
```

- [ ] **Step 7: Validar**

```bash
bun -e 'const y = Bun.YAML.parse(await Bun.file(".github/workflows/cla.yml").text()); console.log(Object.keys(y.jobs), y.jobs.cla.steps[0].uses)'
grep -c "CONTACTO_TAKI" SECURITY.md CODE_OF_CONDUCT.md
```

Expected: `[ "cla" ] contributor-assistant/github-action@v2.6.1`; `0` en los dos.

- [ ] **Step 8: Commit**

```bash
git add CLA.md CONTRIBUTING.md CODE_OF_CONDUCT.md SECURITY.md .github/workflows/cla.yml .github/pull_request_template.md
git commit -m "docs: guía para contribuir, CLA, código de conducta y cómo reportar fallas de seguridad"
```

---

### Task 3: README, reglas de agentes, wiki y CHANGELOG

**Files:**
- Modify: `README.md:15`, `README.md:278`, `README.md:298-300`, `README.md:321-327`
- Modify: `AGENTS.md:6-9`, `CLAUDE.md:15`, `docs/README.md:52-56`
- Modify: `CHANGELOG.md` (bajo `## [Sin publicar]`)

**Interfaces:**
- Consumes: `LICENSE`, `LICENSING.md`, `CLA.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`.

- [ ] **Step 1: Comprobar qué falta (debe listar archivos)**

```bash
git grep -n -e "NO-AI-TRAINING" -e "LICENSE\.md" -e "derechos reservados" -e "licencia-privada" -- ':!CHANGELOG.md' ':!docs/superpowers'
```

Expected: líneas en `README.md`, `AGENTS.md`, `CLAUDE.md` y `docs/README.md`.

- [ ] **Step 2: Insignia del README (línea 15)** — reemplazar

```markdown
![Licencia](https://img.shields.io/badge/licencia-privada%20·%20sin%20entrenar%20IA-B892FF?style=flat-square)
```

por

```markdown
[![Licencia](https://img.shields.io/badge/licencia-AGPL--3.0-B892FF?style=flat-square)](LICENSING.md)
```

- [ ] **Step 3: Fila del mapa del README (línea 278)** — reemplazar la fila `` | `LICENSE.md` · `NO-AI-TRAINING.md` | … | `` por

```markdown
| `LICENSE` · `LICENSING.md` · `CLA.md` | Licencia AGPL-3.0, licencia comercial aparte y acuerdo para contribuir. |
```

- [ ] **Step 4: Enlaces de «Documentación» del README (líneas 298-300)** — reemplazar

```markdown
- [**Licencia**](LICENSE.md) · [**No al entrenamiento de IA**](NO-AI-TRAINING.md) ·
  [**Términos**](docs/legal/terminos.md) · [**Privacidad**](docs/legal/privacidad.md) ·
  [**Registro de uso**](docs/ANALYTICS.md)
```

por

```markdown
- [**Contribuir**](CONTRIBUTING.md) · [**Licencias**](LICENSING.md) ·
  [**Código de conducta**](CODE_OF_CONDUCT.md) · [**Seguridad**](SECURITY.md) ·
  [**Términos**](docs/legal/terminos.md) · [**Privacidad**](docs/legal/privacidad.md) ·
  [**Registro de uso**](docs/ANALYTICS.md)
```

- [ ] **Step 5: Sección «Licencia» del README (líneas 321-327)** — reemplazar el párrafo bajo `## Licencia` (hasta antes de su `<p align="right">`) por

```markdown
Taki es **código abierto** con la licencia [AGPL-3.0](LICENSE): puedes usarlo, cambiarlo y
compartirlo, siempre que tu versión también publique su código con la AGPL. Para usarlo en
un producto cerrado hay una **licencia comercial**: detalle en [LICENSING.md](LICENSING.md).
Para contribuir, mira [CONTRIBUTING.md](CONTRIBUTING.md). Las herramientas de terceros que
usa Taki mantienen sus propias licencias.
```

- [ ] **Step 6: `AGENTS.md` (líneas 6-9)** — reemplazar el bloque `> **Licencia.** …` por

```markdown
> **Licencia.** Taki es código abierto con la licencia AGPL-3.0 ([LICENSE](LICENSE)) y una
> licencia comercial aparte ([LICENSING.md](LICENSING.md)). Por eso cada contribución pasa
> por el CLA ([CLA.md](CLA.md)): no metas código copiado de otros proyectos salvo que su
> licencia sea compatible con la AGPL-3.0 **y** con la licencia comercial (MIT, BSD,
> Apache-2.0 o ISC), y anota de dónde viene.
```

- [ ] **Step 7: `CLAUDE.md` (línea 15)** — reemplazar

```markdown
- Prohibido usar el repo para entrenar IA ([LICENSE.md](LICENSE.md), [NO-AI-TRAINING.md](NO-AI-TRAINING.md)).
```

por

```markdown
- Licencia AGPL-3.0 + comercial ([LICENSING.md](LICENSING.md)): no copies código de licencias incompatibles (GPL, AGPL de otros, sin licencia).
```

- [ ] **Step 8: `docs/README.md` (bajo `## Licencia`, líneas 52-56)** — reemplazar el párrafo por

```markdown
Taki es código abierto con la licencia AGPL-3.0 y una licencia comercial aparte
([LICENSING.md](../LICENSING.md)). Para contribuir: [CONTRIBUTING.md](../CONTRIBUTING.md).
Los agentes de IA que trabajan en el repo siguen [AGENTS.md](../AGENTS.md).
```

- [ ] **Step 9: CHANGELOG** — bajo `## [Sin publicar]` agregar

```markdown
### Nuevo

- **Taki es de código abierto.** El código se publica con la licencia AGPL-3.0: puedes
  usarlo, cambiarlo y compartirlo. Para usarlo en un producto cerrado hay una licencia
  comercial ([LICENSING.md](LICENSING.md)). Para contribuir, mira
  [CONTRIBUTING.md](CONTRIBUTING.md).
```

- [ ] **Step 10: Verificar**

```bash
bunx prettier --write README.md CHANGELOG.md AGENTS.md CLAUDE.md docs/README.md CONTRIBUTING.md LICENSING.md CLA.md SECURITY.md
git grep -n -e "NO-AI-TRAINING" -e "LICENSE\.md" -e "derechos reservados" -e "licencia-privada" -- ':!CHANGELOG.md' ':!docs/superpowers'
bun run wiki:build
```

Expected: el `git grep` no imprime nada; la wiki compila (`docs/README.md` es su portada).

- [ ] **Step 11: Commit**

```bash
git add README.md AGENTS.md CLAUDE.md docs/README.md CHANGELOG.md CONTRIBUTING.md LICENSING.md CLA.md SECURITY.md
git commit -m "docs: el README, la wiki y las reglas de agentes hablan de la licencia AGPL-3.0"
```

---

### Task 4: Las descargas pasan a los Releases del repo `taki`

**Files:**
- Modify: `.github/workflows/release.yml:107-174` (job `publish` → `notes`)
- Modify: `README.md:33`, `docs/INSTALACION.md:19`, `apps/manual/src/content/docs/empezar/instalar.md:14`

**Interfaces:**
- Produces: cada Release de `CristianRonda/taki` trae la tabla de descargas, los cambios del CHANGELOG y `SHA256SUMS.txt`. La Fase 2 lee `releases/latest` de este repo, incluido el asset `SHA256SUMS.txt`.

- [ ] **Step 1: Comprobar el estado de partida**

```bash
git grep -l "taki-descargas" -- ':!docs/superpowers' ':!CHANGELOG.md'
```

Expected: `.github/workflows/release.yml`, `README.md`, `apps/manual/src/content/docs/empezar/instalar.md`, `docs/INSTALACION.md`.

- [ ] **Step 2: Reemplazar el job `publish` por `notes`**

En `.github/workflows/release.yml`, borrar desde el comentario
`# Publica los instaladores en el repo público CristianRonda/taki-descargas` hasta el final
del archivo y poner:

```yaml
  # Completa el Release de este repo: la tabla de descargas, los cambios de la versión
  # (del CHANGELOG) y SHA256SUMS.txt para comprobar los instaladores.
  notes:
    needs: build
    runs-on: ubuntu-latest
    env:
      TAG: ${{ inputs.tag || github.ref_name }}
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ inputs.tag || github.ref }}
      - name: Bajar los instaladores y calcular sus SHA-256
        run: |
          mkdir dl
          gh release download "$TAG" -R "$GITHUB_REPOSITORY" -D dl -p '*.dmg' -p '*.exe' -p '*.deb' -p '*.AppImage'
          (cd dl && sha256sum * > SHA256SUMS.txt)
      - name: Notas de la versión (del CHANGELOG)
        run: |
          shopt -s nullglob
          V="${TAG#v}"
          awk -v v="$V" '$0 ~ "^## \\[?"v"\\]?" {on=1; next} on && /^## / {exit} on && /^\[/ {exit} on {print}' CHANGELOG.md > changes.md
          B="https://github.com/$GITHUB_REPOSITORY"
          {
            echo "## Descargar"
            echo
            echo "| Tu compu | Instalador |"
            echo "| --- | --- |"
            for f in dl/*.dmg; do echo "| Mac (Apple Silicon e Intel) | [\`$(basename "$f")\`]($B/releases/download/$TAG/$(basename "$f")) |"; done
            for f in dl/*.exe; do echo "| Windows 10 u 11 | [\`$(basename "$f")\`]($B/releases/download/$TAG/$(basename "$f")) |"; done
            for f in dl/*.deb; do echo "| Linux (Ubuntu, Debian) | [\`$(basename "$f")\`]($B/releases/download/$TAG/$(basename "$f")) |"; done
            for f in dl/*.AppImage; do echo "| Linux (cualquiera) | [\`$(basename "$f")\`]($B/releases/download/$TAG/$(basename "$f")) |"; done
            echo
            echo "Cómo instalarlo, con los avisos de cada sistema (la app todavía no está firmada): [guía de instalación]($B/blob/$TAG/docs/INSTALACION.md)."
            echo
            cat changes.md
            echo
            echo "---"
            echo
            echo "<details><summary>Comprobar las descargas (SHA-256)</summary>"
            echo
            echo '```text'
            cat dl/SHA256SUMS.txt
            echo '```'
            echo
            echo "</details>"
          } > notes.md
      - name: Subir SHA256SUMS.txt y las notas al Release
        run: |
          gh release upload "$TAG" -R "$GITHUB_REPOSITORY" dl/SHA256SUMS.txt --clobber
          gh release edit "$TAG" -R "$GITHUB_REPOSITORY" --notes-file notes.md --latest
```

- [ ] **Step 3: Cambiar los enlaces de descarga**

```bash
sed -i '' 's#github.com/CristianRonda/taki-descargas/releases/latest#github.com/CristianRonda/taki/releases/latest#g' \
  README.md docs/INSTALACION.md apps/manual/src/content/docs/empezar/instalar.md
```

- [ ] **Step 4: Verificar**

```bash
git grep -l "taki-descargas" -- ':!docs/superpowers' ':!CHANGELOG.md'
bun -e 'const y = Bun.YAML.parse(await Bun.file(".github/workflows/release.yml").text()); console.log(Object.keys(y.jobs))'
bun run manual:build
```

Expected: el `git grep` no imprime nada; `[ "build", "notes" ]`; el manual compila.

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/release.yml README.md docs/INSTALACION.md apps/manual/src/content/docs/empezar/instalar.md
git commit -m "chore: las descargas salen de los Releases del propio repo de Taki"
```

---

### Task 5: Revisar el historial antes de abrirlo

**Files:**
- Modify: `.gitignore`
- Untrack: `apps/web/tsconfig.tsbuildinfo`

**Interfaces:**
- Produces: un informe para el dueño (secretos y archivos sensibles en el historial, o ninguno).

- [ ] **Step 1: Dejar de seguir `tsconfig.tsbuildinfo`** (AGENTS.md dice que no se commitea, pero está en el repo)

```bash
git rm --cached -q apps/web/tsconfig.tsbuildinfo
printf '\n# Caché de tsc: cambia en cada build.\napps/web/tsconfig.tsbuildinfo\n' >> .gitignore
git status --short apps/web/tsconfig.tsbuildinfo .gitignore
```

Expected: `D  apps/web/tsconfig.tsbuildinfo` y ` M .gitignore`.

- [ ] **Step 2: Instalar gitleaks y revisar todo el historial**

```bash
brew install gitleaks
gitleaks git --log-opts="--all" --redact --report-format json --report-path /private/tmp/claude-501/s/696756809908/scratchpad/gitleaks.json -v . ; echo "salida: $?"
```

Expected: `salida: 0` («no leaks found»). Con `salida: 1`, leer el informe (los valores van
tapados por `--redact`) y anotar archivo, commit y tipo de cada hallazgo.

- [ ] **Step 3: Archivos sensibles commiteados alguna vez**

```bash
git log --all --diff-filter=A --name-only --format= | sort -u | grep -E '(^|/)\.env($|\.)|\.pem$|\.key$|\.p12$|\.mobileprovision$|^marketing/|(^|/)\.data/|install-id|\.sqlite$|\.db$'
```

Expected: no imprime nada.

- [ ] **Step 4: Correos de otras personas en pruebas y fixtures**

```bash
git grep -n -I -E '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -- ':!*.lock' | grep -v -E 'noreply|example\.|@taki/|@astrojs|@fontsource|@types|@playwright|@tauri-apps|@react|@vitejs'
```

Expected: solo la dirección pública del dueño (en `docs/legal/`) o direcciones de prueba
ficticias. Cualquier correo real de otra persona se anota para el dueño.

- [ ] **Step 5: Decidir con el dueño**

- Si los pasos 2 a 4 salen limpios: seguir.
- Si aparece algo: **parar** y contárselo al dueño con archivo, commit y tipo. Lo primero
  es rotar la clave (sirve aunque luego se reescriba el historial). Reescribir el historial
  (`git filter-repo`) lo decide el dueño; no se hace sin su confirmación.

- [ ] **Step 6: Commit**

```bash
git add .gitignore
git commit -m "chore: tsconfig.tsbuildinfo deja de estar en el repo"
```

---

### Task 6: Verificación completa de la fase

- [ ] **Step 1:** `bash scripts/check.sh` — Expected: verde de punta a punta.
- [ ] **Step 2:** Nada de la licencia anterior:

```bash
git grep -n -i -e "NO-AI-TRAINING" -e "LicenseRef-Taki" -e "taki-descargas" -e "derechos reservados" -e "CONTACTO_TAKI" -- ':!CHANGELOG.md' ':!docs/superpowers'
```

Expected: no imprime nada.

- [ ] **Step 3:** `git status --short` — Expected: solo `?? marketing/`. Si `check.sh`
  regeneró tipos en `packages/protocol/src/generated`, commitearlos con
  `chore: tipos del protocolo regenerados`.

---

### Task 7: Pasos fuera del repo (dueño, o con su confirmación en ese momento)

Ninguno se hace sin que el dueño diga «sí» a ese paso concreto; antes se le muestra el comando.

- [ ] **Step 1: Subir los commits** (cuando el dueño lo pida): `git push origin main`
- [ ] **Step 2: Hacer público el repo**

```bash
gh repo edit CristianRonda/taki --visibility public --accept-visibility-change-consequences
```

- [ ] **Step 3: Activar el reporte privado de vulnerabilidades** (lo enlaza `SECURITY.md`)

```bash
gh api -X PUT repos/CristianRonda/taki/private-vulnerability-reporting
```

- [ ] **Step 4: Borrar el secreto que ya no se usa**

```bash
gh secret delete PUBLIC_RELEASES_TOKEN -R CristianRonda/taki
```

El dueño revoca también el token en GitHub → Settings → Developer settings → Fine-grained tokens.

- [ ] **Step 5: Completar el Release actual** para que `releases/latest` sirva desde el primer día

```bash
gh release list -R CristianRonda/taki --limit 5
gh workflow run release.yml -R CristianRonda/taki -f tag=v0.2.8
```

- [ ] **Step 6: Archivar `taki-descargas`** — primero se sube este README a ese repo (commit en ese repo, con confirmación):

```markdown
# Taki — descargas (archivado)

Taki ahora es **código abierto** y sus descargas viven en el repo principal:

**→ [github.com/CristianRonda/taki/releases/latest](https://github.com/CristianRonda/taki/releases/latest)**

Las versiones anteriores siguen aquí abajo, en Releases, para no romper enlaces.
```

y luego:

```bash
gh repo archive CristianRonda/taki-descargas --yes
```

---

### Task 8: Actualizar la memoria del proyecto

**Files:**
- Modify: `/Users/cris/.claude/projects/-Users-cris-taki/memory/licencia-agentes.md`
- Modify: `/Users/cris/.claude/projects/-Users-cris-taki/memory/descargas-publicas.md`
- Modify: `/Users/cris/.claude/projects/-Users-cris-taki/memory/MEMORY.md`

- [ ] **Step 1:** Reescribir `licencia-agentes.md`: desde 2026-12-29 la licencia es AGPL-3.0-only + comercial + CLA (CLA Assistant, rama `cla-signatures`); se quitaron `NO-AI-TRAINING.md` y el bloqueo de bots; `AGENTS.md` sigue siendo la guía de agentes. **Why:** el dueño quiere que nadie lucre sin pagarle y poder vender licencias. **How to apply:** no aceptar código de licencias incompatibles con AGPL y comercial.
- [ ] **Step 2:** Reescribir `descargas-publicas.md`: las descargas son los Releases de `CristianRonda/taki` (job `notes` de `release.yml`); `taki-descargas` archivado.
- [ ] **Step 3:** Actualizar sus dos líneas en `MEMORY.md`.
