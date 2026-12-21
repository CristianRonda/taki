//! Pista instrumental "rápida": resta el canal izquierdo del derecho para
//! apagar lo que está al centro (casi siempre la voz). No es perfecto; la
//! separación buena (Demucs) llega en una versión futura.
//!
//! Detalles que la hacen sonar menos sucia:
//! - La resta va igual a los dos parlantes. Antes iba invertida en uno
//!   (L−R y R−L), y eso suena hueco, "fuera de fase", y en un parlante mono
//!   se anula todo.
//! - El bajo y el bombo también van al centro y la resta se los come: los
//!   graves (< 140 Hz) se toman de la mezcla original, donde casi no hay voz.
//! - Se corta arriba de 11 kHz, donde quedan las eses y el soplido de la voz.

use std::path::{Path, PathBuf};
use tokio::process::Command;

/// Graves de la mezcla (mono) + medios y agudos sin el centro (mono a los dos lados).
pub const FILTER: &str = "[0:a]asplit=2[a][b];\
[a]pan=mono|c0=0.5*c0+0.5*c1,lowpass=f=140,lowpass=f=140[low];\
[b]pan=mono|c0=c0-c1,highpass=f=140,highpass=f=140,lowpass=f=11000,volume=1.3[side];\
[low][side]amix=inputs=2:normalize=0,pan=stereo|c0=c0|c1=c0,alimiter=limit=0.95[out]";

pub async fn center_cancel(ffmpeg: &Path, input: &Path) -> anyhow::Result<PathBuf> {
    let out = input.with_file_name(format!("{}.instrumental.m4a", input.file_stem().unwrap_or_default().to_string_lossy()));
    tracing::info!(input = %input.display(), "ffmpeg: creando pista instrumental");
    let res = Command::new(ffmpeg)
        .kill_on_drop(true)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(input)
        .args(["-filter_complex", FILTER, "-map", "[out]", "-c:a", "aac", "-b:a", "192k"])
        .arg(&out)
        .output()
        .await?;
    if !res.status.success() {
        anyhow::bail!("ffmpeg falló: {}", String::from_utf8_lossy(&res.stderr).trim());
    }
    Ok(out)
}
