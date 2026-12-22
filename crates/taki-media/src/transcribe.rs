//! Letra sincronizada con IA cuando LRCLIB no tiene la canción:
//! 1. Groq (Whisper en la nube, rápido) si hay API key en el llavero.
//! 2. whisper.cpp en esta compu (más lento) si está instalado.

use crate::lyrics::Lyrics;
use serde::Deserialize;
use std::path::{Path, PathBuf};
use taki_core::LyricLine;
use tokio::process::Command;

const KEYRING_SERVICE: &str = "Taki";
const KEYRING_USER: &str = "groq-api-key";

/// Variable para pruebas y Docker (donde no hay llavero).
const KEY_ENV: &str = "TAKI_GROQ_KEY";

pub fn groq_key() -> Option<String> {
    if let Ok(k) = std::env::var(KEY_ENV) {
        return Some(k).filter(|k| !k.trim().is_empty());
    }
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?.get_password().ok().filter(|k| !k.trim().is_empty())
}

/// Guarda la key en el llavero del sistema (o la borra si viene vacía).
pub fn set_groq_key(key: &str) -> anyhow::Result<()> {
    let e = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?;
    if key.trim().is_empty() {
        match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.into()),
        }
    } else {
        Ok(e.set_password(key.trim())?)
    }
}

/// Revisa que la key sirva (lista los modelos de Groq).
pub async fn check_groq_key(http: &reqwest::Client, key: &str) -> anyhow::Result<()> {
    let r = http.get(format!("{}/openai/v1/models", groq_base())).bearer_auth(key.trim()).send().await?;
    if r.status() == reqwest::StatusCode::UNAUTHORIZED {
        anyhow::bail!("Groq dice que esa key no es válida");
    }
    r.error_for_status()?;
    Ok(())
}

fn groq_base() -> String {
    std::env::var("TAKI_GROQ_URL").unwrap_or_else(|_| "https://api.groq.com".into())
}

#[derive(Deserialize)]
struct Verbose {
    #[serde(default)]
    segments: Vec<Segment>,
}

#[derive(Deserialize)]
struct Segment {
    start: f64,
    text: String,
}

pub async fn groq(http: &reqwest::Client, key: &str, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
    let bytes = tokio::fs::read(audio).await?;
    if bytes.len() > 25 * 1024 * 1024 {
        anyhow::bail!("el audio pesa más de 25 MB (límite de Groq)");
    }
    let name = audio.file_name().unwrap_or_default().to_string_lossy().to_string();
    let form = reqwest::multipart::Form::new()
        .text("model", "whisper-large-v3-turbo")
        .text("response_format", "verbose_json")
        .part("file", reqwest::multipart::Part::bytes(bytes).file_name(name));
    let res: Verbose = http
        .post(format!("{}/openai/v1/audio/transcriptions", groq_base()))
        .bearer_auth(key)
        .multipart(form)
        .timeout(std::time::Duration::from_secs(180))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(to_lyrics(res.segments.into_iter().map(|s| ((s.start * 1000.0) as u64, s.text))))
}

/// Modelos de Whisper, del mejor al más básico. El grande (~550 MB) entiende
/// el canto casi sin errores; el base (~150 MB) se equivoca bastante.
pub const MODELS: [&str; 2] = ["ggml-large-v3-turbo-q5_0.bin", "ggml-base.bin"];

/// Nombre del modelo para los tiempos por token de whisper.cpp (`--dtw`).
fn dtw_preset(model: &Path) -> String {
    let stem = model.file_stem().and_then(|s| s.to_str()).unwrap_or("ggml-base");
    let name = stem.trim_start_matches("ggml-");
    let name = name.split("-q").next().unwrap_or(name);
    name.replace('-', ".")
}

/// whisper.cpp instalado por el Doctor (o en el PATH).
pub struct LocalWhisper {
    pub exe: PathBuf,
    pub model: PathBuf,
}

