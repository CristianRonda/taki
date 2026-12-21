//! Separación de voz con IA: `audio-separator` (Python, modelos de UVR) con el
//! modelo Mel-Band RoFormer. Lo instala el Doctor («Instalar separación de voz»,
//! `scripts/install/install-separator.sh`) en `<datos>/bin/separator`.
//! Saca dos pistas: la instrumental limpia y la voz sola (para la guía de tono,
//! la voz guía y alinear la letra). Tarda ~1 min por canción y la canción
//! espera: solo queda lista cuando ya suena limpia. Las que se prepararon
//! antes de instalarla se separan en segundo plano.

use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;

/// Más que esto es que algo se colgó (una canción de 4 min tarda ~1–2 min).
const TIMEOUT: Duration = Duration::from_secs(15 * 60);
const DEFAULT_MODEL: &str = "vocals_mel_band_roformer.ckpt";

#[derive(Debug, Clone)]
pub struct Separator {
    exe: PathBuf,
    models: PathBuf,
    model: String,
}

/// Dónde queda la voz sola de una canción.
pub fn vocals_path(audio: &Path) -> PathBuf {
    let stem = audio.file_stem().unwrap_or_default().to_string_lossy();
    audio.with_file_name(format!("{stem}.vocals.m4a"))
}

/// Dónde queda la instrumental de la IA. Es otro archivo que la del filtro rápido:
/// si la canción está sonando, el navegador sigue leyendo la vieja sin cortes.
pub fn instrumental_path(audio: &Path) -> PathBuf {
    let stem = audio.file_stem().unwrap_or_default().to_string_lossy();
    audio.with_file_name(format!("{stem}.instrumental-ai.m4a"))
}

impl Separator {
    pub fn find(bin_dir: &Path) -> Option<Self> {
        let dir = bin_dir.join("separator");
        let exe = dir.join(if cfg!(windows) { "audio-separator.exe" } else { "audio-separator" });
        let model = std::fs::read_to_string(dir.join("model.txt")).map(|s| s.trim().to_string()).unwrap_or_else(|_| DEFAULT_MODEL.into());
        let models = dir.join("models");
        (exe.is_file() && models.join(&model).is_file()).then_some(Self { exe, models, model })
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    /// Separa `audio` y deja `<id>.instrumental-ai.m4a` y `<id>.vocals.m4a` al lado.
    /// De a una canción a la vez: dos separaciones juntas tardan más que en fila
    /// y dejan a la compu sin memoria.
    /// `background`: con prioridad baja (canciones viejas, sin nadie esperando);
    /// si alguien espera la canción, a toda velocidad.
    pub async fn separate(&self, ffmpeg: &Path, audio: &Path, background: bool) -> anyhow::Result<(PathBuf, PathBuf)> {
        static ONE_AT_A_TIME: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
        let _turn = ONE_AT_A_TIME.acquire().await?;
        let tmp = tempfile::tempdir()?;
        // Los nombres de las pistas dependen del modelo ("Other" o "Instrumental").
        let names = r#"{"Vocals":"voz","Instrumental":"musica","Other":"musica"}"#;
        tracing::info!(input = %audio.display(), model = %self.model, "separando la voz con IA");
        let run = if background { low_priority(&self.exe) } else { Command::new(&self.exe) }
            .kill_on_drop(true)
            .arg(audio)
            .args(["--model_filename", &self.model, "--model_file_dir"])
            .arg(&self.models)
            .arg("--output_dir")
            .arg(tmp.path())
            // fp16: casi el doble de rápido y la diferencia no se oye (~65 dB).
            .args(["--output_format", "WAV", "--use_autocast", "--custom_output_names", names, "--log_level", "warning"])
            .output();
        let out = tokio::time::timeout(TIMEOUT, run).await.map_err(|_| anyhow::anyhow!("la separación tardó más de 15 minutos"))??;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            let tail: Vec<&str> = err.lines().rev().take(6).collect();
            anyhow::bail!("audio-separator falló: {}", tail.into_iter().rev().collect::<Vec<_>>().join(" | "));
        }
        let (voz, musica) = (tmp.path().join("voz.wav"), tmp.path().join("musica.wav"));
        if !voz.is_file() || !musica.is_file() {
            anyhow::bail!("audio-separator no dejó las dos pistas en {}", tmp.path().display());
        }
        let (instr, vocals) = (instrumental_path(audio), vocals_path(audio));
        encode(ffmpeg, &musica, &instr).await?;
        encode(ffmpeg, &voz, &vocals).await?;
        Ok((instr, vocals))
    }
}

/// La separación corre en segundo plano mientras alguien canta: con prioridad
/// baja para que el servidor, la TV y el micrófono no se traben.
fn low_priority(exe: &Path) -> Command {
    if cfg!(target_os = "macos") && Path::new("/usr/sbin/taskpolicy").is_file() {
        // Calidad de servicio "background": menos CPU, disco y GPU cuando hay otra cosa.
        let mut c = Command::new("/usr/sbin/taskpolicy");
        c.arg("-b").arg(exe);
        c
    } else if cfg!(unix) && Path::new("/usr/bin/nice").is_file() {
        let mut c = Command::new("/usr/bin/nice");
        c.args(["-n", "15"]).arg(exe);
        c
    } else {
        Command::new(exe)
    }
}

/// WAV → AAC (los WAV de 3 minutos pesan ~30 MB cada uno).
async fn encode(ffmpeg: &Path, wav: &Path, out: &Path) -> anyhow::Result<()> {
    let part = out.with_extension("part.m4a");
    let res = Command::new(ffmpeg)
        .kill_on_drop(true)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(wav)
        .args(["-c:a", "aac", "-b:a", "192k"])
        .arg(&part)
        .output()
        .await?;
    if !res.status.success() {
        anyhow::bail!("ffmpeg falló al guardar {}: {}", out.display(), String::from_utf8_lossy(&res.stderr).trim());
    }
    std::fs::rename(&part, out)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_sit_next_to_the_song() {
        let a = Path::new("/x/songs/abc.m4a");
        assert_eq!(vocals_path(a), Path::new("/x/songs/abc.vocals.m4a"));
        assert_eq!(instrumental_path(a), Path::new("/x/songs/abc.instrumental-ai.m4a"));
    }

    #[test]
    fn not_found_without_model() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("separator/models")).unwrap();
        std::fs::write(dir.path().join("separator/audio-separator"), b"").unwrap();
        assert!(Separator::find(dir.path()).is_none());
        std::fs::write(dir.path().join("separator/models").join(DEFAULT_MODEL), b"x").unwrap();
        assert!(Separator::find(dir.path()).is_some());
    }
}
