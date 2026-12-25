//! Todo lo que tiene que ver con conseguir y guardar canciones.
//!
//! - [`tools`]: dónde están `yt-dlp` y `ffmpeg` (los busca el Doctor también).
//! - [`ytdlp`]: metadatos y descarga del audio.
//! - [`lyrics`]: letras sincronizadas de LRCLIB y lector de archivos `.lrc`.
//! - [`instrumental`]: quita la voz (versión simple con ffmpeg).
//! - [`separate`]: separa voz y música con IA (audio-separator), si está instalado.
//! - [`library`]: biblioteca SQLite (canciones ya bajadas y jugadores frecuentes).
//! - [`demo`]: canciones inventadas para probar sin internet.
//! - [`catalog`]: género y año (MusicBrainz).
//! - [`transcribe`]: letra con IA (Groq o whisper.cpp) cuando LRCLIB no la tiene.
//! - [`melody`]: melodía de referencia para el puntaje de voz.
//! - [`pipeline`]: junta todo: link → canción lista para cantar.

pub mod ai;
pub mod browse;
pub mod catalog;
pub mod demo;
pub mod fromaudio;
pub mod instrumental;
pub mod library;
pub mod lyrics;
pub mod melody;
pub mod package;
pub mod package_extras;
pub mod pick;
pub mod pipeline;
pub mod resync;
pub mod review;
pub mod separate;
pub mod tools;
pub mod transcribe;
pub mod trivia_ai;
pub mod trivia_bank;
pub mod voices;
pub mod ytdlp;
pub mod ytsearch;

pub use library::Library;
pub use pipeline::{MediaSource, Pipeline, Progress};

use std::path::PathBuf;

/// Carpetas de datos de Taki.
#[derive(Debug, Clone)]
pub struct Paths {
    pub data: PathBuf,
}

impl Paths {
    /// `TAKI_DATA_DIR` o la carpeta de datos del sistema
    /// (macOS: `~/Library/Application Support/Taki`, Windows: `%APPDATA%\Taki`).
    pub fn from_env() -> Self {
        let data = std::env::var_os("TAKI_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| dirs::data_dir().unwrap_or_else(|| PathBuf::from(".")).join("Taki"));
        Self { data }
    }
    pub fn songs(&self) -> PathBuf {
        self.data.join("songs")
    }
    pub fn logs(&self) -> PathBuf {
        self.data.join("logs")
    }
    pub fn bin(&self) -> PathBuf {
        self.data.join("bin")
    }
    pub fn db(&self) -> PathBuf {
        self.data.join("taki.db")
    }
    pub fn ensure(&self) -> std::io::Result<()> {
        for d in [self.data.clone(), self.songs(), self.logs(), self.bin()] {
            std::fs::create_dir_all(d)?;
        }
        Ok(())
    }
}