impl LocalWhisper {
    pub fn find(bin_dir: &Path) -> Option<Self> {
        // El grande (large-v3-turbo) si está: entiende mucho mejor el canto.
        let model = MODELS.iter().map(|m| bin_dir.join(m)).find(|p| p.is_file())?;
        let names: &[&str] = if cfg!(windows) { &["whisper-cli.exe", "main.exe"] } else { &["whisper-cli", "whisper-cpp"] };
        // Homebrew no siempre está en el PATH de la app de escritorio.
        let dirs = [bin_dir.to_path_buf(), PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")];
        let local = dirs.iter().flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file());
        let exe = local.or_else(|| {
            let path = std::env::var_os("PATH")?;
            std::env::split_paths(&path).flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file())
        })?;
        Some(Self { exe, model })
    }

    pub async fn transcribe(&self, ffmpeg: &Path, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        let dir = tempdir()?;
        let wav = dir.join("voz.wav");
        let conv = Command::new(ffmpeg)
            .kill_on_drop(true)
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(audio)
            .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
            .arg(&wav)
            .output()
            .await?;
        if !conv.status.success() {
            anyhow::bail!("ffmpeg falló: {}", String::from_utf8_lossy(&conv.stderr).trim());
        }
        let out_base = dir.join("letra");
        let res = Command::new(&self.exe)
            .kill_on_drop(true)
            .arg("-m")
            .arg(&self.model)
            .arg("-f")
            .arg(&wav)
            .args(["-l", "auto", "-oj", "-of"])
            .arg(&out_base)
            .output()
            .await?;
        if !res.status.success() {
            anyhow::bail!("whisper falló: {}", String::from_utf8_lossy(&res.stderr).lines().last().unwrap_or_default());
        }
        let json = tokio::fs::read(out_base.with_extension("json")).await?;
        let _ = tokio::fs::remove_dir_all(&dir).await;
        Ok(parse_whisper_cpp(&json))
    }
}

impl LocalWhisper {
    /// Cada palabra que se oye, con su tiempo (para resincronizar una letra con
    /// el audio). `audio`: mejor la voz separada, sin música.
    /// `lang`: el idioma de la letra (`es`, `en`); sin él Whisper adivina y a
    /// veces confunde el español cantado con portugués.
    pub async fn words(&self, ffmpeg: &Path, audio: &Path, lang: Option<&str>) -> anyhow::Result<Vec<crate::resync::Heard>> {
        let dir = tempdir()?.join("palabras");
        std::fs::create_dir_all(&dir)?;
        let wav = dir.join("voz.wav");
        let conv = Command::new(ffmpeg)
            .kill_on_drop(true)
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(audio)
            .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
            .arg(&wav)
            .output()
            .await?;
        if !conv.status.success() {
            anyhow::bail!("ffmpeg falló: {}", String::from_utf8_lossy(&conv.stderr).trim());
        }
        let out_base = dir.join("palabras");
        // Una palabra por segmento (-ml 1 -sow) y tiempos por token más precisos (DTW).
        let preset = dtw_preset(&self.model);
        let res = Command::new(&self.exe)
            .kill_on_drop(true)
            .arg("-m")
            .arg(&self.model)
            .arg("-f")
            .arg(&wav)
            .args(["-l", lang.unwrap_or("auto"), "-ml", "1", "-sow", "--dtw", &preset, "-oj", "-of"])
            .arg(&out_base)
            .output()
            .await?;
        if !res.status.success() {
            anyhow::bail!("whisper falló: {}", String::from_utf8_lossy(&res.stderr).lines().last().unwrap_or_default());
        }
        let json = tokio::fs::read(out_base.with_extension("json")).await?;
        let _ = tokio::fs::remove_dir_all(&dir).await;
        Ok(parse_words(&json))
    }
}

impl LocalWhisper {
    /// Lo que se canta, en frases con su tiempo (para armar la letra desde el audio).
    pub async fn phrases(&self, ffmpeg: &Path, audio: &Path) -> anyhow::Result<Vec<(u64, String)>> {
        let dir = tempdir()?.join("frases");
        std::fs::create_dir_all(&dir)?;
        let wav = dir.join("voz.wav");
        let conv = Command::new(ffmpeg)
            .kill_on_drop(true)
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(audio)
            .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
            .arg(&wav)
            .output()
            .await?;
        if !conv.status.success() {
            anyhow::bail!("ffmpeg falló: {}", String::from_utf8_lossy(&conv.stderr).trim());
        }
        let out_base = dir.join("frases");
        let res = Command::new(&self.exe)
            .kill_on_drop(true)
            .arg("-m")
            .arg(&self.model)
            .arg("-f")
            .arg(&wav)
            .args(["-l", "auto", "-oj", "-of"])
            .arg(&out_base)
            .output()
            .await?;
        if !res.status.success() {
            anyhow::bail!("whisper falló: {}", String::from_utf8_lossy(&res.stderr).lines().last().unwrap_or_default());
        }
        let json = tokio::fs::read(out_base.with_extension("json")).await?;
        let _ = tokio::fs::remove_dir_all(&dir).await;
        let o: CppOut = serde_json::from_slice(&json)?;
        Ok(o.transcription.into_iter().map(|s| (s.offsets.from, s.text.trim().to_string())).filter(|(_, t)| !t.is_empty()).collect())
    }
}

