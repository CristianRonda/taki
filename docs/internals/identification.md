---
title: "Identificar la canción"
---

De un video de YouTube hay que sacar **artista y canción** (para buscar la letra y
el disco), y del catálogo, **disco, año, portada y género**. Nada de esto es
obligatorio: con un título mal adivinado la canción igual suena, solo sin letra o
sin portada. Pero de esto depende casi todo lo demás, así que cada regla tiene un
ejemplo real en sus tests.

## Artista y canción: `VideoMeta::artist_and_track`

En `taki-media/src/ytdlp.rs`. En orden:

1. **YouTube Music** trae `artist` y `track` en los metadatos de yt-dlp cuando el
   video es de un sello. Es lo más confiable. Del artista se queda el primero
   («Shakira, Bizarrap» → «Shakira»).
2. Si no, el título limpio (`strip_noise`) se parte en el primer separador:
   `" - "`, `" – "`, `" — "`, `" | "`. «Juanes - La Camisa Negra (Video Oficial)» →
   («Juanes», «La Camisa Negra»).
3. Un guion sin espacios («ARTISTA-Canción»), si los dos lados tienen texto.
4. Último recurso: el canal como artista (sin « - Topic» ni «VEVO») y el título
   limpio como canción.

### `strip_noise`: lo que no es el título

- Todo lo que va entre `()` o `[]`: «(Official Video)», «[Lyrics]», «(En Vivo)».
- Lo que va después de `//` («Canción // Sub. Español + Lyrics»).
- Desde la primera palabra de ruido: ` ft.`, ` feat.`, ` official`, ` video oficial`,
  ` audio oficial`, ` letra`, ` lyrics`, ` lyric video`, ` sub.`, ` subtitulad`,
  ` traducid`, ` traducción`.
- Signos sueltos al final («Canción +», «Canción -»).

Se usa también al buscar la letra y el disco, y al «Volver a analizar».

### Quiénes cantan: `credits`

Para saber si la canción tiene [varias voces](voices.md): el campo de artistas de
YouTube Music («Aventura, Don Omar») o el «ft.»/«feat.» del título.
`voices::credited_artists` parte en ` & `, ` y `, ` x `, `, `, ` feat. `, ` ft. `,
` featuring `, ` con ` y `; `, sin repetidos y con un máximo de 4 voces.

## Buscar en YouTube sin API key: `ytsearch.rs`

Cuando alguien escribe un nombre en vez de pegar un link, se busca con
`yt-dlp --flat-playlist -J "ytsearchN:…"` (~1 s, sin bajar nada) y cada resultado
recibe un puntaje (`ytsearch::score`):

| Regla | Puntos |
| --- | --- |
| Menos de 90 s o más de 8 min, en vivo ahora, *shorts* | fuera |
| «karaoke», «instrumental», «cover», «tutorial», «reacción», «8d», «sped up», «slowed», «nightcore», «mix», «enganchados», «full album», «acordes»… (salvo que lo hayas escrito tú) | fuera |
| Canal « - Topic» (el sello en YouTube Music) | +30 |
| VEVO, «(oficial)» o canal verificado | +20 |
| «official», «oficial» o «audio» en el título | +10 |
| «en vivo», «live», «concierto»… (si no lo buscaste) | −25 |
| «letra», «lyrics» | −5 |
| Palabras de la búsqueda (de más de 2 letras) que aparecen en el título o el canal | hasta +25 |
| Vistas | +2 × log₁₀(vistas) |

Se mide con «Cuenta Conmigo», «Bolero Falaz» y «La Flaca»: la versión oficial queda
primera o segunda. «Karaoke» queda fuera a propósito: Taki quita la voz solo, y una
versión karaoke no trae la voz para la guía ni para alinear la letra.

## Disco, año y portada: `catalog.rs`

### iTunes primero

Una consulta a `itunes.apple.com/search?entity=song` trae disco, fecha, género y
portada (se pide la de 600×600 cambiando `100x100bb` por `600x600bb` en la URL).
Se busca en la tienda de **EE. UU.** y, si ahí no aparece el disco original, en la
de **México**, que tiene más música latina.

`pick_itunes` se queda con los resultados del mismo artista y título (sin tildes,
sin paréntesis ni signos; basta con que uno contenga al otro) y los ordena así:

1. Que el disco **no** sea una recopilación, en vivo o de cuna: «greatest hits»,
   «grandes éxitos», «live», «en vivo», «lullaby», «karaoke», «best of»,
   «lo mejor», «colección», «anthology»…
2. Que no sea sencillo ni EP (` - Single`, ` - EP`).
3. La fecha más antigua.

Si solo hay recopilaciones, se usa el género pero no el disco, el año ni la
portada: serían de otra versión.

### MusicBrainz completa

`recording:"…" AND artist:"…"` con hasta 8 resultados; valen los de `score ≥ 80`.

- **Año**: el `first-release-date` más antiguo (las reediciones vienen después).
- **Disco** (`pick_release`): oficial, álbum sin tipos secundarios (sin
  recopilación, en vivo, remix), y el más antiguo. Si no hay álbum, un sencillo o EP.
- **Portada**: `coverartarchive.org/release/<id>/front-250`, solo si iTunes no trajo.
- **Géneros**: las etiquetas de la grabación y, tras esperar 1,1 s (MusicBrainz
  pide una consulta por segundo), los géneros y etiquetas del artista, ordenados por
  votos. Los 503 se reintentan dos veces, con 1,2 s y 2,4 s de espera.

Al juntar las dos fuentes, las etiquetas de MusicBrainz van **antes** que las de
iTunes («bachata» dice más que «Latin»), y el año es el menor de los dos.

## Género

Dos niveles, los dos en `taki-core/src/genre.rs`:

- **Tema visual** (`THEMES`: balada, andina, pop, rock, rap, urbano, salsa, cumbia,
  electrónica, ranchera, neón): cómo se ve la TV. `classify` recorre `KEYWORDS` **en
  orden** y gana el primero que coincide; por eso «rap rock» y «pop punk» van
  primero, en rock.
- **Género de la biblioteca** (`GenreDef`: Bachata, Pasillo, K-pop…, editables
  desde el admin): lo que la gente reconoce. `classify_genre` busca en las
  etiquetas la palabra clave **más larga** («pop latino» gana a «pop»); con empate,
  la etiqueta que vino primero. Cada género apunta a un tema visual.

Las etiquetas se comparan sin tildes y en minúsculas (`fold`), y como **palabras
enteras** (`contains_word`): «rap» no coincide con «trapecio».

El orden de las etiquetas, que desempata: primero lo de YouTube (el género de
YouTube Music y las primeras 15 etiquetas del video), después las de MusicBrainz y
al final el género de iTunes.
