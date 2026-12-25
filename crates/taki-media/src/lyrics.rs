//! Letras: LRCLIB (gratis, sin clave) y lector de `.lrc`.

use serde::Deserialize;
use taki_core::LyricLine;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Lyrics {
    pub lines: Vec<LyricLine>,
    /// `true` si cada línea tiene su tiempo (karaoke de verdad).
    pub synced: bool,
    /// Cuánto dura la grabación de donde salieron los tiempos (LRCLIB). Si no
    /// se parece a la del video, la letra es de otra versión (en vivo, dúo…).
    pub source_duration_s: Option<f64>,
    /// De dónde salió: `lrclib`, `ia` (Whisper/Groq), `demo`.
    pub origin: &'static str,
}

/// ¿La letra es de otra versión? Más de 8 s o 6 % de diferencia de duración.
pub fn other_version(song_s: u32, lyrics_s: Option<f64>) -> bool {
    let Some(l) = lyrics_s else { return false };
    let d = (l - song_s as f64).abs();
    song_s > 0 && d > 8.0_f64.max(song_s as f64 * 0.06)
}

/// Una letra de LRCLIB para elegir a mano.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub id: i64,
    pub artist: String,
    pub title: String,
    pub album: Option<String>,
    pub duration_s: Option<f64>,
    pub synced: bool,
    pub preview: Vec<String>,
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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibTrack {
    #[serde(default)]
    id: i64,
    #[serde(default)]
    artist_name: String,
    #[serde(default)]
    track_name: String,
    #[serde(default)]
    album_name: Option<String>,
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
        let list = self.search(&format!("{artist} {track}")).await?;
        Ok(pick_track(&list, duration_s).and_then(|t| to_lyrics(t.clone())))
    }

    async fn search(&self, q: &str) -> anyhow::Result<Vec<LrcLibTrack>> {
        Ok(self.http.get(format!("{}/api/search", self.base)).query(&[("q", q)]).send().await?.error_for_status()?.json().await?)
    }

    /// Las versiones que hay en LRCLIB, para elegir a mano (las de duración más
    /// parecida primero).
    pub async fn candidates(&self, artist: &str, track: &str, duration_s: u32) -> anyhow::Result<Vec<Candidate>> {
        let mut list = self.search(&format!("{artist} {track}")).await?;
        list.retain(|t| !t.instrumental && (t.synced_lyrics.is_some() || t.plain_lyrics.is_some()));
        let diff = |t: &LrcLibTrack| t.duration.map_or(f64::MAX, |d| (d - duration_s as f64).abs());
        list.sort_by(|a, b| b.synced_lyrics.is_some().cmp(&a.synced_lyrics.is_some()).then(diff(a).total_cmp(&diff(b))));
        Ok(list
            .into_iter()
            .take(15)
            .map(|t| Candidate {
                id: t.id,
                artist: t.artist_name.clone(),
                title: t.track_name.clone(),
                album: t.album_name.clone(),
                duration_s: t.duration,
                synced: t.synced_lyrics.is_some(),
                preview: to_lyrics(t)
                    .map(|l| l.lines.into_iter().filter(|x| !x.text.is_empty()).take(3).map(|x| x.text).collect())
                    .unwrap_or_default(),
            })
            .collect())
    }

    /// Las versiones con tiempos que hay en LRCLIB, enteras y en el orden de
    /// [`Self::candidates`] (duración más parecida primero), para calificarlas
    /// contra el audio. Una sola búsqueda: la respuesta ya trae cada letra.
    pub async fn versions(&self, artist: &str, track: &str, duration_s: u32) -> anyhow::Result<Vec<(i64, Lyrics)>> {
        let list = self.search(&format!("{artist} {track}")).await?;
        Ok(synced_versions(list, duration_s))
    }

    /// Una letra de LRCLIB por su número (la que se eligió a mano).
    pub async fn by_id(&self, id: i64) -> anyhow::Result<Option<Lyrics>> {
        let t: LrcLibTrack = self.http.get(format!("{}/api/get/{id}", self.base)).send().await?.error_for_status()?.json().await?;
        Ok(to_lyrics(t))
    }
}

fn to_lyrics(t: LrcLibTrack) -> Option<Lyrics> {
    let source_duration_s = t.duration;
    if let Some(s) = t.synced_lyrics.filter(|s| !s.trim().is_empty()) {
        let lines = parse_lrc(&s);
        if !lines.is_empty() {
            return Some(Lyrics { lines, synced: true, source_duration_s, origin: "lrclib" });
        }
    }
    let plain = t.plain_lyrics.filter(|s| !s.trim().is_empty())?;
    Some(Lyrics {
        lines: plain.lines().map(|l| LyricLine { t_ms: 0, text: l.trim().to_string() }).collect(),
        synced: false,
        source_duration_s,
        origin: "lrclib",
    })
}

