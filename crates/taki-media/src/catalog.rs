//! Género y año de una canción. Primero lo que trae YouTube; si falta,
//! MusicBrainz (catálogo abierto de música). Nada de esto es obligatorio:
//! si falla, la canción usa el tema Neón Taki y no entra en las décadas.

use serde::Deserialize;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Details {
    /// Etiquetas de género en el orden en que hay que probarlas.
    pub labels: Vec<String>,
    pub year: Option<u16>,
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

    /// Busca la grabación por artista y título.
    pub async fn details(&self, artist: &str, title: &str) -> anyhow::Result<Details> {
        let q = format!("recording:\"{}\" AND artist:\"{}\"", quote(title), quote(artist));
        let res: RecSearch = self
            .http
            .get(format!("{}/ws/2/recording", self.base))
            .query(&[("query", q.as_str()), ("fmt", "json"), ("limit", "8")])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let good: Vec<&Recording> = res.recordings.iter().filter(|r| r.score >= 80).collect();
        // El año más antiguo entre las coincidencias buenas: las reediciones vienen después.
        let year = good.iter().filter_map(|r| r.first_release.as_deref()).filter_map(parse_year).min();
        let mut labels: Vec<String> = sorted(good.iter().flat_map(|r| r.tags.iter()));
        if let Some(artist_id) = good.first().and_then(|r| r.credits.first()).map(|c| c.artist.id.clone()) {
            // MusicBrainz pide no más de una consulta por segundo.
            tokio::time::sleep(std::time::Duration::from_millis(1_100)).await;
            let a: Artist = self
                .http
                .get(format!("{}/ws/2/artist/{artist_id}", self.base))
                .query(&[("inc", "genres+tags"), ("fmt", "json")])
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            labels.extend(sorted(a.genres.iter().chain(a.tags.iter())));
        }
        Ok(Details { labels, year })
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
        let d = Details { labels: vec!["latin".into(), "Reggaeton".into()], year: Some(2017) };
        assert_eq!(d.genre(), (Some("urbano"), Some("reggaeton".into())));
        let d = Details { labels: vec!["Bomba del Chota".into()], year: None };
        assert_eq!(d.genre().0, Some("andina"));
        let d = Details { labels: vec!["k-pop".into()], year: None };
        assert_eq!(d.genre().0, Some("pop"));
        let d = Details { labels: vec!["sanjuanito".into()], year: None };
        assert_eq!(d.genre().0, Some("andina"));
        let d = Details { labels: vec!["chillout".into()], year: None };
        assert_eq!(d.genre(), (None, Some("chillout".into())));
    }

    #[test]
    fn years() {
        assert_eq!(parse_year("1994-05-02"), Some(1994));
        assert_eq!(parse_year("2003"), Some(2003));
        assert_eq!(parse_year("abc"), None);
        assert_eq!(parse_year("0001"), None);
    }
}
