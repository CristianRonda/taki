//! Género, año, disco y portada de una canción. Primero lo que trae YouTube; si falta,
//! MusicBrainz (catálogo abierto de música). Nada de esto es obligatorio:
//! si falla, la canción usa el tema Neón Taki y no entra en las décadas.

use serde::Deserialize;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Details {
    /// Etiquetas de género en el orden en que hay que probarlas.
    pub labels: Vec<String>,
    pub year: Option<u16>,
    /// Disco (el oficial más antiguo donde sale la canción).
    pub album: Option<String>,
    /// Portada del disco (Cover Art Archive).
    pub cover_url: Option<String>,
    /// Quiénes la cantan («Aventura», «Don Omar»): si son varios, la canción
    /// tiene varias voces.
    pub artists: Vec<String>,
}

impl Details {
    /// Tema visual (`rock`, `balada`…) y la etiqueta que lo decidió. Si ninguna
    /// tiene tema, devuelve la primera para guardarla como «sin tema».
    pub fn genre(&self) -> (Option<&'static str>, Option<String>) {
        match taki_core::genre::classify(self.labels.iter().map(String::as_str)) {
            Some((theme, label)) => (Some(theme), Some(label)),
            None => (None, self.labels.first().cloned()),
        }
    }
}

pub struct MusicBrainz {
    http: reqwest::Client,
    base: String,
}

#[derive(Deserialize)]
struct RecSearch {
    #[serde(default)]
    recordings: Vec<Recording>,
}

#[derive(Deserialize)]
struct Recording {
    #[serde(default)]
    score: u32,
    #[serde(rename = "first-release-date", default)]
    first_release: Option<String>,
    #[serde(rename = "artist-credit", default)]
    credits: Vec<Credit>,
    #[serde(default)]
    tags: Vec<Tag>,
    #[serde(default)]
    releases: Vec<Release>,
}

#[derive(Deserialize, Debug, Clone)]
struct Release {
    id: String,
    title: String,
    #[serde(default)]
    date: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(rename = "release-group", default)]
    group: Option<ReleaseGroup>,
}

#[derive(Deserialize, Debug, Clone)]
struct ReleaseGroup {
    #[serde(rename = "primary-type", default)]
    primary: Option<String>,
    /// MusicBrainz a veces manda `null` en vez de una lista vacía.
    #[serde(rename = "secondary-types", default)]
    secondary: Option<Vec<String>>,
}

/// El disco que representa a la canción: oficial, álbum (sin recopilaciones ni
/// en vivo) y el más antiguo. Si no hay álbum, un sencillo o EP.
fn pick_release<'a>(releases: impl Iterator<Item = &'a Release>) -> Option<&'a Release> {
    let rank = |r: &Release| {
        let g = r.group.as_ref();
        // Recopilaciones, en vivo, remixes… van después del disco original.
        let plain = g.is_none_or(|g| g.secondary.as_ref().is_none_or(Vec::is_empty));
        let kind = match (g.and_then(|g| g.primary.as_deref()), plain) {
            (Some("Album"), true) => 0,
            (Some("EP") | Some("Single"), true) => 1,
            (Some(_), false) => 2,
            _ => 3,
        };
        let official = if r.status.as_deref() == Some("Official") { 0 } else { 1 };
        (kind, official, r.date.clone().filter(|d| !d.is_empty()).unwrap_or_else(|| "9999".into()))
    };
    releases.min_by_key(|r| rank(r))
}

#[derive(Deserialize)]
struct Credit {
    artist: ArtistRef,
}

#[derive(Deserialize)]
struct ArtistRef {
    id: String,
}

#[derive(Deserialize)]
struct Tag {
    name: String,
    #[serde(default)]
    count: i32,
}

#[derive(Deserialize)]
struct Artist {
    #[serde(default)]
    genres: Vec<Tag>,
    #[serde(default)]
    tags: Vec<Tag>,
}