/// Palabras del JSON de whisper.cpp (`-ml 1`): sin vacíos ni lo que inventa.
pub fn parse_words(json: &[u8]) -> Vec<crate::resync::Heard> {
    let Ok(o) = serde_json::from_slice::<CppOut>(json) else { return vec![] };
    let mut words = o
        .transcription
        .into_iter()
        .map(|s| crate::resync::Heard { t_ms: s.offsets.from, word: s.text.trim().to_string(), end_ms: s.offsets.to })
        .filter(|h| !h.word.is_empty() && !is_hallucination(&h.word))
        .collect::<Vec<_>>();
    crate::resync::tighten(&mut words);
    words
}

fn tempdir() -> anyhow::Result<PathBuf> {
    let d = std::env::temp_dir().join(format!("taki-whisper-{}", std::process::id()));
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

#[derive(Deserialize)]
struct CppOut {
    #[serde(default)]
    transcription: Vec<CppSeg>,
}
#[derive(Deserialize)]
struct CppSeg {
    offsets: CppOffsets,
    text: String,
}
#[derive(Deserialize)]
struct CppOffsets {
    from: u64,
    #[serde(default)]
    to: Option<u64>,
}

pub fn parse_whisper_cpp(json: &[u8]) -> Option<Lyrics> {
    let o: CppOut = serde_json::from_slice(json).ok()?;
    to_lyrics(o.transcription.into_iter().map(|s| (s.offsets.from, s.text)))
}

/// Segmentos → letra. Descarta lo que Whisper inventa en los silencios.
fn to_lyrics(segs: impl Iterator<Item = (u64, String)>) -> Option<Lyrics> {
    let lines: Vec<LyricLine> = segs
        .map(|(t, text)| LyricLine { t_ms: t, text: text.trim().to_string() })
        .filter(|l| !l.text.is_empty() && !is_hallucination(&l.text))
        .collect();
    (lines.len() >= 3).then_some(Lyrics { lines, synced: true, source_duration_s: None, origin: "ia" })
}

pub fn is_hallucination(t: &str) -> bool {
    let l = t.to_lowercase();
    l.starts_with('[') || l.starts_with('(') || l.contains("subtítulos") || l.contains("suscríbete") || l.contains("thanks for watching")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dtw_presets() {
        assert_eq!(dtw_preset(Path::new("/x/ggml-base.bin")), "base");
        assert_eq!(dtw_preset(Path::new("/x/ggml-large-v3-turbo-q5_0.bin")), "large.v3.turbo");
    }

    #[test]
    fn parses_words() {
        let j = r#"{"transcription":[{"offsets":{"from":5200,"to":5500},"text":" Pero"},{"offsets":{"from":5500,"to":5600},"text":" "},{"offsets":{"from":5600,"to":6000},"text":" [Música]"}]}"#;
        let w = parse_words(j.as_bytes());
        assert_eq!(w.len(), 1);
        assert_eq!((w[0].t_ms, w[0].word.as_str()), (5200, "Pero"));
    }

    #[test]
    fn parses_whisper_cpp_json_and_drops_noise() {
        let j = r#"{"transcription":[
            {"offsets":{"from":1200,"to":3000},"text":" Esta noche la ciudad"},
            {"offsets":{"from":3000,"to":5000},"text":" [Música]"},
            {"offsets":{"from":5000,"to":7000},"text":" se enciende"},
            {"offsets":{"from":7000,"to":9000},"text":" y tu voz"},
            {"offsets":{"from":9000,"to":9900},"text":" Subtítulos por la comunidad"}]}"#;
        let l = parse_whisper_cpp(j.as_bytes()).unwrap();
        assert!(l.synced);
        assert_eq!(l.lines.iter().map(|x| x.text.as_str()).collect::<Vec<_>>(), ["Esta noche la ciudad", "se enciende", "y tu voz"]);
        assert_eq!(l.lines[0].t_ms, 1200);
    }

    #[test]
    fn too_little_text_is_no_lyrics() {
        assert!(parse_whisper_cpp(br#"{"transcription":[{"offsets":{"from":0,"to":1},"text":"hola"}]}"#).is_none());
    }
}
