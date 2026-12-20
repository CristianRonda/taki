//! Link → canción lista: metadatos, audio, letra y pista instrumental.
//! Cada paso queda en el log con su duración para saber dónde se trabó.

use crate::{
    demo, instrumental,
    library::StoredSong,
    lyrics::{LrcLib, Lyrics},
    tools::{self, Tool},
    ytdlp::YtDlp,
    Library, Paths,
};
use async_trait::async_trait;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use taki_core::{PrepStage, Song};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Progress {
    pub stage: PrepStage,
    pub pct: u8,
}

#[derive(Debug, Clone)]
pub struct Meta {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_s: u32,
}

/// De dónde salen las canciones: YouTube de verdad o el modo demo.
#[async_trait]
pub trait MediaSource: Send + Sync {
    fn name(&self) -> &'static str;
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta>;
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf>;
    async fn lyrics(&self, meta: &Meta) -> anyhow::Result<Option<Lyrics>>;
    /// `None` si no se puede (por ejemplo, falta ffmpeg). No es un error grave.
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>>;
}

pub struct YoutubeSource {
    pub paths: Paths,
    pub lrclib: LrcLib,
}

impl YoutubeSource {
    pub fn new(paths: Paths, http: reqwest::Client) -> Self {
        Self { paths, lrclib: LrcLib::new(http) }
    }
    fn ytdlp(&self) -> anyhow::Result<YtDlp> {
        let exe = tools::find(Tool::YtDlp, &self.paths.bin())
            .ok_or_else(|| anyhow::anyhow!("No encuentro yt-dlp. Ábrelo en el Doctor y toca «Instalar»."))?;
        Ok(YtDlp { exe })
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
        Ok(Meta { id: m.id, title, artist, duration_s: m.duration.unwrap_or(0.0).round() as u32 })
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf> {
        self.ytdlp()?.download_audio(id, dir, on_pct).await
    }
    async fn lyrics(&self, meta: &Meta) -> anyhow::Result<Option<Lyrics>> {
        self.lrclib.find(&meta.artist, &meta.title, meta.duration_s).await
    }
    async fn instrumental(&self, _id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let Some(ff) = tools::find(Tool::Ffmpeg, &self.paths.bin()) else {
            tracing::warn!("sin ffmpeg: la canción sonará con la voz original");
            return Ok(None);
        };
        Ok(Some(instrumental::center_cancel(&ff, audio).await?))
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
        Ok(Meta { id: id.into(), title: s.title.into(), artist: s.artist.into(), duration_s: demo::duration_s(s) })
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
    async fn lyrics(&self, meta: &Meta) -> anyhow::Result<Option<Lyrics>> {
        Ok(Some(Lyrics { lines: demo::lyrics(demo::pick(&meta.id)), synced: true }))
    }
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let path = audio.with_file_name(format!("{id}.instrumental.wav"));
        demo::write_wav(demo::pick(id), &path, false)?;
        Ok(Some(path))
    }
}

pub struct Pipeline {
    pub library: Arc<Library>,
    pub source: Arc<dyn MediaSource>,
    pub songs_dir: PathBuf,
}

fn to_song(m: &Meta, lyrics: Option<&Lyrics>, instrumental: bool) -> Song {
    Song {
        id: m.id.clone(),
        title: m.title.clone(),
        artist: m.artist.clone(),
        duration_s: m.duration_s,
        has_lyrics: lyrics.is_some_and(|l| !l.lines.is_empty()),
        synced_lyrics: lyrics.is_some_and(|l| l.synced),
        has_instrumental: instrumental,
    }
}

impl Pipeline {
    /// Datos rápidos para mostrar la canción en la cola mientras se prepara.
    pub async fn lookup(&self, id: &str) -> anyhow::Result<(Song, bool)> {
        if let Some(s) = self.library.song(id)? {
            return Ok((s.song, true));
        }
        let t = Instant::now();
        let m = self.source.metadata(id).await?;
        tracing::info!(id, title = %m.title, artist = %m.artist, duration_s = m.duration_s, ms = t.elapsed().as_millis() as u64, source = self.source.name(), "metadatos listos");
        Ok((to_song(&m, None, false), false))
    }

    pub async fn prepare(&self, song: &Song, on: impl Fn(Progress) + Send + Sync) -> anyhow::Result<StoredSong> {
        if let Some(s) = self.library.song(&song.id)? {
            tracing::debug!(id = %song.id, "ya estaba en la biblioteca");
            return Ok(s);
        }
        let started = Instant::now();
        let meta = Meta { id: song.id.clone(), title: song.title.clone(), artist: song.artist.clone(), duration_s: song.duration_s };

        on(Progress { stage: PrepStage::Download, pct: 0 });
        let t = Instant::now();
        let on_pct = |p: u8| on(Progress { stage: PrepStage::Download, pct: p });
        let audio = self.source.download(&meta.id, &self.songs_dir, &on_pct).await?;
        tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, file = %audio.display(), "audio descargado");

        on(Progress { stage: PrepStage::Lyrics, pct: 0 });
        let t = Instant::now();
        let lyrics = match self.source.lyrics(&meta).await {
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
        self.library.save_song(&stored)?;
        tracing::info!(id = %meta.id, total_ms = started.elapsed().as_millis() as u64, "canción lista para cantar");
        Ok(stored)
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
        assert_eq!(seen.last(), Some(&PrepStage::Instrumental));
        let (_, cached) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        assert!(cached, "la segunda vez sale de la biblioteca");
    }
}
