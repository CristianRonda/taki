//! Link → canción lista: metadatos, audio, letra y pista instrumental.
//! Cada paso queda en el log con su duración para saber dónde se trabó.

use crate::{
    catalog::{Catalog, Details},
    demo, instrumental,
    library::StoredSong,
    lyrics::{LrcLib, Lyrics},
    melody,
    separate::{self, Separator},
    tools::{self, Tool},
    transcribe::{self, LocalWhisper},
    ytdlp::YtDlp,
    Library, Paths,
};
use async_trait::async_trait;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use taki_core::score::RefTrack;
use taki_core::{PrepStage, Song};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Progress {
    pub stage: PrepStage,
    pub pct: u8,
}

#[derive(Debug, Clone, Default)]
pub struct Meta {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_s: u32,
    /// Lo que YouTube dice del género y el año (puede venir vacío).
    pub details: Details,
}

impl Meta {
    fn of(song: &Song) -> Self {
        Self {
            id: song.id.clone(),
            title: song.title.clone(),
            artist: song.artist.clone(),
            duration_s: song.duration_s,
            details: Details {
                labels: song.genre_label.iter().cloned().collect(),
                year: song.year,
                album: song.album.clone(),
                cover_url: None,
                artists: song.voices.clone(),
            },
        }
    }
}

/// De dónde salen las canciones: YouTube de verdad o el modo demo.
#[async_trait]
pub trait MediaSource: Send + Sync {
    fn name(&self) -> &'static str;
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta>;
    /// Título y artista al toque (sin duración ni género), para que la canción
    /// entre a la cola sin esperar a `metadata`. `None` si no hay forma rápida.
    async fn quick_metadata(&self, _id: &str) -> anyhow::Result<Option<Meta>> {
        Ok(None)
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf>;
    /// Letra sincronizada. `audio` sirve para sacarla con IA si no está publicada.
    async fn lyrics(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>>;
    /// Género y año cuando YouTube no los dice.
    async fn details(&self, _meta: &Meta) -> anyhow::Result<Details> {
        Ok(Details::default())
    }
    /// `None` si no se puede (por ejemplo, falta ffmpeg). No es un error grave.
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>>;
    /// Melodía de referencia para el puntaje de voz. `audio` es la voz sola
    /// si `src` es [`melody::Source::Vocals`].
    async fn melody(&self, id: &str, audio: &Path, src: melody::Source) -> anyhow::Result<Option<RefTrack>>;
    /// Portada: la del disco (`from`) o, si no hay, la miniatura del video.
    /// Queda en `dir` y devuelve su dirección (`/media/<id>.cover.jpg`).
    async fn cover(&self, _id: &str, _from: Option<&str>, _dir: &Path) -> anyhow::Result<Option<String>> {
        Ok(None)
    }
    /// Qué voz canta cada línea (con la voz separada). `None`: no está instalado.
    async fn detect_voices(&self, _vocals: &Path, _lines: &[taki_core::LyricLine], _voices: usize) -> anyhow::Result<Option<Vec<i8>>> {
        Ok(None)
    }
    /// Separación con IA: `(instrumental, voz)`. `None` si no está instalada.
    /// `background`: nadie la está esperando (va con prioridad baja).
    async fn separate(&self, _audio: &Path, _background: bool) -> anyhow::Result<Option<(PathBuf, PathBuf)>> {
        Ok(None)
    }
}

pub struct YoutubeSource {
    pub paths: Paths,
    pub lrclib: LrcLib,
    pub http: reqwest::Client,
    pub catalog: Catalog,
}

impl YoutubeSource {
    pub fn new(paths: Paths, http: reqwest::Client) -> Self {
        Self { paths, lrclib: LrcLib::new(http.clone()), catalog: Catalog::new(http.clone()), http }
    }
    fn ytdlp(&self) -> anyhow::Result<YtDlp> {
        let exe = tools::find(Tool::YtDlp, &self.paths.bin())
            .ok_or_else(|| anyhow::anyhow!("No encuentro yt-dlp. Ábrelo en el Doctor y toca «Instalar»."))?;
        Ok(YtDlp { exe })
    }
    fn ffmpeg(&self) -> Option<PathBuf> {
        tools::find(Tool::Ffmpeg, &self.paths.bin())
    }

    /// Plan B de la letra: Groq si hay key, si no whisper.cpp local.
    async fn lyrics_with_ai(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        if let Some(key) = transcribe::groq_key() {
            let t = Instant::now();
            match transcribe::groq(&self.http, &key, audio).await {
                Ok(l) => {
                    tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, found = l.is_some(), "letra sacada con Groq");
                    if l.is_some() {
                        return Ok(l);
                    }
                }
                Err(e) => tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "Groq no pudo sacar la letra; pruebo en esta compu"),
            }
        }
        let (Some(w), Some(ff)) = (LocalWhisper::find(&self.paths.bin()), self.ffmpeg()) else {
            tracing::info!(id = %meta.id, "sin Groq ni whisper.cpp: la canción queda sin letra");
            return Ok(None);
        };
        let t = Instant::now();
        let l = w.transcribe(&ff, audio).await?;
        tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, found = l.is_some(), "letra sacada con whisper.cpp");
        Ok(l)
    }
}

