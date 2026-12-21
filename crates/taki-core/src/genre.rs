//! Géneros musicales: a qué tema visual va cada canción y en qué categorías
//! de la noche entra. Los temas vienen del diseño («Temas visuales por género»).

use crate::model::Song;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Temas con diseño propio. `neon` es el de siempre.
pub const THEMES: [&str; 11] = ["balada", "andina", "pop", "rock", "rap", "urbano", "salsa", "cumbia", "electronica", "ranchera", "neon"];

/// Palabras que delatan cada tema (sin tildes, en minúsculas). El orden importa:
/// gana el primero que coincide («rock en español» antes que «pop»).
const KEYWORDS: [(&str, &[&str]); 11] = [
    // Mezclas que llevan el nombre de otro género: «rap rock» es rock, no rap.
    ("rock", &["rap rock", "rap metal", "nu metal", "pop rock", "pop punk"]),
    ("andina", &["pasillo", "andin", "sanjuanito", "yarav", "albazo", "folklor", "huayno", "tonada", "bomba del chota"]),
    ("urbano", &["reggaeton", "regueton", "reggaetón", "urbano", "urban", "dembow", "trap latino", "latin trap", "perreo"]),
    ("salsa", &["salsa", "bachata", "merengue", "timba", "son cubano"]),
    ("cumbia", &["cumbia", "tropical", "chicha", "vallenato", "champeta", "tejano"]),
    (
        "ranchera",
        &[
            "ranchera",
            "regional mexican",
            "regional mexicano",
            "musica mexicana",
            "mariachi",
            "norteno",
            "banda",
            "corrido",
            "grupero",
            "grupera",
        ],
    ),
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

/// Un género de la biblioteca (Bachata, Pasillo, K-pop…): lo que la gente
/// reconoce. Cada uno se ve en la TV con uno de los temas visuales (`THEMES`) y
/// se reconoce solo por sus palabras clave (en las etiquetas de iTunes,
/// MusicBrainz o YouTube).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GenreDef {
    pub id: String,
    pub name: String,
    /// Uno de `THEMES`.
    pub theme: String,
    pub keywords: Vec<String>,
    /// Viene con Taki (se puede editar, no borrar).
    pub builtin: bool,
}

