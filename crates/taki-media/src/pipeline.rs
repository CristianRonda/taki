//! Link → canción lista: metadatos, audio, letra y pista instrumental.
//! Cada paso queda en el log con su duración para saber dónde se trabó.

use crate::{
    catalog::{Details, MusicBrainz},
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
            details: Details { labels: song.genre_label.iter().cloned().collect(), year: song.year },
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
    /// Separación con IA: `(instrumental, voz)`. `None` si no está instalada.
    async fn separate(&self, _audio: &Path) -> anyhow::Result<Option<(PathBuf, PathBuf)>> {
        Ok(None)
    }
}

pub struct YoutubeSource {
    pub paths: Paths,
    pub lrclib: LrcLib,
    pub http: reqwest::Client,
    pub catalog: MusicBrainz,
}

impl YoutubeSource {
    pub fn new(paths: Paths, http: reqwest::Client) -> Self {
        Self { paths, lrclib: LrcLib::new(http.clone()), catalog: MusicBrainz::new(http.clone()), http }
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
            details: Details { labels: m.genre_labels(), year: m.year() },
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
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let Some(ff) = self.ffmpeg() else {
            tracing::warn!("sin ffmpeg: la canción sonará con la voz original");
            return Ok(None);
        };
        // La separación con IA va después, en segundo plano (`Pipeline::separate_existing`).
        let _ = id;
        Ok(Some(instrumental::center_cancel(&ff, audio).await?))
    }
    async fn separate(&self, audio: &Path) -> anyhow::Result<Option<(PathBuf, PathBuf)>> {
        let (Some(sep), Some(ff)) = (Separator::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        let t = Instant::now();
        let out = sep.separate(&ff, audio).await?;
        tracing::info!(audio = %audio.display(), model = sep.model(), ms = t.elapsed().as_millis() as u64, "voz separada con IA");
        Ok(Some(out))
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
            details: Details { labels: vec![s.genre.into()], year: Some(s.year) },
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
        let need_details = song.genre.is_none() || song.year.is_none();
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
                meta.details.year = meta.details.year.or(d.year);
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

        let stored = StoredSong {
            song: to_song(&meta, lyrics.as_ref(), instrumental.is_some()),
            audio,
            instrumental,
            lyrics: lyrics.map(|l| l.lines).unwrap_or_default(),
        };
        on(Progress { stage: PrepStage::Melody, pct: 0 });
        self.melody(&stored).await;
        self.library.save_song(&stored)?;
        tracing::info!(id = %meta.id, genre = ?stored.song.genre, year = ?stored.song.year, total_ms = started.elapsed().as_millis() as u64, "canción lista para cantar");
        Ok(stored)
    }

    /// Melodía de referencia: la guardada o la saca (y la guarda) ahora.
    /// ¿Esta canción ya tiene la voz separada con IA?
    pub fn has_vocals(&self, s: &StoredSong) -> bool {
        separate::vocals_path(&s.audio).is_file()
    }

    /// Separa con IA una canción que se preparó antes de instalarla.
    /// `Some(instrumental)` si se pudo; `None` si la separación no está instalada.
    pub async fn separate_existing(&self, s: &StoredSong) -> anyhow::Result<Option<PathBuf>> {
        Ok(self.source.separate(&s.audio).await?.map(|(instr, _)| instr))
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
    }
}
