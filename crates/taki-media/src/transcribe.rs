//! Letra sincronizada con IA cuando LRCLIB no tiene la canción:
//! 1. Groq (Whisper en la nube, rápido) si hay API key en el llavero.
//! 2. whisper.cpp en esta compu (más lento) si está instalado.

use crate::lyrics::Lyrics;
use serde::Deserialize;
use std::path::{Path, PathBuf};
use taki_core::LyricLine;

const KEYRING_SERVICE: &str = "Taki";
const KEYRING_USER: &str = "groq-api-key";

/// Variable para pruebas y Docker (donde no hay llavero).
const KEY_ENV: &str = "TAKI_GROQ_KEY";

/// Lo que se leyó del llavero (`None`: todavía no se pudo leer).
static KEY_CACHE: std::sync::Mutex<Option<KeyRead>> = std::sync::Mutex::new(None);
/// Tras un error del llavero (en macOS: «Denegar», o el aviso que se cerró) se vuelve a
/// probar pasado este rato. Antes el error se guardaba como «no hay key» hasta cerrar
/// Taki y la key parecía perdida aunque seguía en el llavero.
const KEYRING_RETRY: std::time::Duration = std::time::Duration::from_secs(5 * 60);

#[derive(Clone, Debug)]
enum KeyRead {
    /// El llavero contestó: la key, o que no hay ninguna guardada.
    Answered(Option<String>),
    /// El llavero dio un error: se vuelve a leer después de `KEYRING_RETRY`.
    Failed(std::time::Instant),
}

/// Qué se devuelve con lo que hay guardado y si hay que volver a leer el llavero.
fn cached(read: Option<&KeyRead>, now: std::time::Instant) -> Option<Option<String>> {
    match read? {
        KeyRead::Answered(v) => Some(v.clone()),
        KeyRead::Failed(at) if now.duration_since(*at) < KEYRING_RETRY => Some(None),
        KeyRead::Failed(_) => None,
    }
}

/// Lo que se guarda según lo que contestó el llavero.
fn remember(res: Result<String, keyring::Error>, now: std::time::Instant) -> KeyRead {
    match res {
        Ok(k) => KeyRead::Answered(Some(k).filter(|k| !k.trim().is_empty())),
        Err(keyring::Error::NoEntry) => KeyRead::Answered(None),
        Err(e) => {
            tracing::warn!(error = %e, "no pude leer la key de Groq del llavero: se vuelve a probar en unos minutos");
            KeyRead::Failed(now)
        }
    }
}
/// Hay una lectura del llavero esperando respuesta (en macOS, quizá el aviso de «Permitir»).
static KEY_READING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Cuánto se espera al llavero antes de seguir sin la key.
const KEYRING_WAIT: std::time::Duration = std::time::Duration::from_secs(3);

/// La key de Groq: de `TAKI_GROQ_KEY` o del llavero del sistema.
///
/// El llavero se lee una sola vez. En macOS, tras actualizar Taki, el sistema
/// pregunta si lo deja leer y la lectura se queda esperando a que alguien toque
/// «Permitir»: entonces no se traba a quien pregunta (el Doctor, el servidor)
/// más de unos segundos; la lectura sigue en segundo plano y, cuando llega, queda
/// guardada para la próxima vez.
pub fn groq_key() -> Option<String> {
    if let Ok(k) = std::env::var(KEY_ENV) {
        return Some(k).filter(|k| !k.trim().is_empty());
    }
    if let Some(v) = cached(KEY_CACHE.lock().unwrap_or_else(|e| e.into_inner()).as_ref(), std::time::Instant::now()) {
        return v;
    }
    use std::sync::atomic::Ordering;
    let (tx, rx) = std::sync::mpsc::channel();
    // Una sola lectura a la vez: si ya hay una esperando, no se abre otro aviso.
    if !KEY_READING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || {
            let read =
                remember(keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).and_then(|e| e.get_password()), std::time::Instant::now());
            let v = match &read {
                KeyRead::Answered(v) => v.clone(),
                KeyRead::Failed(_) => None,
            };
            *KEY_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some(read);
            KEY_READING.store(false, Ordering::SeqCst);
            let _ = tx.send(v);
        });
    } else {
        return None;
    }
    match rx.recv_timeout(KEYRING_WAIT) {
        Ok(v) => v,
        Err(_) => {
            tracing::warn!("el llavero no respondió en {} s: ¿macOS está preguntando si deja leer la key de Groq?", KEYRING_WAIT.as_secs());
            None
        }
    }
}

/// El llavero todavía no contesta (normalmente: un aviso de macOS esperando «Permitir»).
pub fn keyring_waiting() -> bool {
    KEY_READING.load(std::sync::atomic::Ordering::SeqCst)
}

/// Guarda la key en el llavero del sistema (o la borra si viene vacía).
pub fn set_groq_key(key: &str) -> anyhow::Result<()> {
    let e = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?;
    if key.trim().is_empty() {
        match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(err) => return Err(err.into()),
        }
    } else {
        e.set_password(key.trim())?;
    }
    *KEY_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some(KeyRead::Answered(Some(key.trim().to_string()).filter(|k| !k.is_empty())));
    Ok(())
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

