//! Revisión de letras: ¿la letra es la que se canta y sale en su momento?
//!
//! Compara la letra (con el desfase que ve quien canta) con las palabras que
//! oye Whisper en la voz separada, con el mismo alineador de `resync`:
//! 1. Qué parte de las palabras de la letra se oye en el audio: si es muy poca,
//!    la letra es de otra canción.
//! 2. Para cada línea, cuánto antes o después se canta su primera palabra. La
//!    mediana dice si toda la letra está corrida lo mismo (se arregla
//!    corriéndola); si las líneas no calzan ni corrigiendo eso, los tiempos son
//!    de otra versión.

use crate::resync::{align, words, Heard};
use serde::{Deserialize, Serialize};
use taki_core::LyricLine;

/// Qué se encontró.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    /// Se canta como está.
    Ok,
    /// La letra es la correcta pero toda va corrida lo mismo.
    Shifted,
    /// Las palabras son las correctas pero los tiempos son de otra versión.
    OtherVersion,
    /// Solo una parte de la letra se oye en el audio.
    Partial,
    /// Casi nada de la letra se oye: es de otra canción.
    Wrong,
    /// Whisper no entendió la voz (oyó muy poco, o lo mismo repetido): hay que
    /// escucharla a mano.
    Unclear,
}

impl Verdict {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Shifted => "shifted",
            Self::OtherVersion => "otherVersion",
            Self::Partial => "partial",
            Self::Wrong => "wrong",
            Self::Unclear => "unclear",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        [Self::Ok, Self::Shifted, Self::OtherVersion, Self::Partial, Self::Wrong, Self::Unclear].into_iter().find(|v| v.as_str() == s)
    }
}

/// El resultado de revisar una letra.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub verdict: Verdict,
    /// Parte de las palabras de la letra que se oyen en el audio (0–1).
    pub matched: f32,
    /// Cuánto habría que correr toda la letra (ms; negativo = antes).
    pub shift_ms: Option<i64>,
    /// Parte de las líneas que hoy salen en su momento (0–1).
    pub on_time: Option<f32>,
    /// La primera línea que sale fuera de su momento (ms, como se ve al cantar):
    /// desde ahí conviene escuchar.
    pub first_bad_ms: Option<u64>,
}

/// Menos que esto: la letra es de otra canción.
pub const WRONG_BELOW: f32 = 0.35;
/// Menos que esto: se oye solo una parte.
pub const PARTIAL_BELOW: f32 = 0.6;
/// Con al menos esta parte de las líneas en su momento, se canta bien.
pub const OK_ON_TIME: f32 = 0.75;
/// Lo que puede adelantarse o atrasarse una línea sin que se note.
pub const LINE_TOLERANCE_MS: i64 = 1_000;
/// Correr menos que esto no vale la pena.
pub const MIN_SHIFT_MS: i64 = 400;
/// Hacen falta al menos estas líneas encontradas para opinar de los tiempos.
const MIN_LINES: usize = 6;

/// Revisa `lines` (con el desfase ya aplicado) contra lo que oyó Whisper.
/// `None` si no hay nada que revisar (letra vacía o Whisper no oyó nada).
pub fn review(lines: &[LyricLine], heard: &[Heard]) -> Option<Review> {
    let lines: Vec<&LyricLine> = lines.iter().filter(|l| !l.text.trim().is_empty()).collect();
    if lines.is_empty() {
        return None;
    }
    let unclear = Review { verdict: Verdict::Unclear, matched: 0.0, shift_ms: None, on_time: None, first_bad_ms: None };
    if heard.len() < MIN_HEARD {
        return Some(unclear);
    }
    let r = compare(&lines, heard)?;
    // Con poca variedad puede ser Whisper repitiendo lo que se inventa… o un
    // coro que se repite mucho. Si la letra igual aparece, vale lo que dice la
    // comparación; si no, no se sabe (y no se acusa a la letra de estar mal).
    if !varied(heard) && matches!(r.verdict, Verdict::Partial | Verdict::Wrong) {
        return Some(unclear);
    }
    Some(r)
}

