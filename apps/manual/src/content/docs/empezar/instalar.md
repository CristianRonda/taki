---
title: "Instalar Taki"
description: "Bajar el instalador de Mac, Windows o Linux, abrirlo la primera vez y actualizar o desinstalar."
sidebar: { order: 2 }
keywords: [instalar, descargar, bajar, dmg, exe, deb, appimage, mac, windows, linux, smartscreen, firewall, actualizar, desinstalar]
---

:::note[Dónde]
En **la compu** que va conectada a la TV. Los celulares no instalan nada: entran con el QR.
:::

## Baja el instalador

En la [página de descargas de Taki](https://github.com/CristianRonda/taki-descargas/releases/latest),
en **Assets**, baja el archivo de tu compu:

| Tu compu                         | Baja                        |
| -------------------------------- | --------------------------- |
| Mac (con chip Apple o Intel)     | `Taki_X.Y.Z_universal.dmg`  |
| Windows 10 u 11                  | `Taki_X.Y.Z_x64-setup.exe`  |
| Linux con Ubuntu o Debian        | `Taki_X.Y.Z_amd64.deb`      |
| Otro Linux (Fedora, Arch, Mint…) | `Taki_X.Y.Z_amd64.AppImage` |

`X.Y.Z` es la versión (por ejemplo, `0.2.2`).

## Mac

1. Abre el `.dmg` y arrastra **Taki** a **Aplicaciones**.
2. La primera vez, haz **clic derecho sobre Taki → Abrir** y confirma con **Abrir**. Taki
   todavía no está firmado por Apple, por eso macOS pregunta; después se abre normal.
3. Si macOS no te deja abrirlo, ve a **Ajustes del Sistema → Privacidad y seguridad** y
   toca **Abrir igualmente** junto al aviso de Taki.
4. Cuando pregunte si Taki puede **aceptar conexiones entrantes**, toca **Permitir**: así
   entran los celulares.

## Windows

1. Abre el `*-setup.exe`.
2. Si sale **«Windows protegió su PC»**, toca **Más información → Ejecutar de todas formas**.
3. Sigue los pasos. Si falta WebView2 (lo que usa Taki para mostrar la pantalla), el
   instalador lo baja solo.
4. Cuando el **Firewall de Windows** pregunte, marca **Redes privadas** y toca **Permitir
   acceso**.

## Linux

Con el `.deb` (Ubuntu, Debian, Mint): `sudo apt install ./Taki_*_amd64.deb` y ábrelo desde
el menú de aplicaciones.

Con el `.AppImage`: dale permiso de ejecutar (`chmod +x Taki_*_amd64.AppImage`) y ábrelo.
Si no abre en Ubuntu 22.04 o más nuevo, instala `libfuse2` (en 24.04, `libfuse2t64`).

Si usas un firewall, permite los puertos **7777** y **7443** en la red de tu casa.

## Al abrirlo

Aparece el Doctor. Acepta los **términos de uso y la privacidad** (sin aceptarlos no se
instala nada ni se abre la sala), toca **Arreglar todo** y espera a que quede en verde.
Sigue en [Abrir Taki y el Doctor](/empezar/abrir-taki/).

## Actualizar y desinstalar

**Actualizar:** baja el instalador de la versión nueva e instálalo encima. La biblioteca,
las personas y los ajustes se mantienen.

**Desinstalar:** en Mac, arrastra Taki a la papelera; en Windows, Configuración →
Aplicaciones → Taki → Desinstalar; en Linux, `sudo apt remove taki` o borra el `.AppImage`.
La biblioteca no se borra: está en la carpeta `Taki` de los datos de tu usuario
(`~/Library/Application Support/Taki`, `%APPDATA%\Taki` o `~/.local/share/Taki`).

## Preguntas frecuentes

**¿Por qué mi compu dice que Taki no es de confianza?** Porque todavía no está firmado
por Apple ni por Microsoft. Es normal en esta versión; se abre igual con los pasos de arriba.

**¿Tengo que instalar algo en los celulares?** No. Se entra escaneando el QR de la TV con
la cámara.

**¿Necesito internet?** Para bajar canciones nuevas, sus letras y portadas. Lo que ya está
en la biblioteca se canta sin internet.
