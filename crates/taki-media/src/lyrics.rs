//! Letras: LRCLIB (gratis, sin clave) y lector de `.lrc`.

use serde::Deserialize;
use taki_core::LyricLine;

#[derive(Debug, Clone, PartialEq)]
pub struct Lyrics {
    pub lines: Vec<LyricLine>,
    /// `true` si cada línea tiene su tiempo (karaoke de verdad).
    pub synced: bool,
}

/// Lee formato LRC: `[01:02.34] texto`. Acepta varias marcas por línea.
pub fn parse_lrc(src: &str) -> Vec<LyricLine> {
    let mut out = Vec::new();
    for raw in src.lines() {
        let mut rest = raw.trim();
        let mut times = Vec::new();
        while let Some(after) = rest.strip_prefix('[') {
            let Some(end) = after.find(']') else { break };
            if let Some(t) = parse_ts(&after[..end]) {
                times.push(t);
            }
            rest = after[end + 1..].trim_start();
        }
        for t in times {
            out.push(LyricLine { t_ms: t, text: rest.to_string() });
        }
    }
    out.sort_by_key(|l| l.t_ms);
    out
}

fn parse_ts(s: &str) -> Option<u64> {
    let (m, sec) = s.split_once(':')?;
    let m: u64 = m.trim().parse().ok()?;
    let sec: f64 = sec.trim().parse().ok()?;
    Some(m * 60_000 + (sec * 1000.0).round() as u64)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibTrack {
    #[serde(default)]
    synced_lyrics: Option<String>,
    #[serde(default)]
    plain_lyrics: Option<String>,
    #[serde(default)]
    instrumental: bool,
    #[serde(default)]
    duration: Option<f64>,
}

pub struct LrcLib {
    http: reqwest::Client,
    base: String,
}

impl LrcLib {
    pub fn new(http: reqwest::Client) -> Self {
        Self { http, base: std::env::var("TAKI_LRCLIB_URL").unwrap_or_else(|_| "https://lrclib.net".into()) }
    }

    /// Busca la letra. Primero exacto (artista + canción + duración), luego por búsqueda.
    pub async fn find(&self, artist: &str, track: &str, duration_s: u32) -> anyhow::Result<Option<Lyrics>> {
        let exact = self
            .http
            .get(format!("{}/api/get", self.base))
            .query(&[("artist_name", artist), ("track_name", track), ("duration", &duration_s.to_string())])
            .send()
            .await?;
        if exact.status().is_success() {
            if let Some(l) = to_lyrics(exact.json().await?) {
                return Ok(Some(l));
            }
        }
        let q = format!("{artist} {track}");
        let list: Vec<LrcLibTrack> =
            self.http.get(format!("{}/api/search", self.base)).query(&[("q", q.as_str())]).send().await?.error_for_status()?.json().await?;
        // Preferimos letras sincronizadas y de duración parecida (±5 s).
        let close = |t: &LrcLibTrack| t.duration.is_none_or(|d| (d - duration_s as f64).abs() <= 5.0);
        let best = list
            .iter()
            .filter(|t| !t.instrumental)
            .find(|t| t.synced_lyrics.is_some() && close(t))
            .or_else(|| list.iter().find(|t| t.synced_lyrics.is_some()))
            .or_else(|| list.iter().find(|t| t.plain_lyrics.is_some()));
        Ok(best.and_then(|t| {
            to_lyrics(LrcLibTrack {
                synced_lyrics: t.synced_lyrics.clone(),
                plain_lyrics: t.plain_lyrics.clone(),
                instrumental: false,
                duration: None,
            })
        }))
    }
}

fn to_lyrics(t: LrcLibTrack) -> Option<Lyrics> {
    if let Some(s) = t.synced_lyrics.filter(|s| !s.trim().is_empty()) {
        let lines = parse_lrc(&s);
        if !lines.is_empty() {
            return Some(Lyrics { lines, synced: true });
        }
    }
    let plain = t.plain_lyrics.filter(|s| !s.trim().is_empty())?;
    Some(Lyrics { lines: plain.lines().map(|l| LyricLine { t_ms: 0, text: l.trim().to_string() }).collect(), synced: false })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lrc_with_multiple_stamps_and_metadata() {
        let src = "[ar:Juanes]\n[00:12.50]Tengo la camisa negra\n[00:16.00][01:20.00]Hoy mi amor está de luto\n\n[00:20]";
        let l = parse_lrc(src);
        assert_eq!(l.len(), 4);
        assert_eq!(l[0], LyricLine { t_ms: 12_500, text: "Tengo la camisa negra".into() });
        assert_eq!(l[1].t_ms, 16_000);
        assert_eq!(l[2], LyricLine { t_ms: 20_000, text: String::new() });
        assert_eq!(l[3].t_ms, 80_000);
    }

    #[test]
    fn falls_back_to_plain_lyrics() {
        let l =
            to_lyrics(LrcLibTrack { synced_lyrics: None, plain_lyrics: Some("a\nb".into()), instrumental: false, duration: None }).unwrap();
        assert!(!l.synced);
        assert_eq!(l.lines.len(), 2);
    }
}
