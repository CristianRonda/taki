//! Explorar la biblioteca como en una app de música: filtrar (texto, género,
//! década, año, artista, disco, problemas), ordenar, agrupar y paginar.
//! Todo puro: recibe las filas y devuelve la página.

use crate::library::{AdminRow, Issue};
use serde::{Deserialize, Serialize};
use taki_core::genre::{fold, GenreDef};

/// Lo que pide la pantalla. Todo opcional.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BrowseQuery {
    pub q: Option<String>,
    /// `recent` (por defecto), `title`, `artist`, `year`, `plays`.
    pub sort: Option<String>,
    /// Id del género; `none`: sin género.
    pub genre: Option<String>,
    /// Década (1990) o `0`: sin año.
    pub decade: Option<u16>,
    pub year: Option<u16>,
    pub artist: Option<String>,
    pub album: Option<String>,
    /// Solo las que tienen algo por revisar (`serious`: solo lo grave).
    pub issues: Option<String>,
    pub page: Option<usize>,
    pub size: Option<usize>,
}

pub const DEFAULT_SIZE: usize = 24;
pub const MAX_SIZE: usize = 100;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageInfo {
    pub page: usize,
    pub size: usize,
    pub total: usize,
    pub pages: usize,
}

fn paginate<T>(items: Vec<T>, q: &BrowseQuery) -> (Vec<T>, PageInfo) {
    let size = q.size.unwrap_or(DEFAULT_SIZE).clamp(1, MAX_SIZE);
    let total = items.len();
    let pages = total.div_ceil(size).max(1);
    let page = q.page.unwrap_or(1).clamp(1, pages);
    let items = items.into_iter().skip((page - 1) * size).take(size).collect();
    (items, PageInfo { page, size, total, pages })
}

pub fn serious(i: &Issue) -> bool {
    (is_lyrics(i) && *i != Issue::LyricsUnclear) || matches!(i, Issue::NoisyTitle)
}

/// ¿Es un problema de la letra (pestaña «Letras»)? Los demás van en «Datos».
pub fn is_lyrics(i: &Issue) -> bool {
    lyrics_rank(i).is_some()
}

/// Lo más grave primero, para ordenar la pestaña «Letras».
fn lyrics_rank(i: &Issue) -> Option<u8> {
    Some(match i {
        // Lo que informaron en la noche va primero: alguien ya la sufrió cantando.
        Issue::Reported => 0,
        Issue::LyricsWrong => 1,
        Issue::NoLyrics => 1,
        Issue::LyricsPartial => 2,
        Issue::LyricsOtherVersion => 3,
        Issue::UnsyncedLyrics => 4,
        Issue::LyricsShifted => 5,
        Issue::LyricsUnclear => 6,
        _ => return None,
    })
}

fn words_match(hay: &str, q: &str) -> bool {
    let hay = fold(hay);
    fold(q).split_whitespace().all(|w| hay.contains(w))
}

/// Filtra (todo menos la paginación).
fn filtered(rows: Vec<(AdminRow, Vec<Issue>)>, q: &BrowseQuery) -> Vec<(AdminRow, Vec<Issue>)> {
    let same = |a: &str, b: &str| fold(a.trim()) == fold(b.trim());
    rows.into_iter()
        .filter(|(r, iss)| {
            let s = &r.song;
            q.q.as_deref().is_none_or(|t| words_match(&format!("{} {} {}", s.title, s.artist, s.album.as_deref().unwrap_or("")), t))
                && q.genre.as_deref().is_none_or(|g| if g == "none" { s.style.is_none() } else { s.style.as_deref() == Some(g) })
                && q.decade.is_none_or(|d| if d == 0 { s.year.is_none() } else { s.year.is_some_and(|y| y / 10 * 10 == d) })
                && q.year.is_none_or(|y| s.year == Some(y))
                && q.artist.as_deref().is_none_or(|a| same(&s.artist, a))
                && q.album.as_deref().is_none_or(|a| {
                    if a.is_empty() {
                        s.album.is_none()
                    } else {
                        s.album.as_deref().is_some_and(|b| same(b, a))
                    }
                })
                && match q.issues.as_deref() {
                    Some("serious") => iss.iter().any(serious),
                    Some("lyrics") => iss.iter().any(is_lyrics),
                    Some("data") => iss.iter().any(|i| !is_lyrics(i)),
                    Some(_) => !iss.is_empty(),
                    None => true,
                }
        })
        .collect()
}

