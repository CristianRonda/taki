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

/// `PATH` para los programas que Taki lanza (instaladores, audio-separator, Python).
///
/// Al abrir Taki desde el Finder, macOS le da un `PATH` mínimo (`/usr/bin:/bin:…`): sin
/// la carpeta `bin` de Taki ni Homebrew. audio-separator busca `ffmpeg` solo en el
/// `PATH` y fallaba con «FFmpeg is not installed» aunque Taki lo tuviera. Primero van
/// `first` (la carpeta del ffmpeg que usa Taki, la carpeta `bin`), después Homebrew y
/// al final el `PATH` que ya había, sin repetir.
pub fn child_path(first: &[&Path]) -> std::ffi::OsString {
    let mut dirs: Vec<PathBuf> = first.iter().map(|p| p.to_path_buf()).collect();
    if cfg!(target_os = "macos") {
        dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|d| !d.as_os_str().is_empty() && seen.insert(d.clone()));
    std::env::join_paths(dirs).unwrap_or_default()
}

/// Un programa pesado (quitar la voz, Whisper, ffmpeg, reconocer voces) con
/// prioridad baja.
///
/// Medido en una Mac M5: quitar la voz deja la GPU al 100 % unos 55 s por canción
/// y Whisper al 95 % otros 25 s; con prioridad normal, la compu entera se ponía
/// lenta mientras se preparaban canciones. Con prioridad baja tardan lo mismo si
/// la compu está libre (69 s contra 67 s, 27 s contra 28 s), y si alguien la usa,
/// sus apps y la pantalla van primero.
/// - Mac: `taskpolicy -b` (calidad de servicio «background»: CPU, disco y GPU).
/// - Linux: `nice`.
/// - Windows: prioridad «por debajo de lo normal».
pub fn heavy(exe: impl AsRef<std::ffi::OsStr>) -> Command {
    let exe = exe.as_ref();
    #[cfg(target_os = "macos")]
    {
        const TASKPOLICY: &str = "/usr/sbin/taskpolicy";
        if Path::new(TASKPOLICY).is_file() {
            let mut c = Command::new(TASKPOLICY);
            c.arg("-b").arg(exe);
            return c;
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        const NICE: &str = "/usr/bin/nice";
        if Path::new(NICE).is_file() {
            let mut c = Command::new(NICE);
            c.args(["-n", "10"]).arg(exe);
            return c;
        }
    }
    #[allow(unused_mut)]
    let mut c = Command::new(exe);
    #[cfg(windows)]
    {
        const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
        c.creation_flags(BELOW_NORMAL_PRIORITY_CLASS);
    }
    c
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

#[cfg(test)]
mod child_path_tests {
    use super::child_path;
    use std::path::{Path, PathBuf};

    #[test]
    fn taki_folders_go_first_and_nothing_repeats() {
        let bin = Path::new("/datos/Taki/bin");
        let paths: Vec<PathBuf> = std::env::split_paths(&child_path(&[bin, bin])).collect();
        assert_eq!(paths[0], bin, "primero la carpeta de Taki");
        assert_eq!(paths.iter().filter(|p| p.as_path() == bin).count(), 1, "sin repetir");
        if cfg!(target_os = "macos") {
            assert!(paths.contains(&PathBuf::from("/opt/homebrew/bin")), "Homebrew aunque el Finder no lo pase");
        }
    }
}

#[cfg(test)]
mod heavy_tests {
    use super::heavy;

    #[test]
    fn heavy_programs_run_with_low_priority() {
        let c = heavy("whisper-cli");
        let std = c.as_std();
        let args: Vec<_> = std.get_args().map(|a| a.to_string_lossy().to_string()).collect();
        if cfg!(target_os = "macos") {
            assert_eq!(std.get_program(), "/usr/sbin/taskpolicy");
            assert_eq!(args, ["-b", "whisper-cli"]);
        } else if cfg!(unix) && std::path::Path::new("/usr/bin/nice").is_file() {
            assert_eq!(std.get_program(), "/usr/bin/nice");
            assert_eq!(args, ["-n", "10", "whisper-cli"]);
        } else {
            assert_eq!(std.get_program(), "whisper-cli");
        }
    }

    /// De verdad baja la prioridad. En la Mac `taskpolicy -b` no toca el «nice»: la
    /// prioridad del planificador baja de 31 (normal) a 4 (fondo).
    #[cfg(unix)]
    #[tokio::test]
    async fn the_child_really_gets_lower_priority() {
        let out = heavy("/bin/sh").args(["-c", "ps -o pri=,nice= -p $$"]).output().await.unwrap();
        let got: Vec<i32> = String::from_utf8_lossy(&out.stdout).split_whitespace().map(|x| x.parse().unwrap()).collect();
        if cfg!(target_os = "macos") {
            assert!(got[0] < 31, "prioridad del hijo: {got:?}");
        } else {
            assert!(got[1] > 0, "nice del hijo: {got:?}");
        }
    }
}
