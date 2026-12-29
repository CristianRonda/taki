---
title: "El audio"
---

Tres cosas salen del audio de YouTube: la **pista sin voz** (lo que suena al
cantar), la **voz sola** (para la guía de voz, la melodía y alinear la letra) y la
**melodía de referencia** (para el puntaje).

## Separación con IA: `separate.rs`

Taki llama a [`audio-separator`](https://github.com/nomadkaraoke/python-audio-separator)
(Python, los modelos de Ultimate Vocal Remover) con el modelo **Mel-Band RoFormer**
(`vocals_mel_band_roformer.ckpt`). Es un transformer que trabaja sobre el
espectrograma en bandas de la escala Mel. Hoy es de lo mejor que hay para sacar la
voz: deja la instrumental casi sin rastro de voz y la voz casi sin instrumentos.

```text
audio-separator <id>.m4a
  --model_filename vocals_mel_band_roformer.ckpt --model_file_dir bin/separator/models
  --output_dir <temporal> --output_format WAV
  --use_autocast        # fp16: casi el doble de rápido, no se oye (~65 dB)
  --custom_output_names {"Vocals":"voz","Instrumental":"musica","Other":"musica"}
```

- **Lo instala el Doctor** (`scripts/install/install-separator.sh`): instala
  [`uv`](https://docs.astral.sh/uv/) si falta, un Python 3.11 propio,
  `audio-separator[cpu]` (o `[gpu]` en Linux con NVIDIA), baja el modelo y anota su nombre en
  `bin/separator/model.txt`. Con `TAKI_SEPARATOR_MODEL` se puede probar otro.
- **De a una**: un `tokio::sync::Semaphore` de 1 permiso. Dos separaciones juntas
  tardan más que en fila y dejan a la compu sin memoria.
- **Prioridad**: siempre baja (`tools::heavy`): `taskpolicy -b` en macOS (menos
  CPU, disco y GPU cuando hay otra cosa), `nice -n 10` en Linux y «por debajo de lo
  normal» en Windows. Lo mismo para Whisper, ffmpeg y el reconocimiento de voces.
  Medido en una Mac M5: la separación deja la GPU al 100 % ~55 s por canción, Whisper
  al 95 % ~25 s, y pide ~6,4 GB de memoria. Con la compu libre tarda lo mismo con
  prioridad baja (69 s contra 67 s); con otra app usando la GPU, esa app se frena 37 %
  en vez de 54 %. Bajar `mdxc_overlap` o `mdxc_batch_size` no ayuda: el modelo ya
  viene con `num_overlap: 1`, y forzarlos lo hace más lento.
- **Límite**: 15 minutos (una canción de 4 min tarda 1–2 min). Más que eso es que
  algo se colgó y se mata el proceso.
- **Guardar**: los WAV de 3 minutos pesan ~30 MB cada uno. ffmpeg los pasa a AAC:
  la instrumental a **128 kbps estéreo** (más que el audio de YouTube, ~130 kbps, no
  se oye) y la voz a **64 kbps mono** (solo se usa para analizar y la guía). Se
  escribe a `.part.m4a` y se renombra: quien esté leyendo el archivo sigue con el
  viejo.

### Compactar: `needs_compact` / `compact`

Las pistas que se guardaron antes a 192 kbps se vuelven a guardar con la calidad
justa si pesan más de **1,3 ×** lo esperado (`bytes × 8 / 1000 / duración`). Solo se
reemplaza si el archivo nuevo es más chico. Pasa una vez al arrancar
(`AppState::spawn_compact_library`), salvo con las canciones que están en la cola.

## El filtro rápido: `instrumental.rs`

Sin la separación instalada (o si falla), ffmpeg hace un truco viejo: la voz casi
siempre está **al centro** (igual en los dos canales), así que restar un canal del
otro la apaga.

```text
[0:a]asplit=2[a][b];
[a]pan=mono|c0=0.5*c0+0.5*c1, lowpass=f=140, lowpass=f=140 [low];   ← graves de la mezcla
[b]pan=mono|c0=c0-c1, highpass=f=140, highpass=f=140,
   lowpass=f=11000, volume=1.3 [side];                               ← lo que no está al centro
[low][side]amix=inputs=2:normalize=0, pan=stereo|c0=c0|c1=c0, alimiter=limit=0.95
```

Lo que aprendimos al afinarlo:

- La resta va **igual a los dos parlantes**. Antes iba invertida en uno (L−R y R−L):
  sonaba hueco, «fuera de fase», y en un parlante mono se anulaba todo.
- El bajo y el bombo **también van al centro** y la resta se los come: los graves
  (< 140 Hz) se toman de la mezcla original, donde casi no hay voz.
- Se corta arriba de 11 kHz, donde quedan las eses y el soplido de la voz.

Sigue sonando robótico y deja la voz de fondo en muchas mezclas. Por eso, con la
IA instalada, la canción espera a la separación.

## La melodía de referencia: YIN

`melody.rs` saca **una nota cada 100 ms** (`FRAME_MS`) en *cents* MIDI (nota × 100;
6900 = La 440 Hz). Es lo que la persona tiene que cantar.

### De dónde

| Fuente | Filtro de ffmpeg | Archivo |
| --- | --- | --- |
| La voz separada (si existe) | `highpass=f=70`: solo el retumbe | `<id>.vocals.melody2.json` |
| La mezcla | centro (L+R), `highpass` 180 Hz × 2 y `lowpass` 1400 Hz × 2: queda sobre todo la banda de la voz | `<id>.melody2.json` |

ffmpeg decodifica a mono, 16 kHz, `f32le` por la salida estándar, y Rust lee los
números.

### El algoritmo

[YIN](http://audition.ens.fr/adc/pdf/2002_JASA_YIN.pdf), de Cheveigné y Kawahara
(2002), busca el período de la señal: cuánto hay que correrla para que se parezca a
sí misma. Por cada ventana de 1024 muestras (64 ms), cada 100 ms:

1. **Silencio**: si el RMS de la ventana es menos de **0,35 ×** el RMS de toda la
   canción, no hay nota.
2. **Diferencia** para cada desfase τ entre 16 kHz / 900 Hz y 16 kHz / 90 Hz
   (el rango de la voz):
   d(τ) = Σ (xⱼ − xⱼ₊τ)².
3. **Diferencia normalizada acumulada**: d′(τ) = d(τ) · τ / Σₖ≤τ d(k). Sin esto, τ = 0
   siempre gana.
4. El **primer valle bajo 0,15** (`YIN_THRESHOLD`), siguiendo la bajada hasta su
   mínimo. Si ninguno baja tanto (música mezclada), el mínimo global si está bajo
   **0,35** (`YIN_FALLBACK`): la voz casi nunca sale limpia en una canción.
5. **Interpolación parabólica** entre los tres puntos del valle, para afinar más que
   una muestra.
6. Hz → cents: `6900 + 1200 · log₂(hz / 440)`.

### Suavizar

- **Mediana de 5** (solo entre notas a menos de 700 cents): la guía no salta con
  cada vibrato.
- Notas **sueltas** de un solo cuadro se borran (suelen ser errores).
- Un **salto de octava aislado** (más de 900 cents contra los dos vecinos) se cambia
  por el vecino.

En modo demo no hay audio de verdad: `demo_track` arma la melodía exacta desde las
notas de la canción demo.

La misma melodía de la voz sirve para otra cosa: dónde **arranca a cantar** después
de un silencio. Con eso se [alinea la letra](lyrics-sync.md).