fn compare(lines: &[&LyricLine], heard: &[Heard]) -> Option<Review> {
    let mut lyric = vec![];
    let mut line_of = vec![];
    for (k, l) in lines.iter().enumerate() {
        for w in words(&l.text) {
            lyric.push(w);
            line_of.push(k);
        }
    }
    if lyric.is_empty() {
        return None;
    }
    let heard_words: Vec<String> = heard.iter().map(|h| words(&h.word).join("")).collect();
    let pairs = align(&lyric, &heard_words);
    let matched = pairs.iter().filter(|p| p.is_some()).count() as f32 / lyric.len() as f32;

    // Diferencia de cada línea: dónde la oyó Whisper menos dónde sale.
    let diff: Vec<Option<i64>> = crate::resync::line_starts(&pairs, &line_of, heard, lines.len())
        .into_iter()
        .zip(lines)
        .map(|(t, l)| t.map(|t| t - l.t_ms as i64))
        .collect();
    let found: Vec<(usize, i64)> = diff.iter().enumerate().filter_map(|(i, d)| d.map(|d| (i, d))).collect();
    let first_line = lines[0].t_ms;

    if matched < WRONG_BELOW {
        return Some(Review { verdict: Verdict::Wrong, matched, shift_ms: None, on_time: None, first_bad_ms: Some(first_line) });
    }
    if found.len() < MIN_LINES {
        let verdict = if matched < PARTIAL_BELOW { Verdict::Partial } else { Verdict::Ok };
        return Some(Review { verdict, matched, shift_ms: None, on_time: None, first_bad_ms: None });
    }
    let share = |off: i64| found.iter().filter(|(_, d)| (d - off).abs() <= LINE_TOLERANCE_MS).count() as f32 / found.len() as f32;
    let mut sorted: Vec<i64> = found.iter().map(|(_, d)| *d).collect();
    sorted.sort_unstable();
    // Redondeado a 50 ms, como el desfase a mano.
    let median = (sorted[(sorted.len() - 1) / 2] as f64 / 50.0).round() as i64 * 50;
    let on_time = share(0);
    let after = share(median);
    let first_bad = found.iter().find(|(_, d)| d.abs() > LINE_TOLERANCE_MS).map(|(i, _)| lines[*i].t_ms);
    let shift = (median.abs() >= MIN_SHIFT_MS).then_some(median);

    let verdict = if on_time >= OK_ON_TIME {
        Verdict::Ok
    } else if shift.is_some() && after >= OK_ON_TIME {
        Verdict::Shifted
    } else if matched < PARTIAL_BELOW {
        Verdict::Partial
    } else {
        Verdict::OtherVersion
    };
    Some(Review {
        verdict,
        matched,
        shift_ms: shift.filter(|_| verdict != Verdict::Ok),
        on_time: Some(on_time),
        first_bad_ms: if verdict == Verdict::Ok { None } else { first_bad.or(Some(first_line)) },
    })
}

/// El desfase que mide Whisper para `lines` (los tiempos tal como vienen, sin
/// desfase): `Some(0)` si sale a tiempo, `Some(ms)` si toda va corrida (la
/// mediana: la que menos se equivoca línea por línea) y `None` si no hay cómo
/// saberlo (no entendió la voz, la letra no calza o hay muy pocas líneas).
pub fn whisper_offset(lines: &[LyricLine], heard: &[Heard]) -> Option<i64> {
    let r = review(lines, heard)?;
    r.on_time?;
    match r.verdict {
        Verdict::Ok => Some(0),
        Verdict::Shifted | Verdict::OtherVersion => Some(r.shift_ms.unwrap_or(0)),
        Verdict::Partial | Verdict::Wrong | Verdict::Unclear => None,
    }
}

/// Menos palabras que esto: Whisper casi no oyó nada.
const MIN_HEARD: usize = 15;
/// Palabras distintas sobre el total: con menos, puede que Whisper repitiera una
/// frase que se inventa cuando la voz no es clara («Thank you», «Gracias por ver
/// el video»)… o que el coro se repita mucho: eso lo decide la comparación.
const MIN_VARIETY: f32 = 0.2;