pub async fn groq(http: &reqwest::Client, key: &str, model: &str, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
    let bytes = tokio::fs::read(audio).await?;
    if bytes.len() > 25 * 1024 * 1024 {
        anyhow::bail!("el audio pesa más de 25 MB (límite de Groq)");
    }
    let name = audio.file_name().unwrap_or_default().to_string_lossy().to_string();
    let form = reqwest::multipart::Form::new()
        .text("model", model.to_string())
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
        let conv = crate::tools::heavy(ffmpeg)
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
        let res = crate::tools::heavy(&self.exe)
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
        let conv = crate::tools::heavy(ffmpeg)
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
        // Una palabra por segmento (-ml 1 -sow) y tiempos por token más precisos
        // (DTW). DTW no funciona con «flash attention» (whisper.cpp lo apaga sin
        // avisar): por eso -nfa. Los tiempos DTW vienen en el JSON completo (-ojf).
        let preset = dtw_preset(&self.model);
        let res = crate::tools::heavy(&self.exe)
            .kill_on_drop(true)
            .arg("-m")
            .arg(&self.model)
            .arg("-f")
            .arg(&wav)
            .args(["-l", lang.unwrap_or("auto"), "-ml", "1", "-sow", "-nfa", "--dtw", &preset, "-ojf", "-of"])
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
        let conv = crate::tools::heavy(ffmpeg)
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
        let res = crate::tools::heavy(&self.exe)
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

/// DTW marca cada palabra un poco tarde (cuando ya sonó su primera sílaba):
/// medido contra letras sincronizadas a mano, restar esto la deja en su lugar.
const DTW_LEAD_MS: u64 = 300;

/// Palabras del JSON de whisper.cpp (`-ml 1`): sin vacíos ni lo que inventa.
/// Con DTW (`-ojf`, `t_dtw` en cada token) el inicio sale de ahí: es donde
/// empieza a sonar la palabra. Sin DTW, el inicio de whisper.cpp viene pegado
/// al final de la palabra anterior y se corrige con [`crate::resync::tighten`].
/// Medido en 25 canciones contra letras hechas a mano: con DTW el error típico
/// de cada línea baja de 0,42 s a 0,20 s.
pub fn parse_words(json: &[u8]) -> Vec<crate::resync::Heard> {
    let Ok(o) = serde_json::from_slice::<CppOut>(json) else { return vec![] };
    let dtw = o.transcription.iter().flat_map(|s| &s.tokens).any(|t| t.t_dtw >= 0);
    let mut words = o
        .transcription
        .into_iter()
        .map(|s| {
            // El primer token de verdad (no `[_BEG_]` ni similares) con tiempo DTW.
            let start = s.tokens.iter().find(|t| !t.text.trim().is_empty() && !t.text.trim_start().starts_with('[') && t.t_dtw >= 0);
            let t_ms = match start {
                Some(t) if dtw => (t.t_dtw as u64 * 10).saturating_sub(DTW_LEAD_MS),
                _ => s.offsets.from,
            };
            crate::resync::Heard { t_ms, word: s.text.trim().to_string(), end_ms: s.offsets.to.map(|e| e.max(t_ms)) }
        })
        .filter(|h| !h.word.is_empty() && !is_hallucination(&h.word))
        .collect::<Vec<_>>();
    if !dtw {
        crate::resync::tighten(&mut words);
    }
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
    /// Solo con `-ojf`.
    #[serde(default)]
    tokens: Vec<CppToken>,
}
#[derive(Deserialize)]
struct CppToken {
    #[serde(default)]
    text: String,
    /// Centésimas de segundo; −1 si no se calculó.
    #[serde(default = "no_dtw")]
    t_dtw: i64,
}
fn no_dtw() -> i64 {
    -1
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
    fn uses_dtw_times_when_there_are() {
        // «Amor» después de una nota larga: whisper.cpp lo pega al final de la
        // anterior (34,18 s); DTW lo oye donde se canta (38,14 s).
        let j = r#"{"transcription":[
            {"offsets":{"from":33630,"to":34180},"text":" tú","tokens":[{"text":"[_BEG_]","t_dtw":-1},{"text":" tú","t_dtw":3320}]},
            {"offsets":{"from":34180,"to":38120},"text":" Amor","tokens":[{"text":" Am","t_dtw":3814},{"text":"or","t_dtw":3830}]}]}"#;
        let w = parse_words(j.as_bytes());
        assert_eq!(w.iter().map(|h| h.t_ms).collect::<Vec<_>>(), [33_200 - DTW_LEAD_MS, 38_140 - DTW_LEAD_MS]);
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

#[cfg(test)]
mod keyring_cache_tests {
    use super::{cached, remember, KeyRead, KEYRING_RETRY};
    use std::time::{Duration, Instant};

    #[test]
    fn an_error_is_not_remembered_as_no_key_forever() {
        let t0 = Instant::now();
        let read = remember(Err(keyring::Error::NoStorageAccess("denegado".into())), t0);
        assert!(matches!(read, KeyRead::Failed(_)));
        // Al rato sigue sin key (no se vuelve a abrir el aviso a cada canción)…
        assert_eq!(cached(Some(&read), t0 + Duration::from_secs(10)), Some(None));
        // …pero pasado el rato se vuelve a leer el llavero.
        assert_eq!(cached(Some(&read), t0 + KEYRING_RETRY + Duration::from_secs(1)), None);
    }

    #[test]
    fn an_answer_is_remembered() {
        let t0 = Instant::now();
        let found = remember(Ok("gsk_123".into()), t0);
        assert_eq!(cached(Some(&found), t0 + KEYRING_RETRY * 10), Some(Some("gsk_123".into())));
        let none = remember(Err(keyring::Error::NoEntry), t0);
        assert_eq!(cached(Some(&none), t0 + KEYRING_RETRY * 10), Some(None));
        assert_eq!(cached(None, t0), None, "sin leer todavía");
    }
}
