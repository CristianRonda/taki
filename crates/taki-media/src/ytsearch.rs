//! Buscar canciones en YouTube por nombre (sin API key): `yt-dlp` en modo
//! plano (~1 s) y un puntaje para quedarse con la música. Medido con «Cuenta
//! Conmigo», «Bolero Falaz» y «La Flaca»: la versión oficial queda primera o
//! segunda.

use crate::library::fold;
use crate::ytdlp::VideoMeta;
use serde::{Deserialize, Serialize};

/// Un resultado de YouTube.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub id: String,
    /// El título tal como está en YouTube.
    pub video_title: String,
    /// Artista y canción adivinados (como al agregarla).
    pub artist: String,
    pub title: String,
    pub channel: String,
    pub duration_s: u32,
    pub views: Option<u64>,
    pub thumb: String,
    /// Canal del sello (« - Topic»), VEVO, verificado u «oficial».
    pub official: bool,
}

/// Una entrada de `yt-dlp --flat-playlist -J "ytsearchN:…"`.
#[derive(Debug, Deserialize)]
pub struct Entry {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub view_count: Option<u64>,
    #[serde(default)]
    pub live_status: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub channel_is_verified: Option<bool>,
}

#[derive(Deserialize)]
struct Flat {
    #[serde(default)]
    entries: Vec<Entry>,
}

pub fn parse(json: &[u8]) -> Vec<Entry> {
    let mut entries = serde_json::from_slice::<Flat>(json).map(|f| f.entries).unwrap_or_default();
    for e in &mut entries {
        e.title = visible(&e.title);
        e.channel = e.channel.as_deref().map(visible);
    }
    entries
}

/// Sin caracteres invisibles (algunos títulos traen U+2060 y parecidos).
fn visible(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control() && !matches!(*c, '\u{200B}'..='\u{200F}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}'))
        .collect::<String>()
        .trim()
        .to_string()
}

/// Lo que no es la canción: karaokes (Taki quita la voz solo), tutoriales,
/// reacciones, covers, versiones aceleradas, mezclas…
const NOT_THE_SONG: &[&str] = &[
    "karaoke",
    "instrumental",
    "tutorial",
    "como tocar",
    "how to play",
    "reaccion",
    "reaction",
    "podcast",
    "entrevista",
    "interview",
    "cover",
    "8d",
    "sped up",
    "slowed",
    "nightcore",
    "mix",
    "enganchados",
    "full album",
    "album completo",
    "lesson",
    "clase",
    "acordes",
    "chords",
];
const LIVE: &[&str] = &["en vivo", "live", "directo", "concierto", "concert"];

fn words(s: &str) -> Vec<String> {
    fold(s).split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_string).collect()
}

/// `true` si `phrase` aparece como palabras enteras en `hay`.
fn has(hay: &[String], phrase: &str) -> bool {
    let p = words(phrase);
    !p.is_empty() && hay.windows(p.len()).any(|w| w == p.as_slice())
}

/// Puntaje de una entrada para la búsqueda `q` (`None`: no es la canción).
pub fn score(e: &Entry, q: &str) -> Option<f32> {
    let d = e.duration.unwrap_or(0.0);
    if !(90.0..=480.0).contains(&d) || matches!(e.live_status.as_deref(), Some("is_live" | "is_upcoming")) {
        return None;
    }
    if e.url.as_deref().is_some_and(|u| u.contains("/shorts/")) {
        return None;
    }
    let title = words(&e.title);
    let channel_raw = e.channel.clone().unwrap_or_default();
    let channel = fold(&channel_raw);
    // Lo que el usuario escribió no cuenta como «malo» (busca «cover» a propósito).
    let asked = words(q);
    if NOT_THE_SONG.iter().any(|w| has(&title, w) && !has(&asked, w)) {
        return None;
    }
    let mut s = 0.0;
    if channel.ends_with(" - topic") {
        s += 30.0;
    }
    if channel.contains("vevo") || channel.contains("(oficial)") || e.channel_is_verified == Some(true) {
        s += 20.0;
    }
    if ["official", "oficial", "audio"].iter().any(|w| has(&title, w)) {
        s += 10.0;
    }
    if LIVE.iter().any(|w| has(&title, w) && !has(&asked, w)) {
        s -= 25.0;
    }
    if ["letra", "lyric", "lyrics"].iter().any(|w| has(&title, w)) {
        s -= 5.0;
    }
    // Lo que más pesa: que lo buscado (sobre todo el artista) esté en el título o el canal.
    let hay: Vec<String> = title.iter().cloned().chain(words(&channel_raw)).collect();
    let q: Vec<&String> = asked.iter().filter(|w| w.chars().count() > 2).collect();
    if !q.is_empty() {
        s += 25.0 * q.iter().filter(|w| hay.contains(w)).count() as f32 / q.len() as f32;
    }
    s += ((e.view_count.unwrap_or(0) + 1) as f32).log10() * 2.0;
    Some(s)
}