impl MusicBrainz {
    pub fn new(http: reqwest::Client) -> Self {
        Self { http, base: std::env::var("TAKI_MUSICBRAINZ_URL").unwrap_or_else(|_| "https://musicbrainz.org".into()) }
    }

    /// MusicBrainz responde 503 cuando le llegan muchas consultas (máximo una por
    /// segundo): se espera y se reintenta un par de veces.
    async fn get<T: serde::de::DeserializeOwned>(&self, url: &str, query: &[(&str, &str)]) -> anyhow::Result<T> {
        let mut wait = std::time::Duration::from_millis(1_200);
        for attempt in 0..3 {
            let res = self.http.get(url).query(query).send().await?;
            if res.status() == reqwest::StatusCode::SERVICE_UNAVAILABLE && attempt < 2 {
                tracing::debug!(url, attempt, "MusicBrainz está ocupado; espero y reintento");
                tokio::time::sleep(wait).await;
                wait *= 2;
                continue;
            }
            return Ok(res.error_for_status()?.json().await?);
        }
        unreachable!("el último intento siempre devuelve")
    }

    /// Busca la grabación por artista y título.
    pub async fn details(&self, artist: &str, title: &str) -> anyhow::Result<Details> {
        let q = format!("recording:\"{}\" AND artist:\"{}\"", quote(title), quote(artist));
        let res: RecSearch =
            self.get(&format!("{}/ws/2/recording", self.base), &[("query", q.as_str()), ("fmt", "json"), ("limit", "8")]).await?;
        let good: Vec<&Recording> = res.recordings.iter().filter(|r| r.score >= 80).collect();
        // El año más antiguo entre las coincidencias buenas: las reediciones vienen después.
        let year = good.iter().filter_map(|r| r.first_release.as_deref()).filter_map(parse_year).min();
        let mut labels: Vec<String> = sorted(good.iter().flat_map(|r| r.tags.iter()));
        let release = pick_release(good.iter().flat_map(|r| r.releases.iter()));
        let album = release.map(|r| r.title.clone());
        let cover_url = release.map(|r| format!("https://coverartarchive.org/release/{}/front-250", r.id));
        if let Some(artist_id) = good.first().and_then(|r| r.credits.first()).map(|c| c.artist.id.clone()) {
            // MusicBrainz pide no más de una consulta por segundo.
            tokio::time::sleep(std::time::Duration::from_millis(1_100)).await;
            let a: Artist = self.get(&format!("{}/ws/2/artist/{artist_id}", self.base), &[("inc", "genres+tags"), ("fmt", "json")]).await?;
            labels.extend(sorted(a.genres.iter().chain(a.tags.iter())));
        }
        Ok(Details { labels, year, album, cover_url, artists: vec![] })
    }
}

/// Búsqueda de iTunes (gratis y sin clave): en una consulta trae disco, año,
/// género y portada grande. Es la fuente principal; MusicBrainz completa.
pub struct ITunes {
    http: reqwest::Client,
    base: String,
}