/// Los géneros que trae Taki de fábrica: `(id, nombre, tema, palabras clave)`.
const DEFAULT_GENRES: &[(&str, &str, &str, &[&str])] = &[
    ("pop", "Pop", "pop", &["pop"]),
    ("pop-latino", "Pop latino", "pop", &["pop latino", "latin pop"]),
    ("k-pop", "K-pop", "pop", &["k-pop", "kpop", "k pop"]),
    ("dance-pop", "Dance pop", "pop", &["dance pop", "dance-pop"]),
    ("indie-pop", "Indie pop", "pop", &["indie pop"]),
    ("rnb", "R&B", "pop", &["r&b", "rnb", "rhythm and blues", "contemporary r&b"]),
    ("funk", "Funk", "pop", &["funk"]),
    ("infantil", "Infantil", "pop", &["infantil", "children's music", "children", "kids"]),
    ("rock", "Rock", "rock", &["rock", "classic rock"]),
    ("rock-espanol", "Rock en español", "rock", &["rock en espanol", "rock latino", "latin rock", "rock en español"]),
    ("pop-rock", "Pop rock", "rock", &["pop rock", "pop/rock"]),
    ("alternativo", "Alternativo", "rock", &["alternative", "alternativo", "alternative rock"]),
    ("indie", "Indie", "rock", &["indie", "indie rock"]),
    ("hard-rock", "Hard rock", "rock", &["hard rock"]),
    ("metal", "Metal", "rock", &["metal", "heavy metal", "nu metal", "rap metal"]),
    ("punk", "Punk", "rock", &["punk", "pop punk", "punk rock"]),
    ("grunge", "Grunge", "rock", &["grunge"]),
    ("rap-rock", "Rap rock", "rock", &["rap rock"]),
    ("ska", "Ska", "rock", &["ska"]),
    ("blues", "Blues", "rock", &["blues"]),
    ("hip-hop", "Hip-hop / Rap", "rap", &["hip hop", "hip-hop", "hiphop", "rap", "hip-hop/rap"]),
    ("trap", "Trap", "rap", &["trap"]),
    ("reggaeton", "Reggaetón", "urbano", &["reggaeton", "regueton", "reggaetón", "perreo", "dembow"]),
    ("trap-latino", "Trap latino", "urbano", &["trap latino", "latin trap"]),
    ("urbano", "Urbano latino", "urbano", &["urbano", "urbano latino", "latin urban", "urban latino"]),
    ("salsa", "Salsa", "salsa", &["salsa", "timba", "salsa y tropical"]),
    ("bachata", "Bachata", "salsa", &["bachata"]),
    ("merengue", "Merengue", "salsa", &["merengue"]),
    ("cumbia", "Cumbia", "cumbia", &["cumbia", "chicha", "cumbia villera"]),
    ("vallenato", "Vallenato", "cumbia", &["vallenato"]),
    ("tropical", "Tropical", "cumbia", &["tropical", "musica tropical", "música tropical", "champeta"]),
    ("tejano", "Tejano", "cumbia", &["tejano", "tex-mex"]),
    ("reggae", "Reggae", "cumbia", &["reggae", "roots reggae"]),
    ("ranchera", "Ranchera", "ranchera", &["ranchera"]),
    ("mariachi", "Mariachi", "ranchera", &["mariachi"]),
    ("norteno", "Norteño", "ranchera", &["norteno", "norteña", "norteño"]),
    ("banda", "Banda", "ranchera", &["banda", "banda sinaloense"]),
    ("corridos", "Corridos", "ranchera", &["corrido", "corridos", "corridos tumbados"]),
    (
        "regional-mexicano",
        "Regional mexicano",
        "ranchera",
        &["regional mexican", "regional mexicano", "musica mexicana", "grupero", "grupera"],
    ),
    ("country", "Country", "ranchera", &["country"]),
    ("pasillo", "Pasillo", "andina", &["pasillo"]),
    ("sanjuanito", "Sanjuanito", "andina", &["sanjuanito"]),
    ("andina", "Música andina", "andina", &["andina", "andino", "folklore andino", "huayno", "yaravi", "albazo", "tonada", "folklore"]),
    ("bomba", "Bomba del Chota", "andina", &["bomba del chota"]),
    ("balada", "Balada", "balada", &["balada", "ballad", "romantica", "romantico", "romantic"]),
    ("bolero", "Bolero", "balada", &["bolero"]),
    ("cantautor", "Cantautor", "balada", &["singer/songwriter", "singer-songwriter", "cantautor", "trova", "nueva trova"]),
    ("soul", "Soul", "balada", &["soul"]),
    ("jazz", "Jazz", "balada", &["jazz"]),
    ("bossa-nova", "Bossa nova", "balada", &["bossa nova", "mpb"]),
    ("tango", "Tango", "balada", &["tango"]),
    ("clasica", "Clásica", "balada", &["classical", "clasica", "opera"]),
    ("cristiana", "Cristiana", "balada", &["christian", "cristiana", "gospel", "worship", "alabanza"]),
    ("folk", "Folk", "balada", &["folk"]),
    ("electronica", "Electrónica", "electronica", &["electronic", "electronica", "edm", "dance"]),
    ("house", "House", "electronica", &["house", "deep house"]),
    ("techno", "Techno", "electronica", &["techno"]),
    ("trance", "Trance", "electronica", &["trance"]),
    ("disco", "Disco", "electronica", &["disco", "nu-disco"]),
    ("synth-pop", "Synth-pop", "electronica", &["synthpop", "synth-pop", "synthwave", "new wave"]),
    ("bandas-sonoras", "Bandas sonoras", "neon", &["soundtrack", "banda sonora", "film score", "musicals"]),
];

pub fn default_genres() -> Vec<GenreDef> {
    DEFAULT_GENRES
        .iter()
        .map(|(id, name, theme, kw)| GenreDef {
            id: (*id).into(),
            name: (*name).into(),
            theme: (*theme).into(),
            keywords: kw.iter().map(|k| (*k).into()).collect(),
            builtin: true,
        })
        .collect()
}

