//! Ubicar los programas externos. Orden de búsqueda:
//! 1. Variable de entorno (`TAKI_YTDLP`, `TAKI_FFMPEG`).
//! 2. La carpeta `bin` de Taki (ahí instalan los scripts del Doctor).
//! 3. El `PATH` del sistema.

use std::path::{Path, PathBuf};
use tokio::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    YtDlp,
    Ffmpeg,
}

impl Tool {
    pub fn exe(self) -> &'static str {
        match (self, cfg!(windows)) {
            (Tool::YtDlp, false) => "yt-dlp",
            (Tool::YtDlp, true) => "yt-dlp.exe",
            (Tool::Ffmpeg, false) => "ffmpeg",
            (Tool::Ffmpeg, true) => "ffmpeg.exe",
        }
    }
    fn env(self) -> &'static str {
        match self {
            Tool::YtDlp => "TAKI_YTDLP",
            Tool::Ffmpeg => "TAKI_FFMPEG",
        }
    }
    fn version_arg(self) -> &'static str {
        match self {
            Tool::YtDlp => "--version",
            Tool::Ffmpeg => "-version",
        }
    }
}

pub fn find(tool: Tool, bin_dir: &Path) -> Option<PathBuf> {
    if let Some(p) = std::env::var_os(tool.env()).map(PathBuf::from) {
        if p.is_file() {
            return Some(p);
        }
    }
    let local = bin_dir.join(tool.exe());
    if local.is_file() {
        return Some(local);
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(tool.exe())).find(|p| p.is_file())
}

/// Corre `--version` y devuelve la primera línea (ej. `2025.01.15`).
pub async fn version(tool: Tool, exe: &Path) -> anyhow::Result<String> {
    let out = Command::new(exe).arg(tool.version_arg()).kill_on_drop(true).output().await?;
    if !out.status.success() {
        anyhow::bail!("{} terminó con {}: {}", exe.display(), out.status, String::from_utf8_lossy(&out.stderr).trim());
    }
    let first = String::from_utf8_lossy(&out.stdout).lines().next().unwrap_or_default().trim().to_string();
    Ok(match tool {
        // "ffmpeg version 7.1 Copyright…" → "7.1"
        Tool::Ffmpeg => first.split_whitespace().nth(2).unwrap_or(&first).to_string(),
        Tool::YtDlp => first,
    })
}
