---
title: "Instalar Taki"
---

Taki es un karaoke para la casa: lo instalas **solo en la compu** que va conectada a la
TV. Los celulares de quienes cantan no instalan nada: entran escaneando un QR.

## Antes de empezar

- **Una compu** con macOS, Windows 10/11 o Linux (Ubuntu, Debian u otra de 64 bits).
- **1 GB libre** en el disco (cada canción ocupa unos 5 MB; con la IA para quitar la voz,
  unos 2 GB más).
- **La TV conectada a la compu**, por cable HDMI o por AirPlay.
- **La compu y los celulares en el mismo WiFi.**
- **Internet** solo para bajar canciones, letras y portadas.

## 1. Baja el instalador

Entra a la [página de descargas de Taki](https://github.com/CristianRonda/taki-descargas/releases/latest)
y, en **Assets**, baja el archivo de tu sistema:

| Tu compu                         | Baja                        |
| -------------------------------- | --------------------------- |
| Mac (con chip Apple o Intel)     | `Taki_X.Y.Z_universal.dmg`  |
| Windows 10 u 11                  | `Taki_X.Y.Z_x64-setup.exe`  |
| Linux con Ubuntu o Debian        | `Taki_X.Y.Z_amd64.deb`      |
| Otro Linux (Fedora, Arch, Mint…) | `Taki_X.Y.Z_amd64.AppImage` |

`X.Y.Z` es la versión (por ejemplo, `0.2.2`). Los demás archivos de la página no hacen
falta.

## 2. Instálalo

### Mac

1. Abre el `.dmg` y arrastra **Taki** a la carpeta **Aplicaciones**.
2. La primera vez, en Aplicaciones haz **clic derecho sobre Taki → Abrir** y confirma
   con **Abrir**. Taki todavía no está firmado por Apple, por eso macOS pregunta; las
   siguientes veces se abre normal.
3. Si macOS dice que «está dañado» o no te deja abrirlo, ve a **Ajustes del Sistema →
   Privacidad y seguridad**, baja hasta el aviso de Taki y toca **Abrir igualmente**.
4. Cuando pregunte si Taki puede **aceptar conexiones entrantes**, toca **Permitir**: así
   entran los celulares.

### Windows

1. Abre el `*-setup.exe`.
2. Si aparece **«Windows protegió su PC»** (SmartScreen), toca **Más información →
   Ejecutar de todas formas**. Pasa porque Taki todavía no está firmado.
3. Sigue los pasos del instalador. Si a tu Windows le falta WebView2 (lo que usa Taki
   para mostrar la pantalla), el instalador lo baja solo.
4. Cuando el **Firewall de Windows** pregunte, marca **Redes privadas** y toca **Permitir
   acceso**: así entran los celulares.

### Linux

**Con el `.deb` (Ubuntu, Debian, Mint, Pop!\_OS):**

```bash
sudo apt install ./Taki_*_amd64.deb
```

Después ábrelo desde el menú de aplicaciones.

**Con el `.AppImage` (cualquier Linux):**

```bash
chmod +x Taki_*_amd64.AppImage
./Taki_*_amd64.AppImage
```

Si no abre en Ubuntu 22.04 o más nuevo, instala FUSE: `sudo apt install libfuse2`
(en Ubuntu 24.04: `libfuse2t64`).

Si usas un firewall (por ejemplo `ufw`), permite los puertos **7777** y **7443** en tu red de
la casa: `sudo ufw allow 7777/tcp && sudo ufw allow 7443/tcp`.

## 3. La primera vez: el Doctor

Al abrir Taki aparece el **Doctor** en la pantalla de la TV:

1. Lee y **acepta los términos de uso y la privacidad**. Sin aceptarlos no se instala nada
   ni se abre la sala.
2. Toca **Arreglar todo**. El Doctor instala lo que hace falta:
   - **yt-dlp** (para bajar las canciones) y **ffmpeg** (para quitar la voz): obligatorios.
   - **La IA para quitar la voz** (opcional, unos 2 GB): la pista sin voz suena mucho mejor.
   - **Whisper** (opcional): saca la letra del audio cuando no se encuentra en internet.
3. Espera a que todo quede en verde y toca **Abrir la sala**.

## 4. Entrar desde los celulares

1. Conecta el celular al **mismo WiFi** que la compu.
2. Escanea el **QR** de la TV con la cámara (en Android también sirve Google Lens).
3. Pon tu nombre, elige tu color y tu personaje, y entra.
4. Para el **puntaje de voz**, el celular usa el micrófono. La primera vez el navegador
   avisa que la conexión «no es privada» (Taki usa un certificado propio de tu casa):
   - **iPhone (Safari):** toca **Mostrar detalles → visitar este sitio web**.
   - **Android (Chrome):** toca **Avanzado → Continuar**.

   Luego permite el micrófono. Sin micrófono igual se puede cantar, solo que sin puntaje.

El primero que escanea el **QR del anfitrión** maneja la noche: la cola, los modos de juego y
los premios. El manual cuenta todo lo que se puede hacer.

## Actualizar

Baja el instalador de la versión nueva e instálalo encima. La biblioteca, las personas y
los ajustes se mantienen: viven en la carpeta de datos de Taki, no en la app.

## Desinstalar

- **Mac:** arrastra Taki de Aplicaciones a la papelera.
- **Windows:** Configuración → Aplicaciones → Taki → Desinstalar.
- **Linux:** `sudo apt remove taki` (o borra el `.AppImage`).

Esto no borra tu biblioteca. Si también quieres borrarla, borra la carpeta de datos de
Taki: en Mac `~/Library/Application Support/Taki`, en Windows `%APPDATA%\Taki` y en Linux
`~/.local/share/Taki`.

## Si algo no funciona

| Pasa esto                               | Prueba esto                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Los celulares no abren la página del QR | Que estén en el mismo WiFi (no en datos ni en la red de invitados) y que el firewall permita a Taki. |
| La canción no baja                      | Abre el Doctor y toca **Arreglar todo**: casi siempre es yt-dlp desactualizado.                      |
| La voz original se sigue oyendo         | Instala la IA para quitar la voz desde el Doctor.                                                    |
| No sale la letra                        | En el Doctor instala Whisper, o pon una clave de Groq.                                               |
| El micrófono no da puntaje              | Acepta el aviso de conexión «no privada» y permite el micrófono en el navegador.                     |
| Otra cosa                               | En la TV aprieta `D` → **Copiar reporte**, y mándalo con el botón **Opinar o reportar un error**.    |