/// Id para un género nuevo: «Rock Andino» → «rock-andino».
pub fn genre_id(name: &str) -> String {
    let s: String = fold(name).chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
    s.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-")
}

/// El género que mejor describe las etiquetas. Gana la palabra clave más larga
/// (la más específica): «rap rock» antes que «rap», «pop latino» antes que
/// «pop». Con empate, la etiqueta que vino primero (la más confiable).
/// Devuelve el género y la etiqueta que lo decidió.
pub fn classify_genre<'a, 'b>(labels: impl IntoIterator<Item = &'b str>, defs: &'a [GenreDef]) -> Option<(&'a GenreDef, String)> {
    let labels: Vec<String> = labels.into_iter().map(fold).filter(|l| !l.trim().is_empty()).collect();
    let mut best: Option<(usize, usize, &GenreDef, &String)> = None; // (largo, -etiqueta, género, etiqueta)
    for (li, l) in labels.iter().enumerate() {
        for d in defs {
            for k in &d.keywords {
                let k = fold(k);
                if k.is_empty() || !contains_word(l, &k) {
                    continue;
                }
                let better = match best {
                    None => true,
                    Some((len, idx, ..)) => k.len() > len || (k.len() == len && li < usize::MAX - idx),
                };
                if better {
                    best = Some((k.len(), usize::MAX - li, d, l));
                }
            }
        }
    }
    best.map(|(_, _, d, l)| (d, l.clone()))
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
            album: None,
            cover: None,
            style: None,
            voices: vec![],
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
        assert_eq!(classify(["rap rock", "rock"]).unwrap().0, "rock", "rap rock es rock");
        assert_eq!(classify(["Música Mexicana"]).unwrap().0, "ranchera");
        assert_eq!(classify(["tejano", "pop latino"]).unwrap().0, "cumbia");
    }

    #[test]
    fn the_most_specific_genre_wins() {
        let defs = default_genres();
        let g = |labels: &[&str]| classify_genre(labels.iter().copied(), &defs).map(|(d, _)| d.id.clone());
        assert_eq!(g(&["rap rock", "rock"]).as_deref(), Some("rap-rock"));
        assert_eq!(g(&["Pop Latino"]).as_deref(), Some("pop-latino"));
        assert_eq!(g(&["K-Pop"]).as_deref(), Some("k-pop"));
        assert_eq!(g(&["Música Mexicana"]).as_deref(), Some("regional-mexicano"));
        assert_eq!(g(&["Hip-Hop/Rap"]).as_deref(), Some("hip-hop"));
        assert_eq!(g(&["Soundtrack"]).as_deref(), Some("bandas-sonoras"));
        assert_eq!(g(&["banda sonora"]).as_deref(), Some("bandas-sonoras"), "no es Banda");
        assert_eq!(g(&["Pasillo ecuatoriano"]).as_deref(), Some("pasillo"));
        assert_eq!(g(&["bachata", "pop"]).as_deref(), Some("bachata"));
        assert_eq!(g(&["trapecio"]), None, "palabras completas");
        // Cada género de fábrica usa un tema que existe y su id no se repite.
        let mut ids = std::collections::HashSet::new();
        for d in &defs {
            assert!(THEMES.contains(&d.theme.as_str()), "{} → {}", d.id, d.theme);
            assert!(ids.insert(d.id.clone()), "repetido: {}", d.id);
            assert_eq!(genre_id(&d.id), d.id);
        }
        assert!(defs.len() >= 50);
        // Uno nuevo del usuario se reconoce igual.
        let mut mine = defs.clone();
        mine.push(GenreDef {
            id: genre_id("Rock Andino"),
            name: "Rock Andino".into(),
            theme: "andina".into(),
            keywords: vec!["rock andino".into()],
            builtin: false,
        });
        assert_eq!(classify_genre(["Rock andino ecuatoriano"], &mine).unwrap().0.id, "rock-andino");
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