/// Cuántas versiones se califican como mucho: calificar es rápido (no pide nada
/// más a internet), pero más allá de esto ya son repeticiones de las mismas.
pub const MAX_VERSIONS: usize = 10;

/// Las sincronizadas de la búsqueda, la de duración más parecida primero, sin
/// repetidas (mucha gente sube la misma letra con los mismos tiempos).
fn synced_versions(list: Vec<LrcLibTrack>, duration_s: u32) -> Vec<(i64, Lyrics)> {
    let diff = |t: &LrcLibTrack| t.duration.map_or(f64::MAX, |d| (d - duration_s as f64).abs());
    let mut list: Vec<LrcLibTrack> =
        list.into_iter().filter(|t| !t.instrumental && t.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty())).collect();
    list.sort_by(|a, b| diff(a).total_cmp(&diff(b)));
    let mut out: Vec<(i64, Lyrics)> = vec![];
    for t in list {
        let id = t.id;
        let Some(l) = to_lyrics(t).filter(|l| l.synced) else { continue };
        if out.iter().any(|(_, o)| o.lines == l.lines) {
            continue;
        }
        out.push((id, l));
        if out.len() >= MAX_VERSIONS {
            break;
        }
    }
    out
}

/// La mejor de la búsqueda: sincronizada y de duración más parecida (la letra de
/// otra versión tiene otros tiempos). Sin sincronizadas, la primera simple.
fn pick_track(list: &[LrcLibTrack], duration_s: u32) -> Option<&LrcLibTrack> {
    let diff = |t: &LrcLibTrack| t.duration.map_or(f64::MAX, |d| (d - duration_s as f64).abs());
    list.iter()
        .filter(|t| !t.instrumental && t.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty()))
        .min_by(|a, b| diff(a).total_cmp(&diff(b)))
        .or_else(|| list.iter().find(|t| t.plain_lyrics.is_some()))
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
        let l = to_lyrics(track(None, Some("a\nb"), None)).unwrap();
        assert!(!l.synced);
        assert_eq!(l.lines.len(), 2);
    }

    fn track(synced: Option<&str>, plain: Option<&str>, duration: Option<f64>) -> LrcLibTrack {
        LrcLibTrack {
            id: 1,
            artist_name: "Bronco".into(),
            track_name: "Nunca Voy a Olvidarte".into(),
            album_name: None,
            synced_lyrics: synced.map(Into::into),
            plain_lyrics: plain.map(Into::into),
            instrumental: false,
            duration,
        }
    }

    #[test]
    fn picks_the_version_with_the_closest_duration() {
        // Lo que tiene LRCLIB para el dúo de 204 s: la de Bronco solo (140 s) y otra de 195 s.
        let list = vec![
            track(Some("[00:04.47]Ay, ay, ay"), None, Some(141.0)),
            track(None, Some("Junté lo más hermoso"), Some(204.0)),
            track(Some("[00:10.00]Junté lo más hermoso"), None, Some(195.0)),
        ];
        let best = pick_track(&list, 204).unwrap();
        assert_eq!(best.duration, Some(195.0), "sincronizada y la más parecida");
        assert_eq!(to_lyrics(best.clone()).unwrap().source_duration_s, Some(195.0));
    }

    #[test]
    fn versions_are_synced_closest_first_and_without_repeats() {
        let list = vec![
            track(Some("[00:04.47]Ay, ay, ay"), None, Some(141.0)),
            track(None, Some("Junté lo más hermoso"), Some(204.0)),
            track(Some("[00:10.00]Junté lo más hermoso"), None, Some(195.0)),
            track(Some("[00:10.00]Junté lo más hermoso"), None, Some(196.0)),
            track(Some("[00:11.00]Junté lo más hermoso"), None, Some(210.0)),
        ];
        let v = synced_versions(list, 204);
        let durations: Vec<Option<f64>> = v.iter().map(|(_, l)| l.source_duration_s).collect();
        assert_eq!(durations, vec![Some(210.0), Some(196.0), Some(141.0)], "sin la simple ni la repetida");
        assert!(v.iter().all(|(_, l)| l.synced));
    }

    #[test]
    fn other_version_by_duration() {
        assert!(!other_version(204, Some(200.0)), "4 s: la misma");
        assert!(!other_version(204, None), "sin dato no se sabe");
        assert!(other_version(204, Some(141.0)));
        assert!(other_version(300, Some(280.0)), "20 s es más de 6 %");
        assert!(!other_version(300, Some(290.0)));
    }
}