#[async_trait]
impl MediaSource for YoutubeSource {
    fn name(&self) -> &'static str {
        "youtube"
    }
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta> {
        let m = self.ytdlp()?.metadata(&format!("https://www.youtube.com/watch?v={id}")).await?;
        let (artist, title) = m.artist_and_track();
        Ok(Meta {
            details: Details { labels: m.genre_labels(), year: m.year(), artists: m.credits(), ..Default::default() },
            id: m.id,
            title,
            artist,
            duration_s: m.duration.unwrap_or(0.0).round() as u32,
        })
    }
    async fn quick_metadata(&self, id: &str) -> anyhow::Result<Option<Meta>> {
        // oEmbed de YouTube responde en menos de un segundo; yt-dlp tarda ~15 s.
        #[derive(serde::Deserialize)]
        struct OEmbed {
            title: String,
            author_name: String,
        }
        let url = format!("https://www.youtube.com/watch?v={id}");
        let r: OEmbed = self
            .http
            .get("https://www.youtube.com/oembed")
            .query(&[("url", url.as_str()), ("format", "json")])
            .timeout(std::time::Duration::from_secs(4))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let vm = crate::ytdlp::VideoMeta { id: id.into(), title: r.title, channel: Some(r.author_name), ..Default::default() };
        let (artist, title) = vm.artist_and_track();
        Ok(Some(Meta { id: id.into(), title, artist, duration_s: 0, details: Details::default() }))
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf> {
        match self.ytdlp()?.download_audio(id, dir, on_pct).await {
            // YouTube a veces responde 403 a la primera; a la segunda suele pasar.
            Err(e) if format!("{e:#}").contains("403") => {
                tracing::warn!(id, error = %format!("{e:#}"), "YouTube respondió 403; pruebo otra vez");
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                self.ytdlp()?.download_audio(id, dir, on_pct).await
            }
            r => r,
        }
    }
    async fn lyrics(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        match self.lrclib.find(&meta.artist, &meta.title, meta.duration_s).await {
            Ok(Some(l)) if l.synced => return Ok(Some(l)),
            Ok(found) => {
                // Sin letra o sin tiempos: la IA puede dar una sincronizada.
                if let Some(ai) = self.lyrics_with_ai(meta, audio).await? {
                    return Ok(Some(ai));
                }
                Ok(found)
            }
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "LRCLIB falló; pruebo con IA");
                self.lyrics_with_ai(meta, audio).await
            }
        }
    }
    async fn details(&self, meta: &Meta) -> anyhow::Result<Details> {
        self.catalog.details(&meta.artist, &meta.title).await
    }
    async fn cover(&self, id: &str, from: Option<&str>, dir: &Path) -> anyhow::Result<Option<String>> {
        // Solo la portada del disco: la miniatura del video no es la portada.
        let Some(url) = from else { return Ok(None) };
        let res = match self.http.get(url).timeout(std::time::Duration::from_secs(10)).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                tracing::debug!(id, url, status = %r.status(), "sin portada ahí");
                return Ok(None);
            }
            Err(e) => {
                tracing::debug!(id, url, error = %e, "no se pudo bajar la portada");
                return Ok(None);
            }
        };
        let is_image = res.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|t| t.starts_with("image/"));
        let bytes = res.bytes().await?;
        if !is_image || bytes.len() < 1_000 {
            return Ok(None);
        }
        let file = format!("{id}.cover.jpg");
        std::fs::write(dir.join(&file), &bytes)?;
        // La versión en la dirección: si la portada cambia, el navegador no
        // muestra la vieja que tenía guardada (las imágenes se guardan un día).
        let v = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        Ok(Some(format!("/media/{file}?v={v}")))
    }
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let Some(ff) = self.ffmpeg() else {
            tracing::warn!("sin ffmpeg: la canción sonará con la voz original");
            return Ok(None);
        };
        // Con la IA instalada, la canción espera a que quite la voz: así siempre
        // suena limpia (el filtro rápido suena robótico y deja la voz de fondo).
        // El filtro rápido queda para cuando no está instalada o falla.
        match self.separate(audio, false).await {
            Ok(Some((instr, _))) => return Ok(Some(instr)),
            Ok(None) => {}
            Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "la separación con IA falló; uso el filtro rápido"),
        }
        Ok(Some(instrumental::center_cancel(&ff, audio).await?))
    }
    async fn separate(&self, audio: &Path, background: bool) -> anyhow::Result<Option<(PathBuf, PathBuf)>> {
        let (Some(sep), Some(ff)) = (Separator::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        let t = Instant::now();
        let out = sep.separate(&ff, audio, background).await?;
        tracing::info!(audio = %audio.display(), model = sep.model(), ms = t.elapsed().as_millis() as u64, "voz separada con IA");
        Ok(Some(out))
    }
    async fn detect_voices(&self, vocals: &Path, lines: &[taki_core::LyricLine], voices: usize) -> anyhow::Result<Option<Vec<i8>>> {
        let (Some(det), Some(ff)) = (crate::voices::VoiceDetector::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        Ok(Some(det.detect(&ff, vocals, lines, voices).await?))
    }
    async fn melody(&self, _id: &str, audio: &Path, src: melody::Source) -> anyhow::Result<Option<RefTrack>> {
        let Some(ff) = self.ffmpeg() else { return Ok(None) };
        Ok(Some(melody::extract(&ff, audio, src).await?))
    }
}

/// Fuente de prueba. `delay_ms` simula lo que tarda una descarga real.
pub struct DemoSource {
    pub delay_ms: u64,
}

#[async_trait]
impl MediaSource for DemoSource {
    fn name(&self) -> &'static str {
        "demo"
    }
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta> {
        let s = demo::pick(id);
        Ok(Meta {
            id: id.into(),
            title: s.title.into(),
            artist: s.artist.into(),
            duration_s: demo::duration_s(s),
            details: Details { labels: vec![s.genre.into()], year: Some(s.year), ..Default::default() },
        })
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf> {
        for p in (0..=100).step_by(20) {
            on_pct(p as u8);
            tokio::time::sleep(std::time::Duration::from_millis(self.delay_ms / 6)).await;
        }
        let path = dir.join(format!("{id}.wav"));
        demo::write_wav(demo::pick(id), &path, true)?;
        Ok(path)
    }
    async fn lyrics(&self, meta: &Meta, _audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        Ok(Some(Lyrics { lines: demo::lyrics(demo::pick(&meta.id)), synced: true }))
    }
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let path = audio.with_file_name(format!("{id}.instrumental.wav"));
        demo::write_wav(demo::pick(id), &path, false)?;
        Ok(Some(path))
    }
    async fn melody(&self, id: &str, _audio: &Path, _src: melody::Source) -> anyhow::Result<Option<RefTrack>> {
        Ok(Some(melody::demo_track(demo::pick(id))))
    }
}

