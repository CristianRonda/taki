# Seguridad

Si encuentras una falla de seguridad en Taki, **no abras un issue público**.

## Cómo reportarla

1. Usa **«Report a vulnerability»** en la pestaña **Security** del repo (reporte privado de
   GitHub), o escribe a **taki@de-ley.com** con el asunto «Seguridad de Taki».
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
