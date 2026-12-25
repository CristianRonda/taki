//! Envoltorio de `yt-dlp`.

use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct VideoMeta {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub artist: Option<String>,
    #[serde(default)]
    pub track: Option<String>,
    #[serde(default)]
    pub uploader: Option<String>,
    #[serde(default)]
    pub channel: Option<String>,
    /// YouTube Music a veces trae el género.
    #[serde(default)]
    pub genre: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub release_year: Option<u32>,
    /// «20030115».
    #[serde(default)]
    pub release_date: Option<String>,
}

impl VideoMeta {
    /// Artista y nombre de la canción. Usa los datos de YouTube Music si
    /// existen; si no, separa títulos tipo "Artista - Canción (Video Oficial)".
    pub fn artist_and_track(&self) -> (String, String) {
        if let (Some(a), Some(t)) = (&self.artist, &self.track) {
            return (first_artist(a), t.clone());
        }
        let clean = strip_noise(&self.title);
        for sep in [" - ", " – ", " — ", " | "] {
            if let Some((a, t)) = clean.split_once(sep) {
                return (a.trim().to_string(), t.trim().to_string());
            }
        }
        // Último recurso: guion sin espacios ("ARTISTA-Canción"), si los dos lados tienen texto.
        if let Some((a, t)) = clean.split_once('-').filter(|(a, t)| !a.trim().is_empty() && !t.trim().is_empty()) {
            return (a.trim().to_string(), t.trim().to_string());
        }
        let who = self.artist.clone().or_else(|| self.channel.clone()).or_else(|| self.uploader.clone()).unwrap_or_default();
        (who.trim_end_matches(" - Topic").trim_end_matches("VEVO").trim().to_string(), clean)
    }
}

impl VideoMeta {
    /// Quiénes la cantan: el campo de artistas de YouTube Music o el «ft.» del título.
    pub fn credits(&self) -> Vec<String> {
        if let Some(a) = &self.artist {
            let v = crate::voices::credited_artists(a);
            if v.len() >= 2 {
                return v;
            }
        }
        let lower = self.title.to_lowercase();
        for m in [" ft. ", " feat. ", " ft ", " feat ", "(ft. ", "(feat. "] {
            if let Some(i) = lower.find(m) {
                let guest: String = self.title[i + m.len()..].chars().take_while(|c| !matches!(c, ')' | ']' | '|' | '/' | '-')).collect();
                let (main, _) = self.artist_and_track();
                let mut v = crate::voices::credited_artists(&main);
                v.extend(crate::voices::credited_artists(guest.trim()));
                v.dedup();
                return v;
            }
        }
        vec![]
    }

    /// Etiquetas que pueden decir el género, en orden de confianza.
    pub fn genre_labels(&self) -> Vec<String> {
        self.genre.iter().cloned().chain(self.tags.iter().take(15).cloned()).collect()
    }
    pub fn year(&self) -> Option<u16> {
        self.release_year
            .and_then(|y| u16::try_from(y).ok())
            .or_else(|| self.release_date.as_deref().and_then(crate::catalog::parse_year))
            .filter(|y| (1900..=2100).contains(y))
    }
}

fn first_artist(a: &str) -> String {
    a.split(',').next().unwrap_or(a).trim().to_string()
}

/// Quita "(Official Video)", "[Lyrics]", "ft. X"… del título.
pub fn strip_noise(title: &str) -> String {
    let mut out = String::new();
    let mut depth = 0i32;
    for c in title.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    // "Canción//Letra//" o "Canción // Sub. Español + Lyrics": lo que va después de
    // la doble barra es ruido (si antes hay algo).
    let out = match out.split_once("//") {
        Some((before, _)) if !before.trim().is_empty() => before.to_string(),
        _ => out.replace("//", " "),
    };
    let out = out.replace(" / ", " ");
    let lower = out.to_lowercase();
    const NOISE: [&str; 16] = [
        " ft.",
        " feat.",
        " ft ",
        " feat ",
        " official",
        " video oficial",
        " vídeo oficial",
        " audio oficial",
        " letra",
        " lyrics",
        " lyric video",
        " sub.",
        " sub ",
        " subtitulad",
        " traducid",
        " traducción",
    ];
    let cut = NOISE.iter().filter_map(|m| lower.find(m)).min().unwrap_or(out.len());
    // Los hashtags de YouTube («Nadie Como Tú #NadieComoTu») no son parte del título.
    let words = out[..cut].split_whitespace().filter(|w| !w.starts_with('#')).collect::<Vec<_>>().join(" ");
    // Sin signos sueltos al final ("Canción +", "Canción -").
    words.trim_end_matches(|c: char| !c.is_alphanumeric() && !")]!?'\"".contains(c)).trim().to_string()
}