/// Lo que hizo «Volver a analizar».
#[derive(Debug, Clone)]
pub struct Reanalysis {
    pub song: Song,
    pub lyrics_changed: bool,
    /// Qué cambió, para mostrarlo tal cual.
    pub notes: Vec<String>,
}

pub struct Pipeline {
    pub library: Arc<Library>,
    pub source: Arc<dyn MediaSource>,
    pub songs_dir: PathBuf,
}

fn to_song(m: &Meta, lyrics: Option<&Lyrics>, instrumental: bool) -> Song {
    let (genre, genre_label) = m.details.genre();
    Song {
        id: m.id.clone(),
        title: m.title.clone(),
        artist: m.artist.clone(),
        duration_s: m.duration_s,
        has_lyrics: lyrics.is_some_and(|l| !l.lines.is_empty()),
        synced_lyrics: lyrics.is_some_and(|l| l.synced),
        has_instrumental: instrumental,
        genre: genre.map(String::from),
        genre_label,
        year: m.details.year,
        album: m.details.album.clone(),
        cover: None,
        style: None,
        // Varios artistas acreditados: la canción tiene varias voces.
        voices: if m.details.artists.len() >= 2 { m.details.artists.clone() } else { vec![] },
    }
}

impl Pipeline {
    /// Datos rápidos para mostrar la canción en la cola mientras se prepara.
    pub async fn lookup(&self, id: &str) -> anyhow::Result<(Song, bool)> {
        if let Some(s) = self.library.song(id)? {
            // Sin letra: pasa por `prepare`, que la vuelve a buscar (quizá ahora sí está).
            let ready = s.song.has_lyrics;
            return Ok((s.song, ready));
        }
        let t = Instant::now();
        match self.source.quick_metadata(id).await {
            Ok(Some(m)) => {
                tracing::info!(id, title = %m.title, artist = %m.artist, ms = t.elapsed().as_millis() as u64, "datos rápidos listos (el resto llega al preparar)");
                return Ok((to_song(&m, None, false), false));
            }
            Ok(None) => {}
            Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "no hubo datos rápidos; uso yt-dlp"),
        }
        let m = self.source.metadata(id).await?;
        tracing::info!(id, title = %m.title, artist = %m.artist, duration_s = m.duration_s, labels = ?m.details.labels, year = ?m.details.year, ms = t.elapsed().as_millis() as u64, source = self.source.name(), "metadatos listos");
        Ok((to_song(&m, None, false), false))
    }

    pub async fn prepare(&self, song: &Song, on: impl Fn(Progress) + Send + Sync) -> anyhow::Result<StoredSong> {
        if let Some(mut s) = self.library.song(&song.id)? {
            if !s.song.has_lyrics {
                // Se guardó sin letra: otra vez, con el título limpio de ruido
                // («Canción Sub. Español +» → «Canción»).
                on(Progress { stage: PrepStage::Lyrics, pct: 0 });
                let mut meta = Meta::of(&s.song);
                meta.title = crate::ytdlp::strip_noise(&meta.title);
                match self.source.lyrics(&meta, &s.audio).await {
                    Ok(Some(l)) if !l.lines.is_empty() => {
                        tracing::info!(id = %song.id, title = %meta.title, lines = l.lines.len(), "letra encontrada en el segundo intento");
                        s.song.title = meta.title;
                        s.song.has_lyrics = true;
                        s.song.synced_lyrics = l.synced;
                        s.lyrics = l.lines;
                        self.library.save_song(&s)?;
                    }
                    Ok(_) => tracing::info!(id = %song.id, title = %meta.title, "sigue sin letra"),
                    Err(e) => tracing::warn!(id = %song.id, error = %format!("{e:#}"), "falló otra vez la búsqueda de letra"),
                }
            }
            tracing::debug!(id = %song.id, "ya estaba en la biblioteca");
            return Ok(s);
        }
        let started = Instant::now();
        let mut meta = Meta::of(song);

        on(Progress { stage: PrepStage::Download, pct: 0 });
        let t = Instant::now();
        let on_pct = |p: u8| on(Progress { stage: PrepStage::Download, pct: p });
        // Entró con datos rápidos (sin duración): los completos llegan junto con la descarga.
        let quick = meta.duration_s == 0;
        let (full, audio) = tokio::join!(
            async {
                if quick {
                    Some(self.source.metadata(&meta.id).await)
                } else {
                    None
                }
            },
            self.source.download(&meta.id, &self.songs_dir, &on_pct)
        );
        let audio = audio?;
        match full {
            Some(Ok(m)) => {
                tracing::info!(id = %m.id, title = %m.title, artist = %m.artist, duration_s = m.duration_s, labels = ?m.details.labels, year = ?m.details.year, "metadatos completos");
                meta = m;
            }
            Some(Err(e)) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudieron leer los datos completos; sigo con los rápidos")
            }
            None => {}
        }
        tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, file = %audio.display(), "audio descargado");

        on(Progress { stage: PrepStage::Lyrics, pct: 0 });
        let t = Instant::now();
        // Letra y catálogo a la vez: los dos esperan a internet.
        let need_details = song.genre.is_none() || song.year.is_none() || song.album.is_none();
        let (lyrics, details) = tokio::join!(self.source.lyrics(&meta, &audio), async {
            if need_details {
                Some(self.source.details(&meta).await)
            } else {
                None
            }
        });
        let lyrics = match lyrics {
            Ok(Some(l)) => {
                tracing::info!(id = %meta.id, lines = l.lines.len(), synced = l.synced, ms = t.elapsed().as_millis() as u64, "letra encontrada");
                Some(l)
            }
            Ok(None) => {
                tracing::warn!(id = %meta.id, artist = %meta.artist, title = %meta.title, "no hay letra para esta canción");
                None
            }
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "falló la búsqueda de letra");
                None
            }
        };
        match details {
            Some(Ok(d)) => {
                tracing::info!(id = %meta.id, labels = ?d.labels, year = ?d.year, "género y año del catálogo");
                if song.genre.is_none() {
                    // Lo de YouTube primero; lo del catálogo completa.
                    meta.details.labels.extend(d.labels);
                }
                // El año de YouTube puede ser el de subida del video (una
                // resubida de 2026 de una canción de 2004): el más antiguo gana.
                meta.details.year = match (meta.details.year, d.year) {
                    (Some(a), Some(b)) => Some(a.min(b)),
                    (a, b) => a.or(b),
                };
                meta.details.album = meta.details.album.clone().or(d.album);
                meta.details.cover_url = d.cover_url;
                if meta.details.artists.len() < 2 && d.artists.len() >= 2 {
                    meta.details.artists = d.artists;
                }
            }
            Some(Err(e)) => tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo consultar el género y el año"),
            None => {}
        }

        on(Progress { stage: PrepStage::Instrumental, pct: 0 });
        let t = Instant::now();
        let instrumental = match self.source.instrumental(&meta.id, &audio).await {
            Ok(p) => p,
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo crear la pista instrumental; se usa la original");
                None
            }
        };
        if instrumental.is_some() {
            tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, "pista instrumental lista");
        }

        let cover = match self.source.cover(&meta.id, meta.details.cover_url.as_deref(), &self.songs_dir).await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo guardar la portada");
                None
            }
        };
        let mut song_out = to_song(&meta, lyrics.as_ref(), instrumental.is_some());
        song_out.cover = cover;
        self.apply_genre(&mut song_out, &meta.details.labels);
        let stored = StoredSong { song: song_out, audio, instrumental, lyrics: lyrics.map(|l| l.lines).unwrap_or_default() };
        on(Progress { stage: PrepStage::Melody, pct: 0 });
        self.melody(&stored).await;
        self.library.save_song(&stored)?;
        if let Err(e) = self.library.set_labels(&stored.song.id, &meta.details.labels) {
            tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudieron guardar las etiquetas de género");
        }
        tracing::info!(id = %meta.id, genre = ?stored.song.genre, year = ?stored.song.year, total_ms = started.elapsed().as_millis() as u64, "canción lista para cantar");
        Ok(stored)
    }

    /// Melodía de referencia: la guardada o la saca (y la guarda) ahora.
    /// «Volver a analizar» desde la biblioteca: limpia el título y vuelve a buscar
    /// lo que falte (letra, género, año, disco, portada). No vuelve a bajar el
    /// audio ni reemplaza una letra sincronizada que ya está.
    pub async fn reanalyze(&self, id: &str) -> anyhow::Result<Reanalysis> {
        let mut s = self.library.song(id)?.ok_or_else(|| anyhow::anyhow!("La canción no está en la biblioteca"))?;
        let mut notes = vec![];
        let mut meta = Meta::of(&s.song);
        let clean = crate::ytdlp::strip_noise(&meta.title);
        if !clean.is_empty() && clean != meta.title {
            notes.push(format!("Título corregido: «{}» → «{clean}»", meta.title));
            meta.title = clean.clone();
            s.song.title = clean;
        }

        let mut lyrics_changed = false;
        if s.lyrics.is_empty() || !s.song.synced_lyrics {
            match self.source.lyrics(&meta, &s.audio).await {
                Ok(Some(l)) if !l.lines.is_empty() && (s.lyrics.is_empty() || l.synced) => {
                    notes.push(format!(
                        "Letra encontrada: {} líneas{}",
                        l.lines.len(),
                        if l.synced { " con tiempos" } else { " sin tiempos" }
                    ));
                    s.song.has_lyrics = true;
                    s.song.synced_lyrics = l.synced;
                    s.lyrics = l.lines;
                    lyrics_changed = true;
                }
                Ok(_) => notes.push("Sigue sin letra: no está en LRCLIB y la IA no la sacó".into()),
                Err(e) => {
                    tracing::warn!(id, error = %format!("{e:#}"), "falló la búsqueda de letra al volver a analizar");
                    notes.push("No se pudo buscar la letra (¿sin internet?)".into());
                }
            }
        }

        match self.source.details(&meta).await {
            Ok(d) => {
                if s.song.style.is_none() {
                    let labels: Vec<String> = d.labels.iter().cloned().chain(s.song.genre_label.clone()).collect();
                    if let Some(name) = self.apply_genre(&mut s.song, &labels) {
                        notes.push(format!("Género: {name}"));
                    } else if s.song.genre.is_none() {
                        let (genre, label) = Details { labels: d.labels.clone(), ..Default::default() }.genre();
                        if let Some(g) = genre {
                            notes.push(format!("Tema visual: {g}"));
                            s.song.genre = Some(g.into());
                        }
                        s.song.genre_label = s.song.genre_label.take().or(label);
                    }
                    let _ = self.library.set_labels(id, &labels);
                }
                if s.song.year.is_none() && d.year.is_some() {
                    notes.push(format!("Año: {}", d.year.unwrap_or_default()));
                    s.song.year = d.year;
                }
                if s.song.voices.is_empty() && d.artists.len() >= 2 {
                    notes.push(format!("Voces: {}", d.artists.join(", ")));
                    s.song.voices = d.artists.clone();
                }
                if s.song.album.is_none() && d.album.is_some() {
                    notes.push(format!("Disco: {}", d.album.as_deref().unwrap_or_default()));
                    s.song.album = d.album.clone();
                }
                // La portada del disco siempre gana (antes se guardaba la miniatura del video).
                meta.details.cover_url = d.cover_url;
            }
            Err(e) => {
                tracing::warn!(id, error = %format!("{e:#}"), "falló el catálogo al volver a analizar");
                notes.push("No se pudo consultar el catálogo (iTunes y MusicBrainz)".into());
            }
        }
        if meta.details.cover_url.is_some() {
            match self.source.cover(id, meta.details.cover_url.as_deref(), &self.songs_dir).await {
                Ok(Some(c)) => {
                    notes.push("Portada guardada".into());
                    s.song.cover = Some(c);
                }
                Ok(None) => {}
                Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "no se pudo guardar la portada"),
            }
        }
        self.library.save_song(&s)?;
        tracing::info!(id, notes = ?notes, "canción analizada de nuevo");
        Ok(Reanalysis { song: s.song, lyrics_changed, notes })
    }

    /// Le pone a la canción el género de la biblioteca que mejor calza con sus
    /// etiquetas (y el tema visual de ese género). Devuelve el nombre si encontró.
    /// No toca una canción que ya tiene género (pudo elegirse a mano).
    pub fn apply_genre(&self, song: &mut Song, labels: &[String]) -> Option<String> {
        if song.style.is_some() {
            return None;
        }
        let defs = self.library.genre_defs().unwrap_or_default();
        // YouTube suele poner el título o el artista como etiqueta («Serenata Rap»):
        // eso no dice el género.
        let (title, artist) = (taki_core::genre::fold(&song.title), taki_core::genre::fold(&song.artist));
        let useful = labels.iter().map(String::as_str).filter(|l| {
            let l = taki_core::genre::fold(l);
            !(title.len() >= 4 && l.contains(&title)) && !(artist.len() >= 3 && l.contains(&artist))
        });
        let (g, label) = taki_core::genre::classify_genre(useful, &defs)?;
        song.style = Some(g.id.clone());
        song.genre = Some(g.theme.clone()).filter(|t| t != "neon");
        song.genre_label = Some(label);
        Some(g.name.clone())
    }

    /// Clasifica las canciones que todavía no tienen género con sus etiquetas
    /// guardadas (por ejemplo, después de crear un género nuevo). Devuelve cuántas.
    pub fn classify_library(&self) -> anyhow::Result<usize> {
        let mut n = 0;
        for r in self.library.admin_list()? {
            if r.song.style.is_some() {
                continue;
            }
            let mut song = r.song.clone();
            let labels: Vec<String> = r.labels.iter().cloned().chain(song.genre_label.clone()).collect();
            if self.apply_genre(&mut song, &labels).is_some() {
                self.library.set_style(&song.id, song.style.as_deref(), song.genre.as_deref())?;
                n += 1;
            }
        }
        if n > 0 {
            tracing::info!(songs = n, "canciones clasificadas con los géneros de la biblioteca");
        }
        Ok(n)
    }

    /// Reconoce qué voz canta cada línea (`lines`: la letra ya alineada) y lo
    /// guarda. `None`: falta la voz separada o el reconocedor no está instalado.
    pub async fn detect_voices(&self, s: &StoredSong, lines: &[taki_core::LyricLine], voices: usize) -> anyhow::Result<Option<Vec<i8>>> {
        let vocals = separate::vocals_path(&s.audio);
        if !vocals.is_file() || voices < 2 || lines.is_empty() {
            return Ok(None);
        }
        let t = Instant::now();
        let Some(parts) = self.source.detect_voices(&vocals, lines, voices).await? else { return Ok(None) };
        let names: Vec<String> = (0..voices).map(|i| s.song.voices.get(i).cloned().unwrap_or_else(|| format!("Voz {}", i + 1))).collect();
        self.library.set_voices(&s.song.id, &names, &parts)?;
        tracing::info!(id = %s.song.id, voices, ms = t.elapsed().as_millis() as u64, "voces reconocidas por línea");
        Ok(Some(parts))
    }

    /// ¿Esta canción ya tiene la voz separada con IA?
    pub fn has_vocals(&self, s: &StoredSong) -> bool {
        separate::vocals_path(&s.audio).is_file()
    }

    /// Separa con IA una canción que se preparó antes de instalarla.
    /// `Some(instrumental)` si se pudo; `None` si la separación no está instalada.
    pub async fn separate_existing(&self, s: &StoredSong) -> anyhow::Result<Option<PathBuf>> {
        Ok(self.source.separate(&s.audio, true).await?.map(|(instr, _)| instr))
    }

    /// Si hay voz separada con IA, la melodía sale de ahí (sin instrumentos).
    pub async fn melody(&self, s: &StoredSong) -> Option<RefTrack> {
        let vocals = separate::vocals_path(&s.audio);
        let (from, src) = if vocals.is_file() { (vocals, melody::Source::Vocals) } else { (s.audio.clone(), melody::Source::Mix) };
        let path = melody::path_for(&from);
        if let Some(t) = melody::load(&path) {
            return Some(t);
        }
        let t0 = Instant::now();
        match self.source.melody(&s.song.id, &from, src).await {
            Ok(Some(t)) => {
                tracing::info!(id = %s.song.id, ?src, notes = t.notes.iter().filter(|n| n.is_some()).count(), ms = t0.elapsed().as_millis() as u64, "melodía de referencia lista");
                if let Err(e) = melody::save(&path, &t) {
                    tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo guardar la melodía");
                }
                Some(t)
            }
            Ok(None) => None,
            Err(e) => {
                tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo sacar la melodía; el puntaje de voz queda apagado para esta canción");
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[tokio::test]
    async fn demo_pipeline_end_to_end_and_cache() {
        let dir = tempfile::tempdir().unwrap();
        let p = Pipeline {
            library: Arc::new(Library::in_memory().unwrap()),
            source: Arc::new(DemoSource { delay_ms: 0 }),
            songs_dir: dir.path().into(),
        };
        let (song, cached) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        assert!(!cached);
        let seen = Mutex::new(vec![]);
        let s = p.prepare(&song, |pr| seen.lock().unwrap().push(pr.stage)).await.unwrap();
        assert!(s.audio.is_file() && s.instrumental.is_some());
        assert!(s.song.synced_lyrics && s.song.has_instrumental);
        let seen = seen.into_inner().unwrap();
        assert_eq!(seen.first(), Some(&PrepStage::Download));
        assert_eq!(seen.last(), Some(&PrepStage::Melody));
        assert!(s.song.genre.is_some() && s.song.year.is_some(), "las demo traen género y año");
        assert!(melody::path_for(&s.audio).is_file(), "la melodía queda guardada");
        assert!(p.melody(&s).await.unwrap().has_notes());
        let (_, cached) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        assert!(cached, "la segunda vez sale de la biblioteca");

        // «Volver a analizar»: se guardó sin letra y con ruido en el título.
        let mut broken = s.clone();
        broken.song.title = format!("{} Sub. Español +", s.song.title);
        broken.lyrics.clear();
        broken.song.has_lyrics = false;
        p.library.save_song(&broken).unwrap();
        let r = p.reanalyze("dQw4w9WgXcQ").await.unwrap();
        assert_eq!(r.song.title, s.song.title, "título sin ruido");
        assert!(r.lyrics_changed && r.song.has_lyrics, "{:?}", r.notes);
        assert!(!p.library.song("dQw4w9WgXcQ").unwrap().unwrap().lyrics.is_empty());

        // El título como etiqueta no decide el género.
        let mut song = r.song.clone();
        song.style = None;
        song.title = "Serenata Rap".into();
        assert_eq!(p.apply_genre(&mut song, &["serenata rap".into()]), None);
        assert_eq!(p.apply_genre(&mut song, &["serenata rap".into(), "pop latino".into()]).as_deref(), Some("Pop latino"));
    }
}
