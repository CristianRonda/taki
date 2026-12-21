//! Géneros musicales: a qué tema visual va cada canción y en qué categorías
//! de la noche entra. Los temas vienen del diseño («Temas visuales por género»).

use crate::model::Song;
use serde::Serialize;
use ts_rs::TS;

/// Temas con diseño propio. `neon` es el de siempre.
pub const THEMES: [&str; 11] = ["balada", "andina", "pop", "rock", "rap", "urbano", "salsa", "cumbia", "electronica", "ranchera", "neon"];

/// Palabras que delatan cada tema (sin tildes, en minúsculas). El orden importa:
/// gana el primero que coincide («rock en español» antes que «pop»).
const KEYWORDS: [(&str, &[&str]); 10] = [
    ("andina", &["pasillo", "andin", "sanjuanito", "yarav", "albazo", "folklor", "huayno", "tonada", "bomba del chota"]),
    ("urbano", &["reggaeton", "regueton", "reggaetón", "urbano", "urban", "dembow", "trap latino", "latin trap", "perreo"]),
    ("salsa", &["salsa", "bachata", "merengue", "timba", "son cubano"]),
    ("cumbia", &["cumbia", "tropical", "chicha", "vallenato", "champeta"]),
    ("ranchera", &["ranchera", "regional mexican", "regional mexicano", "mariachi", "norteno", "banda", "corrido", "grupero"]),
    ("rap", &["hip hop", "hip-hop", "hiphop", "rap", "trap"]),
    ("electronica", &["electronic", "electronica", "edm", "house", "techno", "trance", "dance", "dubstep", "synthwave"]),
    ("rock", &["rock", "metal", "punk", "grunge", "alternative", "alternativo", "indie rock", "ska"]),
    ("balada", &["balada", "ballad", "bolero", "romantic", "romantica", "soft"]),
    ("pop", &["pop", "k-pop", "kpop", "latin pop"]),
];

/// Minúsculas y sin tildes.
pub fn fold(s: &str) -> String {
    s.chars()
        .flat_map(|c| c.to_lowercase())
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            c => c,
        })
        .collect()
}

/// El tema para una lista de etiquetas de género (de YouTube, MusicBrainz…).
/// Devuelve el tema y la etiqueta que lo decidió; `None` si ninguna encaja.
pub fn classify<'a>(labels: impl IntoIterator<Item = &'a str>) -> Option<(&'static str, String)> {
    let labels: Vec<String> = labels.into_iter().map(fold).filter(|l| !l.trim().is_empty()).collect();
    for (theme, words) in KEYWORDS {
        for l in &labels {
            if words.iter().any(|w| contains_word(l, &fold(w))) {
                return Some((theme, l.clone()));
            }
        }
    }
    None
}

/// `w` aparece en `s` como palabra (para que «rap» no coincida con «trapecio»).
fn contains_word(s: &str, w: &str) -> bool {
    s.match_indices(w).any(|(i, _)| {
        let before = s[..i].chars().next_back();
        let after = s[i + w.len()..].chars().next();
        !before.is_some_and(char::is_alphanumeric) && !after.is_some_and(char::is_alphanumeric)
    })
}

/// Categorías que el anfitrión elige para la noche.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Category {
    pub id: &'static str,
    pub label: &'static str,
}

pub const CATEGORIES: [Category; 10] = [
    Category { id: "mix", label: "Mix de todo" },
    Category { id: "c80", label: "Los 80" },
    Category { id: "c90", label: "Los 90" },
    Category { id: "c00", label: "Los 2000" },
    Category { id: "now", label: "Actuales" },
    Category { id: "regg", label: "Reggaetón" },
    Category { id: "bal", label: "Baladas" },
    Category { id: "rock", label: "Rock en español" },
    Category { id: "sal", label: "Salsa y bachata" },
    Category { id: "mine", label: "Las de nuestra biblioteca" },
];

pub fn is_category(id: &str) -> bool {
    CATEGORIES.iter().any(|c| c.id == id)
}