/// ¿Lo que oyó Whisper es variado, o se repite casi todo?
fn varied(heard: &[Heard]) -> bool {
    let distinct: std::collections::HashSet<String> = heard.iter().map(|h| words(&h.word).join("")).collect();
    distinct.len() as f32 / heard.len() as f32 >= MIN_VARIETY
}

/// En qué idioma está la letra (`es` o `en`), para que Whisper no adivine mal
/// (a veces confunde el español cantado con portugués). `None`: no se sabe.
pub fn guess_language(lines: &[LyricLine]) -> Option<&'static str> {
    const ES: &[&str] =
        &["que", "de", "el", "la", "y", "en", "mi", "tu", "me", "te", "lo", "por", "con", "no", "es", "yo", "se", "un", "una", "amor"];
    const EN: &[&str] =
        &["the", "you", "i", "and", "to", "my", "me", "it", "in", "love", "your", "is", "of", "that", "a", "be", "on", "we", "all", "baby"];
    let (mut es, mut en) = (0, 0);
    for l in lines {
        for w in words(&l.text) {
            es += usize::from(ES.contains(&w.as_str()));
            en += usize::from(EN.contains(&w.as_str()));
        }
    }
    if es + en < 10 {
        return None;
    }
    if es * 2 >= en * 3 {
        Some("es")
    } else if en * 2 >= es * 3 {
        Some("en")
    } else {
        None
    }
}

/// Lo que oyó Whisper, tal como se guarda al lado de la canción.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HeardFile {
    /// El idioma que se le pidió a Whisper (`None`: lo adivinó él).
    pub lang: Option<String>,
    pub words: Vec<Heard>,
    /// Cómo se sacaron los tiempos: ver [`HEARD_VERSION`]. 0 en los de antes.
    #[serde(default)]
    pub v: u32,
}

/// Sube cuando cambia cómo se sacan los tiempos de las palabras: las guardadas
/// con una versión anterior se vuelven a escuchar. 2: tiempos DTW de whisper.cpp.
pub const HEARD_VERSION: u32 = 2;

impl HeardFile {
    /// También lee el formato de antes (solo la lista de palabras).
    pub fn parse(bytes: &[u8]) -> Option<Self> {
        let mut f: Self = serde_json::from_slice(bytes)
            .ok()
            .or_else(|| serde_json::from_slice::<Vec<Heard>>(bytes).ok().map(|words| Self { lang: None, words, v: 0 }))?;
        // Los archivos de antes guardaban el inicio tal como lo da Whisper.
        if f.v < 2 {
            crate::resync::tighten(&mut f.words);
        }
        Some(f)
    }

    /// ¿Se escuchó con la forma de sacar tiempos de hoy?
    pub fn current(&self) -> bool {
        self.v >= HEARD_VERSION
    }
}

/// ¿Ya hay lo que oyó Whisper en esta voz, con la versión de hoy? (Sin leer
/// todo el archivo: la versión va al final, pero los archivos son chicos.)
pub fn heard_current(vocals: &std::path::Path) -> bool {
    std::fs::read(heard_path(vocals)).ok().and_then(|b| HeardFile::parse(&b)).is_some_and(|f| f.current())
}

/// Dónde se guarda lo que oyó Whisper en esa voz separada (`<id>.vocals.words.json`).
pub fn heard_path(vocals: &std::path::Path) -> std::path::PathBuf {
    let stem = vocals.file_stem().unwrap_or_default().to_string_lossy();
    vocals.with_file_name(format!("{stem}.words.json"))
}