pub struct YtDlp {
    pub exe: PathBuf,
}

impl YtDlp {
    fn cmd(&self) -> Command {
        let mut c = Command::new(&self.exe);
        c.kill_on_drop(true).arg("--no-playlist").arg("--no-warnings");
        c
    }

    pub async fn metadata(&self, url: &str) -> anyhow::Result<VideoMeta> {
        tracing::debug!(url, "yt-dlp: pidiendo metadatos");
        let out = self.cmd().args(["--dump-single-json", "--skip-download", url]).output().await?;
        if !out.status.success() {
            anyhow::bail!("yt-dlp no pudo leer el video: {}", last_line(&out.stderr));
        }
        Ok(serde_json::from_slice(&out.stdout)?)
    }

    /// Busca en YouTube sin API key (modo plano, ~1 s): las entradas tal cual,
    /// para ordenarlas con [`crate::ytsearch::rank`].
    pub async fn search(&self, q: &str, n: usize) -> anyhow::Result<Vec<crate::ytsearch::Entry>> {
        let t = std::time::Instant::now();
        let out = Command::new(&self.exe)
            .kill_on_drop(true)
            .args(["--no-warnings", "--flat-playlist", "-J"])
            .arg(format!("ytsearch{n}:{q}"))
            .output()
            .await?;
        if !out.status.success() {
            anyhow::bail!("yt-dlp no pudo buscar: {}", last_line(&out.stderr));
        }
        let entries = crate::ytsearch::parse(&out.stdout);
        tracing::debug!(q, found = entries.len(), ms = t.elapsed().as_millis() as u64, "yt-dlp: búsqueda");
        Ok(entries)
    }

    /// La dirección directa del audio de un video (vence en unas horas y está
    /// atada a la IP de esta compu: la usa el servidor, no el celular).
    pub async fn audio_url(&self, id: &str) -> anyhow::Result<String> {
        let url = format!("https://www.youtube.com/watch?v={id}");
        let out = self.cmd().args(["-g", "-f", "bestaudio[ext=m4a]/bestaudio", &url]).output().await?;
        if !out.status.success() {
            anyhow::bail!("yt-dlp no pudo leer el audio: {}", last_line(&out.stderr));
        }
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .find(|l| l.starts_with("http"))
            .map(str::to_string)
            .ok_or_else(|| anyhow::anyhow!("yt-dlp no devolvió la dirección del audio"))
    }

    /// Baja solo el audio a `dest_dir/<id>.<ext>` e informa el progreso (0–100).
    pub async fn download_audio(&self, id: &str, dest_dir: &Path, mut on_pct: impl FnMut(u8)) -> anyhow::Result<PathBuf> {
        let template = dest_dir.join(format!("{id}.%(ext)s"));
        let url = format!("https://www.youtube.com/watch?v={id}");
        tracing::info!(id, "yt-dlp: descargando audio");
        let mut child = self
            .cmd()
            .args(["-f", "bestaudio[ext=m4a]/bestaudio", "--newline", "--no-part", "-o"])
            .arg(&template)
            .args(["--print", "after_move:filepath", &url])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let stdout = child.stdout.take().expect("stdout");
        let stderr = child.stderr.take().expect("stderr");
        let err_task = tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            let mut all = Vec::new();
            while let Ok(Some(l)) = lines.next_line().await {
                tracing::debug!(target: "taki_media::ytdlp", "{l}");
                all.push(l);
            }
            all
        });
        let mut lines = BufReader::new(stdout).lines();
        let mut path = None;
        while let Some(l) = lines.next_line().await? {
            if let Some(p) = parse_progress(&l) {
                on_pct(p);
            } else if !l.starts_with('[') && !l.trim().is_empty() {
                path = Some(PathBuf::from(l.trim()));
            }
        }
        let status = child.wait().await?;
        let errs = err_task.await.unwrap_or_default();
        if !status.success() {
            anyhow::bail!("yt-dlp falló al descargar: {}", errs.last().cloned().unwrap_or_default());
        }
        path.filter(|p| p.is_file()).ok_or_else(|| anyhow::anyhow!("yt-dlp terminó pero no dejó el archivo"))
    }
}

