# Clips de la landing

Los clips de `public/clips/` son la app real de Taki en **modo demo**: canciones
inventadas, sin internet y sin personajes (se esconden al grabar, porque van a cambiar).

| Clip         | Qué muestra                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------- |
| `tv-welcome` | La TV al abrir la sala, con el QR.                                                            |
| `phone-join` | Entrar desde el celular escribiendo el nombre.                                                |
| `phone-add`  | Pegar un link de YouTube y agregarlo a la cola (el modo demo lo acepta sin salir a internet). |
| `tv-sing`    | La TV cantando: la letra pintándose y el puntaje subiendo.                                    |

Cada uno sale en `.webm` (VP9), `.mp4` (H.264) y `.avif` (póster), de 600 KB o menos.

## Volver a grabarlos

```bash
bun run --cwd apps/web build        # la web compilada, si cambió algo
cd apps/site
node scripts/clips.mjs              # arranca su propio servidor (puerto 7811) y deja los crudos en scripts/takes/
bash scripts/encode-clips.sh        # recorta, comprime y escribe public/clips/
```

- `clips.mjs` apaga el servidor al terminar, también si falla. `scripts/takes/` no se commitea.
- Los cortes y el CRF de cada clip están en la tabla del inicio de `encode-clips.sh`; si un video
  pasa de 600 KB, el script falla y ahí se sube el CRF.
- En `tv-sing` el celular de Ana usa un micrófono de mentira que sigue la melodía de la canción:
  así el puntaje sube de verdad sin que nadie cante.
- Si cambian las medidas, actualiza `src/lib/clips.ts` (sácalas con `ffprobe`).

# Música de la landing

`public/audio/taki-loop.opus` y `.m4a` son un loop original de 71 s (108 BPM, charango, quena,
colchón, bajo y batería suave), hecho entero con código, sin muestras de otras canciones.
`beats.json` trae los golpes y los compases para que la página lata con la música.

```bash
python3 apps/site/scripts/music.py --final          # escribe public/audio/ (determinista)
python3 apps/site/scripts/music.py --sketch all     # los bocetos, en scripts/takes/
python3 apps/site/scripts/music.py --check apps/site/scripts/takes/taki-loop.wav --bpm 108
```

- Necesita `numpy`, `scipy` y `ffmpeg` (con `libopus`). Queda a unos -20 LUFS y con picos de -3 dBFS o menos: es fondo.
- El loop no tiene costura: todo se escribe en buffers circulares del largo exacto de la pista.
- Cada archivo de audio tiene un tope de 1 MB (`scripts/check-site-budget.ts`).