/// Canciones filtradas, ordenadas y de a una página.
pub fn browse(rows: Vec<(AdminRow, Vec<Issue>)>, q: &BrowseQuery) -> (Vec<(AdminRow, Vec<Issue>)>, PageInfo) {
    let mut v = filtered(rows, q);
    let key = |s: &str| fold(s);
    match q.sort.as_deref().unwrap_or("recent") {
        "title" => v.sort_by_key(|a| key(&a.0.song.title)),
        "artist" => v.sort_by_key(|a| (key(&a.0.song.artist), key(&a.0.song.title))),
        // Sin año, al final.
        "year" => v.sort_by_key(|r| (r.0.song.year.is_none(), std::cmp::Reverse(r.0.song.year))),
        "plays" => v.sort_by_key(|r| std::cmp::Reverse(r.0.plays)),
        "issues" if q.issues.as_deref() == Some("lyrics") => v.sort_by_key(|r| r.1.iter().filter_map(lyrics_rank).min().unwrap_or(u8::MAX)),
        "issues" => v.sort_by_key(|r| (!r.1.iter().any(serious), std::cmp::Reverse(r.1.len()))),
        _ => v.sort_by(|a, b| b.0.added_at.cmp(&a.0.added_at)),
    }
    paginate(v, q)
}

/// Un grupo (artista, disco, año, género) con cuántas canciones tiene.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    /// Lo que se manda de vuelta como filtro (`artist`, `album`, `year`, `genre`).
    pub key: String,
    pub label: String,
    pub sub: String,
    pub songs: usize,
    pub cover: Option<String>,
    /// Para los géneros: el tema visual (colores).
    pub theme: Option<String>,
}

fn decade_label(y: u16) -> String {
    let d = y / 10 * 10;
    if d < 2000 {
        format!("Los {}", d % 100)
    } else {
        format!("Los {d}")
    }
}

