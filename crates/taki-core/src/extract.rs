//! Lo curioso de un artículo de Wikipedia, sin IA: se parte en oraciones, cada
//! una gana puntos por lo que suele hacer un buen dato de trivia (años, cifras,
//! «el primero», «inspirada en», premios…) y solo las mejores van a la IA. Así
//! la consulta gasta muchos menos tokens y la cita sigue siendo la frase exacta.

use crate::genre::fold;

/// Secciones que son listas o relleno: nunca dan un dato curioso.
const SKIP_SECTIONS: &[&str] = &[
    "lista de canciones",
    "creditos",
    "personal",
    "referencias",
    "enlaces externos",
    "bibliografia",
    "notas",
    "vease tambien",
    "posicionamiento",
    "listas",
    "certificaciones",
    "formatos",
    "discografia",
    "videografia",
    "filmografia",
    "giras",
    "integrantes",
    "miembros",
];

/// Secciones donde suelen estar las historias.
const GOOD_SECTIONS: &[&str] = &[
    "historia",
    "antecedentes",
    "composicion",
    "grabacion",
    "produccion",
    "recepcion",
    "legado",
    "curiosidades",
    "trivia",
    "biografia",
    "vida",
    "carrera",
    "inicios",
    "polemica",
    "controversia",
    "video",
    "letra",
    "inspiracion",
];

/// Lo que suele tener un dato curioso (ya plegado: sin tildes, en minúsculas).
const CURIOUS: &[&str] = &[
    "primer",
    "unico",
    "unica",
    "record",
    "numero uno",
    "mas vendid",
    "inspir",
    "escribi",
    "escrit",
    "compus",
    "grabo",
    "grabad",
    "premio",
    "grammy",
    "nominad",
    "version",
    "dedic",
    "censur",
    "prohib",
    "polemic",
    "anecdota",
    "curios",
    "originalmente",
    "en realidad",
    "homenaje",
    "platino",
    "millones",
    "exito",
    "debut",
    "colabor",
    "dueto",
    "demanda",
    "plagio",
    "pelicula",
    "telenovela",
    "serie",
    "apodo",
    "nacio",
    "murio",
    "accidente",
    "sorpres",
    "rechaz",
    "estren",
];

/// Una oración del artículo con su sección y su lugar.
#[derive(Debug, Clone, PartialEq)]
struct Sentence<'a> {
    text: &'a str,
    section: Option<&'a str>,
    at: usize,
    score: i32,
}

/// Las oraciones de un párrafo: terminan en «. », «? » o «! » seguido de
/// mayúscula, comilla o signo de apertura, o al final de la línea.
fn sentences(para: &str) -> Vec<&str> {
    let mut out = vec![];
    let mut start = 0;
    let bytes: Vec<(usize, char)> = para.char_indices().collect();
    for (k, &(i, c)) in bytes.iter().enumerate() {
        if !matches!(c, '.' | '?' | '!') {
            continue;
        }
        let (Some(&(_, sp)), Some(&(_, next))) = (bytes.get(k + 1), bytes.get(k + 2)) else { continue };
        if sp == ' ' && (next.is_uppercase() || matches!(next, '«' | '"' | '¿' | '¡')) {
            out.push(para[start..=i].trim());
            start = i + 2;
        }
    }
    let rest = para[start..].trim();
    if !rest.is_empty() {
        out.push(rest);
    }
    out
}

/// El título de una línea «== Historia ==» (o None si no es un título).
fn heading(line: &str) -> Option<&str> {
    let t = line.trim();
    (t.starts_with("==") && t.ends_with("==")).then(|| t.trim_matches('=').trim())
}

fn score(s: &str, section: Option<&str>, first: bool, about: &[String]) -> i32 {
    let f = fold(s);
    let words = s.split_whitespace().count();
    let mut p = 0;
    // Años y cifras: lo concreto se pregunta bien.
    let has_year = f.as_bytes().windows(4).any(|w| (w.starts_with(b"19") || w.starts_with(b"20")) && w.iter().all(u8::is_ascii_digit));
    if has_year {
        p += 2;
    } else if f.chars().any(|c| c.is_ascii_digit()) {
        p += 1;
    }
    p += 2 * CURIOUS.iter().filter(|k| f.contains(*k)).count().min(3) as i32;
    if about.iter().any(|a| f.contains(a.as_str())) {
        p += 2;
    }
    if section.is_some_and(|s| GOOD_SECTIONS.iter().any(|g| fold(s).contains(g))) {
        p += 1;
    }
    // La primera oración casi siempre es la definición («X es una canción de Y»).
    if first {
        p -= 3;
    }
    if words > 45 {
        p -= 1;
    }
    p
}

/// Las mejores oraciones del artículo, en su orden y con su sección, hasta
/// `max_chars`. `about`: título, artista o disco (suman si aparecen). Si nada
/// sirve, el comienzo del texto.
pub fn pick_sentences(text: &str, about: &[&str], max_chars: usize) -> String {
    let about: Vec<String> = about.iter().map(|a| fold(a)).filter(|a| a.chars().count() > 3).collect();
    let mut all: Vec<Sentence> = vec![];
    let mut section: Option<&str> = None;
    let mut skip = false;
    let mut first = true;
    for line in text.lines() {
        if let Some(h) = heading(line) {
            let fh = fold(h);
            skip = SKIP_SECTIONS.iter().any(|s| fh.contains(s));
            section = Some(h);
            continue;
        }
        let line = line.trim();
        if line.is_empty() || skip {
            continue;
        }
        for s in sentences(line) {
            let words = s.split_whitespace().count();
            if !(5..=70).contains(&words) {
                continue;
            }
            let p = score(s, section, first, &about);
            first = false;
            all.push(Sentence { text: s, section, at: all.len(), score: p });
        }
    }
    // Al menos una señal de verdad (la sección sola no basta).
    let mut best: Vec<&Sentence> = all.iter().filter(|s| s.score >= 2).collect();
    best.sort_by(|a, b| b.score.cmp(&a.score).then(a.at.cmp(&b.at)));
    let mut keep: Vec<&Sentence> = vec![];
    let mut used = 0;
    for s in best {
        let n = s.text.len() + 1;
        if used + n > max_chars {
            continue;
        }
        used += n;
        keep.push(s);
    }
    if keep.is_empty() {
        return start_of(text, max_chars);
    }
    keep.sort_by_key(|s| s.at);
    // Con su sección arriba: así la IA (y «de dónde salió») saben de qué parte es.
    let mut out = String::new();
    let mut last: Option<&str> = None;
    for s in keep {
        if s.section != last {
            if let Some(h) = s.section {
                out.push_str(&format!("\n== {h} ==\n"));
            }
            last = s.section;
        }
        out.push_str(s.text);
        out.push('\n');
    }
    out.trim().to_string()
}

/// El comienzo del texto, cortado en un punto o salto de línea.
fn start_of(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let cut = text[..end].rfind(['.', '\n']).map(|i| i + 1).unwrap_or(end);
    text[..cut].to_string()
}

#[cfg(test)]
#[path = "extract_tests.rs"]
mod tests;