/// `[download]  42.7% of 3.2MiB at 1.1MiB/s ETA 00:02` → 42
pub fn parse_progress(line: &str) -> Option<u8> {
    let rest = line.strip_prefix("[download]")?.trim_start();
    let pct = rest.split('%').next()?.trim().parse::<f32>().ok()?;
    Some(pct.clamp(0.0, 100.0) as u8)
}

fn last_line(b: &[u8]) -> String {
    String::from_utf8_lossy(b).lines().rfind(|l| !l.trim().is_empty()).unwrap_or("sin detalle").to_string()
}

#[cfg(test)]
mod tests {

    #[test]
    fn drops_hashtags_from_the_title() {
        assert_eq!(strip_noise("Nadie Como Tú #NadieComoTu"), "Nadie Como Tú");
        assert_eq!(strip_noise("#1 en ventas"), "en ventas");
    }

    use super::*;

    fn meta(title: &str) -> VideoMeta {
        VideoMeta {
            id: "x".into(),
            title: title.into(),
            duration: None,
            artist: None,
            track: None,
            uploader: Some("Juanes".into()),
            channel: None,
            ..Default::default()
        }
    }

    #[test]
    fn genre_and_year_from_youtube_music() {
        let m = VideoMeta {
            genre: Some("Rock".into()),
            tags: vec!["rock en español".into()],
            release_date: Some("19940115".into()),
            ..meta("x")
        };
        assert_eq!(m.genre_labels(), ["Rock", "rock en español"]);
        assert_eq!(m.year(), Some(1994));
        assert_eq!(VideoMeta { release_year: Some(2003), ..meta("x") }.year(), Some(2003));
    }

    #[test]
    fn splits_artist_and_track() {
        assert_eq!(meta("Juanes - La Camisa Negra (Official Video)").artist_and_track(), ("Juanes".into(), "La Camisa Negra".into()));
        assert_eq!(meta("Shakira – Hips Don't Lie ft. Wyclef Jean").artist_and_track(), ("Shakira".into(), "Hips Don't Lie".into()));
        assert_eq!(meta("La Camisa Negra [Letra]").artist_and_track(), ("Juanes".into(), "La Camisa Negra".into()));
        // Títulos de canales de letras: guion sin espacios y «//Letra//».
        assert_eq!(
            meta("CUARTETO DE NOS-El Hijo De Hernández//Letra//").artist_and_track(),
            ("CUARTETO DE NOS".into(), "El Hijo De Hernández".into())
        );
        assert_eq!(meta("Juanes - La Camisa Negra / Lyrics").artist_and_track(), ("Juanes".into(), "La Camisa Negra".into()));
        // Canales de traducciones: «Sub. Español», «Traducida», «+ Lyrics».
        assert_eq!(
            meta("YUNGBLUD — Lowlife // Sub. Español + Lyrics & Vídeo Oficial").artist_and_track(),
            ("YUNGBLUD".into(), "Lowlife".into())
        );
        assert_eq!(meta("Queen - Bohemian Rhapsody Sub. Español +").artist_and_track(), ("Queen".into(), "Bohemian Rhapsody".into()));
        assert_eq!(meta("Adele - Hello Traducida al español").artist_and_track(), ("Adele".into(), "Hello".into()));
        let mut m = meta("whatever");
        m.artist = Some("Bad Bunny, Rauw".into());
        m.track = Some("Party".into());
        assert_eq!(m.artist_and_track(), ("Bad Bunny".into(), "Party".into()));
    }

    #[test]
    fn credits_from_the_title_or_the_artist_field() {
        assert_eq!(meta("Aventura - Ella y Yo (ft. Don Omar)").credits(), ["Aventura", "Don Omar"]);
        let mut m = meta("Ella y Yo");
        m.artist = Some("Aventura, Don Omar".into());
        assert_eq!(m.credits(), ["Aventura", "Don Omar"]);
        assert!(meta("Juanes - La Camisa Negra").credits().is_empty());
    }

    #[test]
    fn parses_progress_lines() {
        assert_eq!(parse_progress("[download]  42.7% of 3.2MiB at 1.1MiB/s ETA 00:02"), Some(42));
        assert_eq!(parse_progress("[download] 100% of 3.2MiB"), Some(100));
        assert_eq!(parse_progress("[download] Destination: x.m4a"), None);
        assert_eq!(parse_progress("[youtube] abc: Downloading"), None);
    }
}