/// Agrupa las canciones (ya filtradas por texto) y pagina los grupos.
/// `by`: `artist`, `album`, `year`, `decade` o `genre`. Lo que no tiene dato va al final.
pub fn groups(rows: Vec<(AdminRow, Vec<Issue>)>, by: &str, defs: &[GenreDef], q: &BrowseQuery) -> (Vec<Group>, PageInfo) {
    let rows = filtered(rows, &BrowseQuery { page: None, size: None, ..q.clone() });
    let mut map: Vec<(String, Group)> = vec![];
    for (r, _) in &rows {
        let s = &r.song;
        let (id, key, label, sub, theme) = match by {
            "album" => match &s.album {
                Some(a) => (format!("{}|{}", fold(a), fold(&s.artist)), a.clone(), a.clone(), s.artist.clone(), None),
                None => ("~".into(), String::new(), "Sin disco".into(), String::new(), None),
            },
            "year" => match s.year {
                Some(y) => (format!("{y}"), y.to_string(), y.to_string(), decade_label(y), None),
                None => ("~".into(), "0".into(), "Sin año".into(), String::new(), None),
            },
            "decade" => match s.year {
                Some(y) => (format!("{}", y / 10 * 10), (y / 10 * 10).to_string(), decade_label(y), String::new(), None),
                None => ("~".into(), "0".into(), "Sin año".into(), String::new(), None),
            },
            "genre" => match s.style.as_deref().and_then(|g| defs.iter().find(|d| d.id == g)) {
                Some(d) => (d.id.clone(), d.id.clone(), d.name.clone(), String::new(), Some(d.theme.clone())),
                None => ("~".into(), "none".into(), "Sin género".into(), String::new(), None),
            },
            _ => (fold(&s.artist), s.artist.clone(), s.artist.clone(), String::new(), None),
        };
        match map.iter_mut().find(|(k, _)| *k == id) {
            Some((_, g)) => {
                g.songs += 1;
                if g.cover.is_none() {
                    g.cover = s.cover.clone();
                }
            }
            None => map.push((id, Group { key, label, sub, songs: 1, cover: s.cover.clone(), theme })),
        }
    }
    let mut groups: Vec<(String, Group)> = map;
    groups.sort_by(|(ka, a), (kb, b)| {
        let missing = (ka == "~").cmp(&(kb == "~"));
        missing.then_with(|| match by {
            "year" | "decade" => kb.cmp(ka),
            _ => fold(&a.label).cmp(&fold(&b.label)),
        })
    });
    paginate(groups.into_iter().map(|(_, g)| g).collect(), q)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use taki_core::Song;

    fn row(
        id: &str,
        title: &str,
        artist: &str,
        album: Option<&str>,
        year: Option<u16>,
        style: Option<&str>,
        added: &str,
    ) -> (AdminRow, Vec<Issue>) {
        let song = Song {
            id: id.into(),
            title: title.into(),
            artist: artist.into(),
            duration_s: 200,
            has_lyrics: true,
            synced_lyrics: true,
            has_instrumental: true,
            genre: None,
            genre_label: None,
            year,
            album: album.map(Into::into),
            cover: None,
            style: style.map(Into::into),
            voices: vec![],
        };
        let issues = if year.is_none() { vec![Issue::NoYear] } else { vec![] };
        let r = AdminRow {
            song,
            plays: 0,
            best_score: None,
            best_by: None,
            added_at: added.into(),
            lyric_lines: 10,
            lyrics_preview: vec![],
            lyrics_offset_ms: None,
            audio: PathBuf::new(),
            labels: vec![],
            has_parts: false,
            lyrics_fp: String::new(),
            review: None,
            report: None,
            lyrics_src_s: None,
            lyrics_by: None,
        };
        (r, issues)
    }

    fn library() -> Vec<(AdminRow, Vec<Issue>)> {
        vec![
            row("1", "Que No Quede Huella", "Bronco", Some("A Todo Galope"), Some(1989), Some("ranchera"), "2026-01-01"),
            row("2", "Como La Flor", "Selena", Some("Entre a Mi Mundo"), Some(1992), Some("cumbia"), "2026-01-03"),
            row("3", "Lowlife", "YUNGBLUD", Some("Lowlife"), Some(2023), Some("rap-rock"), "2026-01-02"),
            row("4", "The Funeral", "yungblud", None, None, None, "2026-01-04"),
        ]
    }

    #[test]
    fn filters_sorts_and_pages() {
        let ids = |v: &[(AdminRow, Vec<Issue>)]| v.iter().map(|r| r.0.song.id.clone()).collect::<Vec<_>>();
        let (v, p) = browse(library(), &BrowseQuery::default());
        assert_eq!(ids(&v), ["4", "2", "3", "1"], "las más nuevas primero");
        assert_eq!((p.total, p.pages), (4, 1));
        let q = |f: fn(&mut BrowseQuery)| {
            let mut q = BrowseQuery::default();
            f(&mut q);
            ids(&browse(library(), &q).0)
        };
        assert_eq!(q(|q| q.sort = Some("title".into())), ["2", "3", "1", "4"]);
        assert_eq!(q(|q| q.sort = Some("year".into())), ["3", "2", "1", "4"], "sin año al final");
        assert_eq!(q(|q| q.decade = Some(1980)), ["1"]);
        assert_eq!(q(|q| q.decade = Some(0)), ["4"]);
        assert_eq!(q(|q| q.genre = Some("cumbia".into())), ["2"]);
        assert_eq!(q(|q| q.genre = Some("none".into())), ["4"]);
        assert_eq!(q(|q| q.artist = Some("YUNGBLUD".into())), ["4", "3"], "sin importar mayúsculas");
        assert_eq!(q(|q| q.q = Some("galope".into())), ["1"], "busca en el disco");
        assert_eq!(q(|q| q.issues = Some("any".into())), ["4"]);
        // Páginas de 3: la 2 tiene la última; una página que no existe da la última.
        let (v, p) = browse(library(), &BrowseQuery { size: Some(3), page: Some(2), ..Default::default() });
        assert_eq!((ids(&v), p.page, p.pages), (vec!["1".to_string()], 2, 2));
        let (_, p) = browse(library(), &BrowseQuery { size: Some(3), page: Some(9), ..Default::default() });
        assert_eq!(p.page, 2);
    }

    #[test]
    fn groups_like_a_music_app() {
        let defs = taki_core::genre::default_genres();
        let labels =
            |by: &str| groups(library(), by, &defs, &BrowseQuery::default()).0.into_iter().map(|g| (g.label, g.songs)).collect::<Vec<_>>();
        assert_eq!(
            labels("artist"),
            [("Bronco".into(), 1), ("Selena".into(), 1), ("YUNGBLUD".into(), 2)],
            "el nombre como aparece primero"
        );
        assert_eq!(labels("album")[3], ("Sin disco".into(), 1));
        assert_eq!(labels("decade"), [("Los 2020".into(), 1), ("Los 90".into(), 1), ("Los 80".into(), 1), ("Sin año".into(), 1)]);
        assert_eq!(labels("genre"), [("Cumbia".into(), 1), ("Ranchera".into(), 1), ("Rap rock".into(), 1), ("Sin género".into(), 1)]);
        let (g, p) = groups(library(), "artist", &defs, &BrowseQuery { size: Some(2), ..Default::default() });
        assert_eq!((g.len(), p.pages), (2, 2));
    }
}