/// ¿La canción entra en alguna de las categorías? `mix` y `mine` aceptan todo.
pub fn in_categories(song: &Song, cats: &[String], this_year: u16) -> bool {
    if cats.is_empty() {
        return true;
    }
    cats.iter().any(|c| match c.as_str() {
        "mix" | "mine" => true,
        "c80" => song.year.is_some_and(|y| (1980..1990).contains(&y)),
        "c90" => song.year.is_some_and(|y| (1990..2000).contains(&y)),
        "c00" => song.year.is_some_and(|y| (2000..2010).contains(&y)),
        "now" => song.year.is_some_and(|y| y + 5 >= this_year),
        "regg" => song.genre.as_deref() == Some("urbano"),
        "bal" => song.genre.as_deref() == Some("balada"),
        "rock" => song.genre.as_deref() == Some("rock"),
        "sal" => song.genre.as_deref() == Some("salsa"),
        _ => false,
    })
}

/// Clave para reconocer la misma canción aunque venga de otro video:
/// «Queen – Bohemian Rhapsody (Lyrics)» = «QUEEN-bohemian rhapsody».
pub fn song_key(artist: &str, title: &str) -> String {
    let clean = |s: &str| {
        let s = fold(s);
        let mut out = String::new();
        let mut depth = 0;
        for c in s.chars() {
            match c {
                '(' | '[' => depth += 1,
                ')' | ']' => depth = (depth - 1).max(0),
                c if depth == 0 && c.is_alphanumeric() => out.push(c),
                c if depth == 0 && c.is_whitespace() => out.push(' '),
                _ => {}
            }
        }
        let words: Vec<&str> = out
            .split_whitespace()
            .filter(|w| {
                !matches!(*w, "el" | "la" | "los" | "las" | "the" | "official" | "video" | "letra" | "lyrics" | "oficial" | "audio")
            })
            .collect();
        words.join(" ")
    };
    format!("{}|{}", clean(artist), clean(title))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(genre: Option<&str>, year: Option<u16>) -> Song {
        Song {
            id: "x".into(),
            title: "t".into(),
            artist: "a".into(),
            duration_s: 1,
            has_lyrics: true,
            synced_lyrics: true,
            has_instrumental: true,
            genre: genre.map(Into::into),
            genre_label: None,
            year,
        }
    }

    #[test]
    fn classifies_common_labels() {
        assert_eq!(classify(["Reggaeton"]).unwrap().0, "urbano");
        assert_eq!(classify(["Latin", "Rock en Español"]).unwrap().0, "rock");
        assert_eq!(classify(["Pasillo ecuatoriano"]).unwrap().0, "andina");
        assert_eq!(classify(["Hip Hop/Rap"]).unwrap().0, "rap");
        assert_eq!(classify(["Pop", "Bachata"]).unwrap().0, "salsa", "bachata gana sobre pop");
        assert_eq!(classify(["Música"]), None);
        assert_eq!(classify(["trapecio"]), None, "palabras completas");
    }

    #[test]
    fn categories_filter_by_decade_and_genre() {
        let cats = |c: &[&str]| c.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(in_categories(&song(None, None), &cats(&["mix"]), 2026));
        assert!(in_categories(&song(None, Some(1994)), &cats(&["c90"]), 2026));
        assert!(!in_categories(&song(None, Some(2004)), &cats(&["c90"]), 2026));
        assert!(in_categories(&song(None, Some(2023)), &cats(&["now"]), 2026));
        assert!(in_categories(&song(Some("urbano"), None), &cats(&["c80", "regg"]), 2026));
        assert!(!in_categories(&song(Some("pop"), Some(2010)), &cats(&["bal", "rock"]), 2026));
    }

    #[test]
    fn same_song_from_different_videos() {
        assert_eq!(song_key("Queen", "Bohemian Rhapsody (Lyrics)"), song_key("QUEEN", "bohemian rhapsody"));
        assert_eq!(song_key("El Cuarteto de Nos", "El Hijo de Hernández"), song_key("Cuarteto de Nos", "Hijo De Hernandez"));
        assert_ne!(song_key("Queen", "Bohemian Rhapsody"), song_key("Queen", "Under Pressure"));
    }
}
