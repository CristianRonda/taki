---
title: "Logs y debugging"
---

## Para quien usa Taki

Si algo falla: abre **Debug** (en la TV aprieta `D`, o entra a
`http://<compu>:7777/debug` desde cualquier celular) y toca **Copiar reporte**.
Pégalo en el chat con el desarrollador. Si el navegador no deja copiar (pasa
en celulares por `http://`), aparece el texto para copiarlo a mano, o usa
**Descargar .md**.

Desde la consola también:

```bash
taki report        # (o: cargo run -p taki-server -- report)
```

## Qué trae el reporte

- Fecha, hora y zona horaria; versión, commit y si es build de desarrollo.
- Sistema: SO y versión, CPU (modelo, núcleos, uso), RAM, disco, idioma.
- Configuración: modo demo, puerto, link de los celulares, carpetas.
- Estado de la sala: fase, jugadores (conectados o no), cola con estados.
- Resultado del Doctor.
- Errores y avisos recientes, y las últimas N líneas de log de **todos**:
  servidor, Doctor, TV y celulares.
- Del navegador que copió: user agent, idioma, pantalla, red, etc., y sus
  propios logs (por si no llegaron al servidor).

## Dónde se escriben los logs

| Origen | Cómo llega | Dónde se ve |
| --- | --- | --- |
| Servidor, Doctor, descargas | `tracing` | consola, archivo JSON diario, `/debug` |
| TV y celulares | `POST /api/logs` (en lotes; `sendBeacon` al cerrar) | `/debug` con origen `tv`/`phone`, archivo |
| Errores sin manejar en la web | `window.onerror`, `unhandledrejection`, `ErrorBoundary` | igual, con stack y datos del dispositivo |
| Panic de Rust | hook de panic | log + `logs/crash-*.txt` con backtrace |

Archivo: `<datos>/logs/taki.log.AAAA-MM-DD`, una línea JSON por evento, se
guardan 14 días. Más detalle en consola: `TAKI_LOG=debug`.

## Para desarrollar

- En Rust: `tracing::info!(campo = %valor, "mensaje en español")`. Los campos
  aparecen en `/debug` y en el reporte. Errores con `error = %format!("{e:#}")`
  para tener toda la cadena de causas.
- En la web: `log("warn", "mensaje", { contexto })` de `src/lib/logger.ts`.
- La pantalla `/debug` filtra por nivel, origen y texto, y recibe en vivo por SSE
  (`/api/logs/stream`).