/// Huella de la letra tal como se canta (texto, tiempos y desfase): si cambia,
/// la revisión anterior ya no vale. FNV-1a: estable entre versiones de Rust.
pub fn fingerprint(lines: &[LyricLine], offset_ms: i64) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut eat = |bytes: &[u8]| {
        for b in bytes {
            h ^= *b as u64;
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
    };
    eat(&offset_ms.to_le_bytes());
    for l in lines {
        eat(&l.t_ms.to_le_bytes());
        eat(l.text.as_bytes());
        eat(&[0]);
    }
    format!("{h:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: [&str; 10] = [
        "Junté lo más hermoso",
        "Que viví yo contigo",
        "Las noches de luna",
        "Y el mar como testigo",
        "Hoy camino solo",
        "Por la misma orilla",
        "Buscando tu sombra",
        "En cada semilla",
        "Vuelve que te espero",
        "Con el alma encendida",
    ];

    /// La letra con una línea cada 4 s desde los 10 s.
    fn lyric() -> Vec<LyricLine> {
        TEXT.iter().enumerate().map(|(i, t)| LyricLine { t_ms: 10_000 + i as u64 * 4_000, text: (*t).into() }).collect()
    }

    /// Lo que «oye» Whisper si cada línea se canta `shift(i)` ms más tarde.
    fn sung(shift: impl Fn(usize) -> i64) -> Vec<Heard> {
        let mut out = vec![];
        for (i, l) in lyric().iter().enumerate() {
            let t0 = l.t_ms as i64 + shift(i);
            for (k, w) in l.text.split_whitespace().enumerate() {
                out.push(Heard { t_ms: (t0 + k as i64 * 300) as u64, word: w.into(), end_ms: None });
            }
        }
        out
    }

    #[test]
    fn lyrics_on_time_are_ok() {
        let r = review(&lyric(), &sung(|_| 200)).unwrap();
        assert_eq!(r.verdict, Verdict::Ok);
        assert!(r.matched > 0.99);
        assert_eq!((r.shift_ms, r.first_bad_ms), (None, None));
    }

    #[test]
    fn lyrics_all_late_the_same_are_shifted() {
        // Se canta 23 s después: la letra es de una versión con otra intro.
        let r = review(&lyric(), &sung(|_| 23_000)).unwrap();
        assert_eq!(r.verdict, Verdict::Shifted);
        assert_eq!(r.shift_ms, Some(23_000));
        assert_eq!(r.first_bad_ms, Some(10_000));
    }

    #[test]
    fn small_shifts_are_left_alone() {
        assert_eq!(review(&lyric(), &sung(|_| -300)).unwrap().verdict, Verdict::Ok);
    }

    #[test]
    fn lines_out_of_place_are_another_version() {
        // La segunda mitad se canta 5 s más tarde (otra versión con un solo de guitarra).
        let r = review(&lyric(), &sung(|i| if i < 5 { 0 } else { 5_000 })).unwrap();
        assert_eq!(r.verdict, Verdict::OtherVersion);
        assert_eq!(r.first_bad_ms, Some(30_000), "desde la primera línea que no calza");
    }

    #[test]
    fn lyrics_of_another_song_are_wrong() {
        let heard: Vec<Heard> =
            "otra cosa distinta que nada tiene que ver bailando toda la noche sin parar hasta que salga el sol sobre la ciudad dormida"
                .split(' ')
                .enumerate()
                .map(|(i, w)| Heard { t_ms: 10_000 + i as u64 * 500, word: w.into(), end_ms: None })
                .collect();
        assert_eq!(review(&lyric(), &heard).unwrap().verdict, Verdict::Wrong);
    }

    #[test]
    fn half_the_lyrics_missing_is_partial() {
        let heard: Vec<Heard> = sung(|_| 0).into_iter().filter(|h| h.t_ms < 26_000).collect();
        assert_eq!(review(&lyric(), &heard).unwrap().verdict, Verdict::Partial);
    }

    #[test]
    fn nothing_to_review() {
        assert_eq!(review(&[], &sung(|_| 0)), None);
    }

    #[test]
    fn whisper_hallucinating_is_unclear_not_wrong() {
        // «Gracias por ver el video» 40 veces: Whisper no entendió la voz.
        let heard: Vec<Heard> = (0..200)
            .map(|i| Heard { t_ms: i * 400, word: ["Gracias", "por", "ver", "el", "video"][i as usize % 5].into(), end_ms: None })
            .collect();
        assert_eq!(review(&lyric(), &heard).unwrap().verdict, Verdict::Unclear);
        // Casi nada que comparar.
        assert_eq!(review(&lyric(), &sung(|_| 0)[..5]).unwrap().verdict, Verdict::Unclear);
        assert_eq!(review(&lyric(), &[]).unwrap().verdict, Verdict::Unclear);
    }

    #[test]
    fn a_chorus_that_repeats_a_lot_is_still_reviewed() {
        // Pocas palabras distintas (como un reguetón) pero la letra se oye: no es «no se entendió».
        let chorus = ["baila baila conmigo", "baila conmigo mami", "dale dale dale", "baila baila conmigo"];
        let lines: Vec<LyricLine> = (0..40).map(|i| LyricLine { t_ms: 5_000 + i as u64 * 3_000, text: chorus[i % 4].into() }).collect();
        let heard: Vec<Heard> = lines
            .iter()
            .flat_map(|l| {
                l.text.split_whitespace().enumerate().map(move |(k, w)| Heard {
                    t_ms: l.t_ms + k as u64 * 300,
                    word: w.into(),
                    end_ms: None,
                })
            })
            .collect();
        assert_eq!(review(&lines, &heard).unwrap().verdict, Verdict::Ok);
    }

    #[test]
    fn guesses_the_language_of_the_lyrics() {
        let l = |t: &str| t.lines().map(|x| LyricLine { t_ms: 0, text: x.into() }).collect::<Vec<_>>();
        assert_eq!(guess_language(&lyric()), Some("es"));
        let en =
            "I will always love you\nAnd I hope life treats you kind\nAnd I hope you have all you dreamed of\nI wish you joy and happiness";
        assert_eq!(guess_language(&l(en)), Some("en"));
        assert_eq!(guess_language(&l("Bidi bidi bom bom")), None);
    }

    #[test]
    fn fingerprint_changes_with_text_times_or_offset() {
        let l = lyric();
        let a = fingerprint(&l, 0);
        assert_eq!(a, fingerprint(&l, 0));
        assert_ne!(a, fingerprint(&l, 500));
        let mut moved = l.clone();
        moved[3].t_ms += 100;
        assert_ne!(a, fingerprint(&moved, 0));
        let mut edited = l;
        edited[0].text.push('!');
        assert_ne!(a, fingerprint(&edited, 0));
    }

    #[test]
    fn whisper_offset_only_when_it_can_tell() {
        assert_eq!(whisper_offset(&lyric(), &sung(|_| 200)), Some(0));
        assert_eq!(whisper_offset(&lyric(), &sung(|_| -1_400)), Some(-1_400));
        assert_eq!(whisper_offset(&lyric(), &sung(|_| 23_000)), Some(23_000));
        // Whisper no entendió: que decida otro.
        assert_eq!(whisper_offset(&lyric(), &[]), None);
        let half: Vec<Heard> = sung(|_| 0).into_iter().filter(|h| h.t_ms < 26_000).collect();
        assert_eq!(whisper_offset(&lyric(), &half), None);
    }

    #[test]
    fn reads_heard_files_old_and_new() {
        let w = vec![Heard { t_ms: 1200, word: "hola".into(), end_ms: None }];
        let new = HeardFile { lang: Some("es".into()), words: w.clone(), v: HEARD_VERSION };
        assert_eq!(HeardFile::parse(&serde_json::to_vec(&new).unwrap()), Some(new));
        assert_eq!(HeardFile::parse(br#"[{"tMs":1200,"word":"hola"}]"#), Some(HeardFile { lang: None, words: w, v: 0 }));
        assert_eq!(HeardFile::parse(b"no"), None);
    }

    #[test]
    fn verdict_round_trips() {
        for v in [Verdict::Ok, Verdict::Shifted, Verdict::OtherVersion, Verdict::Partial, Verdict::Wrong, Verdict::Unclear] {
            assert_eq!(Verdict::parse(v.as_str()), Some(v));
        }
    }
}