#[derive(Deserialize)]
struct ItSearch {
    #[serde(default)]
    results: Vec<ItTrack>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct ItTrack {
    #[serde(default)]
    artist_name: String,
    #[serde(default)]
    track_name: String,
    #[serde(default)]
    collection_name: Option<String>,
    #[serde(default)]
    release_date: Option<String>,
    #[serde(default)]
    primary_genre_name: Option<String>,
    #[serde(default)]
    artwork_url100: Option<String>,
}

/// Para comparar nombres: sin tildes, sin lo que va entre paréntesis y sin signos.
fn norm(s: &str) -> String {
    let base = crate::ytdlp::strip_noise(s);
    taki_core::genre::fold(&base)
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// «Disco - Single» → «Disco».
fn clean_album(a: &str) -> String {
    a.trim_end_matches(" - Single").trim_end_matches(" - EP").trim().to_string()
}

/// La versión que representa a la canción entre los resultados de iTunes: del
/// mismo artista y título; primero el disco original (no recopilaciones, en vivo
/// ni versiones de cuna), si no el sencillo. El año es el más antiguo de todas.
fn pick_itunes(results: &[ItTrack], artist: &str, title: &str) -> Option<Details> {
    let (a, t) = (norm(artist), norm(title));
    let same: Vec<&ItTrack> = results
        .iter()
        .filter(|r| {
            let (ra, rt) = (norm(&r.artist_name), norm(&r.track_name));
            (ra == a || ra.contains(&a) || a.contains(&ra))
                && !ra.is_empty()
                && (rt == t || rt.starts_with(&t) || t.starts_with(&rt))
                && !rt.is_empty()
        })
        .collect();
    let rank = |r: &&&ItTrack| {
        let c = taki_core::genre::fold(r.collection_name.as_deref().unwrap_or(""));
        let odd = [
            "greatest hits",
            "grandes exitos",
            "exitos",
            "live",
            "en vivo",
            "lullaby",
            "karaoke",
            "hits",
            "best of",
            "lo mejor",
            "coleccion",
            "anthology",
        ]
        .iter()
        .any(|w| c.contains(w));
        let single = c.ends_with(" - single") || c.ends_with(" - ep");
        (odd, single, r.release_date.clone().unwrap_or_else(|| "9999".into()))
    };
    let best = same.iter().min_by_key(rank)?;
    let labels = best.primary_genre_name.iter().cloned().collect();
    if rank(&best).0 {
        // Solo hay recopilaciones o versiones en vivo: el género sirve, pero el
        // disco, el año y la portada serían de otra versión.
        return Some(Details { labels, artists: crate::voices::credited_artists(&best.artist_name), ..Default::default() });
    }
    let originals = same.iter().filter(|r| !rank(r).0);
    let year = originals.filter_map(|r| r.release_date.as_deref()).filter_map(parse_year).min();
    Some(Details {
        artists: crate::voices::credited_artists(&best.artist_name),
        labels,
        year,
        album: best.collection_name.as_deref().map(clean_album),
        cover_url: best.artwork_url100.as_ref().map(|u| u.replace("100x100bb", "600x600bb")),
    })
}

impl ITunes {
    pub fn new(http: reqwest::Client) -> Self {
        Self { http, base: std::env::var("TAKI_ITUNES_URL").unwrap_or_else(|_| "https://itunes.apple.com".into()) }
    }

    /// Busca en la tienda de EE. UU. y, si ahí no está el disco original, en la
    /// de México (tiene más música latina).
    pub async fn details(&self, artist: &str, title: &str) -> anyhow::Result<Option<Details>> {
        let term = format!("{artist} {}", crate::ytdlp::strip_noise(title));
        let mut results = vec![];
        let mut found = None;
        for country in ["US", "MX"] {
            let res: ItSearch = self
                .http
                .get(format!("{}/search", self.base))
                .query(&[("term", term.as_str()), ("entity", "song"), ("limit", "25"), ("country", country)])
                .timeout(std::time::Duration::from_secs(10))
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            results.extend(res.results);
            found = pick_itunes(&results, artist, title);
            if found.as_ref().is_some_and(|d| d.album.is_some()) {
                break;
            }
        }
        Ok(found)
    }
}

/// Todo el catálogo: iTunes primero (disco, año, género, portada) y MusicBrainz
/// para completar géneros y el año más antiguo.
pub struct Catalog {
    pub itunes: ITunes,
    pub musicbrainz: MusicBrainz,
}

impl Catalog {
    pub fn new(http: reqwest::Client) -> Self {
        Self { itunes: ITunes::new(http.clone()), musicbrainz: MusicBrainz::new(http) }
    }

    pub async fn details(&self, artist: &str, title: &str) -> anyhow::Result<Details> {
        let it = match self.itunes.details(artist, title).await {
            Ok(d) => d,
            Err(e) => {
                tracing::warn!(artist, title, error = %format!("{e:#}"), "iTunes no respondió; pruebo con MusicBrainz");
                None
            }
        };
        let mb = self.musicbrainz.details(artist, title).await;
        match (it, mb) {
            (Some(mut d), Ok(m)) => {
                // Las etiquetas de MusicBrainz suelen ser más precisas («bachata» en vez de «Latin»).
                d.labels = m.labels.into_iter().chain(d.labels).collect();
                d.year = match (d.year, m.year) {
                    (Some(a), Some(b)) => Some(a.min(b)),
                    (a, b) => a.or(b),
                };
                d.album = d.album.or(m.album);
                d.cover_url = d.cover_url.or(m.cover_url);
                if d.artists.is_empty() {
                    d.artists = m.artists;
                }
                Ok(d)
            }
            (Some(d), Err(e)) => {
                tracing::debug!(artist, title, error = %format!("{e:#}"), "MusicBrainz no respondió; me quedo con iTunes");
                Ok(d)
            }
            (None, mb) => mb,
        }
    }
}

fn quote(s: &str) -> String {
    s.replace(['"', '\\'], " ")
}

fn sorted<'a>(tags: impl Iterator<Item = &'a Tag>) -> Vec<String> {
    let mut v: Vec<&Tag> = tags.filter(|t| t.count >= 0).collect();
    v.sort_by_key(|t| std::cmp::Reverse(t.count));
    v.into_iter().map(|t| t.name.clone()).collect()
}

/// «1994-05-02» o «1994» → 1994.
pub fn parse_year(s: &str) -> Option<u16> {
    s.get(..4)?.parse().ok().filter(|y| (1900..=2100).contains(y))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn genre_picks_a_theme_or_keeps_the_label() {
        let d = Details { labels: vec!["latin".into(), "Reggaeton".into()], year: Some(2017), ..Default::default() };
        assert_eq!(d.genre(), (Some("urbano"), Some("reggaeton".into())));
        let d = Details { labels: vec!["Bomba del Chota".into()], year: None, ..Default::default() };
        assert_eq!(d.genre().0, Some("andina"));
        let d = Details { labels: vec!["k-pop".into()], year: None, ..Default::default() };
        assert_eq!(d.genre().0, Some("pop"));
        let d = Details { labels: vec!["sanjuanito".into()], year: None, ..Default::default() };
        assert_eq!(d.genre().0, Some("andina"));
        let d = Details { labels: vec!["chillout".into()], year: None, ..Default::default() };
        assert_eq!(d.genre(), (None, Some("chillout".into())));
    }

    #[test]
    fn picks_the_original_album() {
        let rel = |id: &str, kind: &str, sec: &[&str], date: &str| Release {
            id: id.into(),
            title: id.into(),
            date: Some(date.into()),
            status: Some("Official".into()),
            group: Some(ReleaseGroup { primary: Some(kind.into()), secondary: Some(sec.iter().map(|s| s.to_string()).collect()) }),
        };
        let list = [
            rel("grandes-exitos", "Album", &["Compilation"], "2001"),
            rel("sencillo", "Single", &[], "1993"),
            rel("disco", "Album", &[], "1994-05-02"),
            rel("reedicion", "Album", &[], "2014"),
        ];
        assert_eq!(pick_release(list.iter()).unwrap().id, "disco");
        assert_eq!(pick_release(list[..2].iter()).unwrap().id, "sencillo");
        // Lo que de verdad responde MusicBrainz: `null` en las listas vacías.
        let rec: Recording = serde_json::from_str(
            r#"{"score":100,"releases":[{"id":"a","title":"Beyond Idols","date":"2025-08-16","status":"Official","release-group":{"primary-type":"Album","secondary-types":["Compilation"]}},{"id":"b","title":"Lowlife","date":"2023-06-07","status":"Official","release-group":{"primary-type":"Single","secondary-types":null}}]}"#,
        )
        .unwrap();
        assert_eq!(pick_release(rec.releases.iter()).unwrap().title, "Lowlife");
    }

    #[test]
    fn picks_the_itunes_original() {
        let t = |artist: &str, track: &str, album: &str, date: &str, genre: &str| ItTrack {
            artist_name: artist.into(),
            track_name: track.into(),
            collection_name: Some(album.into()),
            release_date: Some(date.into()),
            primary_genre_name: Some(genre.into()),
            artwork_url100: Some(format!("https://x/{album}/100x100bb.jpg")),
        };
        let list = [
            t("Piano Dreamers", "Lowlife (Instrumental)", "Piano Dreamers Perform Yungblud", "2024-03-01T00:00:00Z", "Pop"),
            t("YUNGBLUD", "fleabag", "fleabag - Single", "2021-08-19T00:00:00Z", "Alternative"),
            t("YUNGBLUD", "Lowlife", "Lowlife - Single", "2023-06-07T00:00:00Z", "Alternative"),
            t("YUNGBLUD", "Lowlife", "YUNGBLUD: Greatest Hits", "2025-01-01T00:00:00Z", "Alternative"),
        ];
        let d = pick_itunes(&list, "YUNGBLUD", "Lowlife Sub. Español +").unwrap();
        assert_eq!(d.album.as_deref(), Some("Lowlife"));
        assert_eq!(d.year, Some(2023));
        assert_eq!(d.cover_url.as_deref(), Some("https://x/Lowlife - Single/600x600bb.jpg"));
        assert_eq!(d.genre().0, Some("rock"), "Alternative → rock");
        // El disco gana al sencillo; el año es el más antiguo.
        let list = [
            t("Bronco", "Que No Quede Huella", "Que No Quede Huella - Single", "1990-01-01T00:00:00Z", "Regional Mexican"),
            t("Bronco", "Que No Quede Huella", "Amigo Bronco", "1991-03-01T00:00:00Z", "Regional Mexican"),
        ];
        let d = pick_itunes(&list, "Bronco", "Que No Quede Huella").unwrap();
        assert_eq!((d.album.as_deref(), d.year, d.genre().0), (Some("Amigo Bronco"), Some(1990), Some("ranchera")));
        assert!(pick_itunes(&list, "Selena", "Como La Flor").is_none(), "otro artista no cuenta");
        // Solo una versión en vivo: el género sí, el disco y el año no.
        let list = [t("Cuarteto de Nos", "El Hijo de Hernández", "Sigo Atravesando Puertas (En Vivo)", "2026-01-01T00:00:00Z", "Rock")];
        let d = pick_itunes(&list, "CUARTETO DE NOS", "El Hijo De Hernández").unwrap();
        assert_eq!((d.album.as_deref(), d.year, d.cover_url.as_deref(), d.genre().0), (None, None, None, Some("rock")));
    }

    /// Con internet: `cargo test -p taki-media real_catalog -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn real_catalog() {
        let c = Catalog::new(reqwest::Client::builder().user_agent("Taki/0.1 (karaoke)").build().unwrap());
        for (a, t) in [
            ("YUNGBLUD", "Lowlife"),
            ("YUNGBLUD", "The Funeral"),
            ("Bronco", "Que No Quede Huella"),
            ("Selena", "Como La Flor"),
            ("CUARTETO DE NOS", "El Hijo De Hernández"),
            ("Sin Bandera", "Serenata Rap"),
            ("Aventura", "Ella Y Yo"),
        ] {
            match c.details(a, t).await {
                Ok(d) => {
                    println!("{a} — {t}: disco={:?} año={:?} género={:?} portada={}", d.album, d.year, d.genre(), d.cover_url.is_some())
                }
                Err(e) => println!("{a} — {t}: ERROR {e:#}"),
            }
        }
    }

    #[test]
    fn years() {
        assert_eq!(parse_year("1994-05-02"), Some(1994));
        assert_eq!(parse_year("2003"), Some(2003));
        assert_eq!(parse_year("abc"), None);
        assert_eq!(parse_year("0001"), None);
    }
}