/// Las mejores `n`, de la más probable a la menos.
pub fn rank(entries: Vec<Entry>, q: &str, n: usize) -> Vec<Found> {
    let mut scored: Vec<(f32, Entry)> = entries.into_iter().filter_map(|e| score(&e, q).map(|s| (s, e))).collect();
    scored.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut seen = std::collections::HashSet::new();
    scored
        .into_iter()
        .filter(|(_, e)| seen.insert(e.id.clone()))
        .take(n)
        .map(|(_, e)| {
            let channel = e.channel.clone().unwrap_or_default();
            let meta = VideoMeta { id: e.id.clone(), title: e.title.clone(), channel: Some(channel.clone()), ..Default::default() };
            let (artist, title) = meta.artist_and_track();
            let c = fold(&channel);
            Found {
                official: c.ends_with(" - topic") || c.contains("vevo") || c.contains("(oficial)") || e.channel_is_verified == Some(true),
                thumb: format!("https://i.ytimg.com/vi/{}/mqdefault.jpg", e.id),
                video_title: e.title,
                artist,
                title,
                channel: channel.trim_end_matches(" - Topic").to_string(),
                duration_s: e.duration.unwrap_or(0.0).round() as u32,
                views: e.view_count,
                id: e.id,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(id: &str, title: &str, channel: &str, dur: f64, views: u64) -> Entry {
        Entry {
            id: id.into(),
            title: title.into(),
            channel: Some(channel.into()),
            duration: Some(dur),
            view_count: Some(views),
            live_status: None,
            url: None,
            channel_is_verified: None,
        }
    }

    #[test]
    fn keeps_the_official_song_first_and_drops_what_is_not_the_song() {
        let r = rank(
            vec![
                e("a", "La Flaca - Karaoke", "Karaoke Hits", 260.0, 900_000),
                e("b", "Jarabe De Palo - La Flaca (Letra)", "Letras Fan", 262.0, 5_000_000),
                e("c", "La Flaca", "Jarabe De Palo - Topic", 263.0, 2_000_000),
                e("d", "Santana - La Flaca", "SantanaVEVO", 250.0, 9_000_000),
                e("e", "Jarabe de Palo - La Flaca (En Vivo)", "Jarabe de Palo (Oficial)", 300.0, 1_000_000),
                e("f", "Cómo tocar La Flaca en guitarra", "Clases", 600.0, 50_000),
                e("g", "La Flaca #shorts", "Alguien", 30.0, 1_000),
            ],
            "La Flaca Jarabe de Palo",
            6,
        );
        let ids: Vec<&str> = r.iter().map(|f| f.id.as_str()).collect();
        assert_eq!(ids[0], "c", "{ids:?}");
        assert!(!ids.contains(&"a") && !ids.contains(&"f") && !ids.contains(&"g"), "{ids:?}");
        // En vivo y otro artista quedan, pero más abajo.
        assert!(ids.iter().position(|i| *i == "e") > ids.iter().position(|i| *i == "b"));
        assert_eq!((r[0].artist.as_str(), r[0].title.as_str(), r[0].channel.as_str()), ("Jarabe De Palo", "La Flaca", "Jarabe De Palo"));
        assert!(r[0].official);
    }

    #[test]
    fn invisible_characters_are_removed() {
        let e = parse(r#"{"entries":[{"id":"x","title":"\u2060Como La Flor","channel":"Selena"}]}"#.as_bytes());
        assert_eq!(e[0].title, "Como La Flor");
    }

    #[test]
    fn what_you_ask_for_is_not_thrown_away() {
        let r = rank(vec![e("a", "La Flaca (Cover acústico)", "Alguien", 200.0, 10)], "la flaca cover", 5);
        assert_eq!(r.len(), 1);
    }
}
