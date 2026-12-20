//! Pista instrumental "rápida": resta el canal izquierdo del derecho para
//! apagar lo que está al centro (casi siempre la voz). No es perfecto; la
//! separación buena (Demucs) llega en una versión futura.

use std::path::{Path, PathBuf};
use tokio::process::Command;

pub async fn center_cancel(ffmpeg: &Path, input: &Path) -> anyhow::Result<PathBuf> {
    let out = input.with_file_name(format!("{}.instrumental.m4a", input.file_stem().unwrap_or_default().to_string_lossy()));
    tracing::info!(input = %input.display(), "ffmpeg: creando pista instrumental");
    let res = Command::new(ffmpeg)
        .kill_on_drop(true)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(input)
        .args(["-af", "pan=stereo|c0=c0-c1|c1=c1-c0,volume=1.6", "-c:a", "aac", "-b:a", "160k"])
        .arg(&out)
        .output()
        .await?;
    if !res.status.success() {
        anyhow::bail!("ffmpeg falló: {}", String::from_utf8_lossy(&res.stderr).trim());
    }
    Ok(out)
}
