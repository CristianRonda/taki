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

    /// El programa quedó instalado pero falta el modelo: una instalación que se cortó
    /// (sin internet, la compu se apagó o un módulo de Python que no abría). Se termina
    /// sola al abrir Taki para que nadie tenga que darse cuenta y volver a tocar el botón.
    pub fn half_installed(bin_dir: &Path) -> bool {
        let exe = bin_dir.join("separator").join(if cfg!(windows) { "audio-separator.exe" } else { "audio-separator" });
        exe.is_file() && Self::find(bin_dir).is_none()
    }

    /// La carpeta `bin` de Taki (la del separador está adentro).
    fn bin_dir(&self) -> &Path {
        self.exe.parent().and_then(Path::parent).unwrap_or(Path::new(""))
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
            // audio-separator llama a `ffmpeg` por el PATH: que encuentre el mismo de Taki.
            .env("PATH", crate::tools::child_path(&[ffmpeg.parent().unwrap_or(Path::new("")), self.bin_dir()]))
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
        encode(ffmpeg, &musica, &instr, Track::Instrumental).await?;
        encode(ffmpeg, &voz, &vocals, Track::Vocals).await?;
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

/// Qué pista es: cada una se guarda con la calidad que necesita.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Track {
    /// Lo que suena al cantar: estéreo, como el audio de YouTube (~130 kbps).
    Instrumental,
    /// La voz sola: solo para la voz guía, la melodía y revisar la letra. Mono.
    Vocals,
}

impl Track {
    pub fn kbps(self) -> u32 {
        match self {
            Track::Instrumental => 128,
            Track::Vocals => 64,
        }
    }
    fn args(self) -> Vec<String> {
        let mut a = vec!["-c:a".into(), "aac".into(), "-b:a".into(), format!("{}k", self.kbps())];
        if self == Track::Vocals {
            a.extend(["-ac".into(), "1".into()]);
        }
        a
    }
}

/// WAV → AAC (los WAV de 3 minutos pesan ~30 MB cada uno). Más calidad que
/// el audio de YouTube (~130 kbps) no se oye: solo ocupa espacio.
async fn encode(ffmpeg: &Path, input: &Path, out: &Path, track: Track) -> anyhow::Result<()> {
    let part = out.with_extension("part.m4a");
    let res = Command::new(ffmpeg)
        .kill_on_drop(true)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(input)
        .args(track.args())
        .arg(&part)
        .output()
        .await?;
    if !res.status.success() {
        let _ = std::fs::remove_file(&part);
        anyhow::bail!("ffmpeg falló al guardar {}: {}", out.display(), String::from_utf8_lossy(&res.stderr).trim());
    }
    std::fs::rename(&part, out)?;
    Ok(())
}

/// ¿Esta pista se guardó con más calidad de la que hace falta? (las de antes,
/// a 192 kbps). `duration_s`: lo que dura la canción.
pub fn needs_compact(file: &Path, duration_s: u32, track: Track) -> bool {
    let Ok(meta) = std::fs::metadata(file) else { return false };
    if duration_s == 0 {
        return false;
    }
    let kbps = meta.len() as f64 * 8.0 / 1000.0 / duration_s as f64;
    kbps > track.kbps() as f64 * 1.3
}

/// Vuelve a guardar una pista con la calidad justa. Devuelve cuántos bytes se
/// ahorraron (0 si no hacía falta o no achicó).
pub async fn compact(ffmpeg: &Path, file: &Path, duration_s: u32, track: Track) -> anyhow::Result<u64> {
    if !needs_compact(file, duration_s, track) {
        return Ok(0);
    }
    let before = std::fs::metadata(file)?.len();
    let tmp = file.with_extension("compact.m4a");
    encode(ffmpeg, file, &tmp, track).await?;
    let after = std::fs::metadata(&tmp)?.len();
    if after >= before {
        let _ = std::fs::remove_file(&tmp);
        return Ok(0);
    }
    // Cambio de un golpe: quien lo esté leyendo sigue con el archivo viejo.
    std::fs::rename(&tmp, file)?;
    Ok(before - after)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_which_tracks_are_too_big() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.vocals.m4a");
        // 200 s a ~192 kbps = 4,8 MB.
        std::fs::write(&f, vec![0u8; 4_800_000]).unwrap();
        assert!(needs_compact(&f, 200, Track::Vocals));
        assert!(needs_compact(&f, 200, Track::Instrumental));
        // A 128 kbps ya está bien para la instrumental.
        std::fs::write(&f, vec![0u8; 3_200_000]).unwrap();
        assert!(!needs_compact(&f, 200, Track::Instrumental));
        assert!(!needs_compact(&dir.path().join("no-existe.m4a"), 200, Track::Vocals));
    }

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

#[cfg(test)]
mod half_installed_tests {
    use super::{Separator, DEFAULT_MODEL};

    #[test]
    fn program_without_model_is_half_installed() {
        let bin = tempfile::tempdir().unwrap();
        let dir = bin.path().join("separator");
        assert!(!Separator::half_installed(bin.path()), "sin nada no hay nada que terminar");
        std::fs::create_dir_all(dir.join("models")).unwrap();
        std::fs::write(dir.join(if cfg!(windows) { "audio-separator.exe" } else { "audio-separator" }), "").unwrap();
        assert!(Separator::half_installed(bin.path()), "programa sin modelo");
        std::fs::write(dir.join("models").join(DEFAULT_MODEL), "").unwrap();
        assert!(!Separator::half_installed(bin.path()), "con el modelo ya está lista");
    }
}
