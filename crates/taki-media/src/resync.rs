//! Resincronizar una letra con el audio real. Pasa cuando la letra con tiempos
//! es de otra versión (en vivo, a dúo, remix): las mismas palabras, otros
//! tiempos y a veces otro orden o estrofas repetidas.
//!
//! 1. Whisper (en la compu) escucha la voz separada y da cada palabra con su
//!    tiempo.
//! 2. Se alinean las palabras de la letra con las de Whisper (como un «diff»
//!    entre dos textos que se parecen): así cada línea sabe dónde se canta.
//! 3. Whisper a veces amontona una estrofa entera en el mismo segundo; por eso
//!    cada línea se ajusta al arranque de voz más cercano (de la melodía de la
//!    voz separada) y se reparten en orden las que quedaron juntas.

use taki_core::genre::fold;
use taki_core::LyricLine;

/// Una palabra que oyó Whisper.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Heard {
    pub t_ms: u64,
    pub word: String,
}

/// El resultado: la letra con los tiempos nuevos y qué tanto calzó.
#[derive(Debug, Clone, PartialEq)]
pub struct Resynced {
    pub lines: Vec<LyricLine>,
    /// Palabras de la letra que se encontraron en el audio (0–1).
    pub matched: f32,
}

/// Menos que esto: la letra no es de esta canción (mejor no usarla).
pub const MIN_MATCH: f32 = 0.35;
/// Separación mínima entre el inicio de dos líneas.
const MIN_GAP_MS: u64 = 400;
/// Hasta dónde se mueve una línea para caer en un arranque de voz.
const SNAP_MS: i64 = 700;

pub(crate) fn words(s: &str) -> Vec<String> {
    fold(s).split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect()
}

/// ¿Dos palabras son la misma? Whisper escribe mal algunas («amarcharme» por
/// «a marcharme», «sinanles» por «sin antes»): basta con que se parezcan.
fn similar(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let (la, lb) = (a.chars().count(), b.chars().count());
    if la < 3 || lb < 3 {
        return false;
    }
    let d = levenshtein(a, b);
    (d as f32) / (la.max(lb) as f32) <= 0.34
}

fn levenshtein(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut cur = vec![i + 1; b.len() + 1];
        for (j, cb) in b.iter().enumerate() {
            cur[j + 1] = (prev[j] + usize::from(ca != *cb)).min(prev[j + 1] + 1).min(cur[j] + 1);
        }
        prev = cur;
    }
    prev[b.len()]
}

/// Alineación de las dos listas de palabras (Needleman–Wunsch): para cada
/// palabra de la letra, la palabra oída con la que calza (si alguna).
pub(crate) fn align(lyric: &[String], heard: &[String]) -> Vec<Option<usize>> {
    let (n, m) = (lyric.len(), heard.len());
    // Puntaje: +2 si calzan, −1 por saltarse una palabra de cualquiera de los dos.
    // Saltarse palabras de la letra cuesta; empezar más adelante en el audio no
    // (la intro): la primera fila queda en 0.
    let mut dp = vec![vec![0i32; m + 1]; n + 1];
    for (i, row) in dp.iter_mut().enumerate().skip(1) {
        row[0] = -(i as i32);
    }
    for i in 1..=n {
        for j in 1..=m {
            let diag = dp[i - 1][j - 1] + if similar(&lyric[i - 1], &heard[j - 1]) { 2 } else { -1 };
            dp[i][j] = diag.max(dp[i - 1][j] - 1).max(dp[i][j - 1] - 1);
        }
    }
    // Terminar antes en el audio tampoco cuesta (outro): el mejor final de la última fila.
    let mut j = (0..=m).max_by_key(|&j| dp[n][j]).unwrap_or(m);
    let mut i = n;
    let mut out = vec![None; n];
    while i > 0 && j > 0 {
        let hit = similar(&lyric[i - 1], &heard[j - 1]);
        if dp[i][j] == dp[i - 1][j - 1] + if hit { 2 } else { -1 } {
            if hit {
                out[i - 1] = Some(j - 1);
            }
            i -= 1;
            j -= 1;
        } else if dp[i][j] == dp[i - 1][j] - 1 {
            i -= 1;
        } else {
            j -= 1;
        }
    }
    out
}

/// Vuelve a poner los tiempos de `lines` según lo que se oye en el audio.
/// `onsets`: momentos en que arranca la voz (de la voz separada).
pub fn resync(lines: &[LyricLine], heard: &[Heard], onsets: &[u64]) -> Resynced {
    // Palabras de la letra, cada una con su línea.
    let mut lyric = vec![];
    let mut line_of = vec![];
    for (li, l) in lines.iter().enumerate() {
        for w in words(&l.text) {
            lyric.push(w);
            line_of.push(li);
        }
    }
    let heard_words: Vec<String> = heard.iter().map(|h| words(&h.word).join("")).collect();
    let pairs = align(&lyric, &heard_words);
    let matched = if lyric.is_empty() { 0.0 } else { pairs.iter().filter(|p| p.is_some()).count() as f32 / lyric.len() as f32 };

    // Tiempo aproximado de cada línea: su primera palabra encontrada, menos un
    // poquito por cada palabra de antes que no se encontró.
    let mut rough: Vec<Option<u64>> = vec![None; lines.len()];
    let mut pos_in_line = 0;
    for (k, p) in pairs.iter().enumerate() {
        if k > 0 && line_of[k] != line_of[k - 1] {
            pos_in_line = 0;
        }
        if let (Some(j), None) = (p, rough[line_of[k]]) {
            rough[line_of[k]] = Some(heard[*j].t_ms.saturating_sub(pos_in_line as u64 * 300));
        }
        pos_in_line += 1;
    }

    // Ajuste fino: en orden, cada línea cae en un arranque de voz cercano; las
    // que Whisper amontonó toman los arranques siguientes; las que no se
    // encontraron se reparten entre las vecinas.
    let next_onset = |after: u64, before: Option<u64>| onsets.iter().copied().find(|&o| o >= after && before.is_none_or(|b| o < b));
    let mut out: Vec<u64> = Vec::with_capacity(lines.len());
    let mut prev: Option<u64> = None;
    for i in 0..lines.len() {
        let floor = prev.map_or(0, |p| p + MIN_GAP_MS);
        // El próximo tiempo conocido más adelante (para no pasarse).
        let ahead = rough[i + 1..].iter().flatten().copied().find(|&t| t > floor);
        let t = match rough[i] {
            Some(t) if t >= floor => onsets
                .iter()
                .copied()
                .filter(|&o| o >= floor && (o as i64 - t as i64).abs() <= SNAP_MS)
                .min_by_key(|&o| (o as i64 - t as i64).abs())
                .unwrap_or(t),
            // Amontonada con la anterior: el siguiente arranque de voz.
            Some(_) | None => next_onset(floor, ahead.map(|a| a.saturating_sub(MIN_GAP_MS / 2))).unwrap_or_else(|| match (prev, ahead) {
                (Some(p), Some(a)) if a > p => p + (a - p) / 2,
                (Some(p), _) => p + 2_000,
                (None, Some(a)) => a.saturating_sub(2_000),
                (None, None) => lines[i].t_ms,
            }),
        };
        let t = t.max(floor);
        out.push(t);
        prev = Some(t);
    }
    Resynced { lines: lines.iter().zip(out).map(|(l, t)| LyricLine { t_ms: t, text: l.text.clone() }).collect(), matched }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(t: u64, s: &str) -> LyricLine {
        LyricLine { t_ms: t, text: s.into() }
    }
    fn heard(t: u64, w: &str) -> Heard {
        Heard { t_ms: t, word: w.into() }
    }
    fn times(r: &Resynced) -> Vec<u64> {
        r.lines.iter().map(|l| l.t_ms).collect()
    }

    #[test]
    fn moves_the_lyrics_to_where_they_are_sung() {
        // La letra viene de una versión que empieza 10 s antes.
        let lines = [line(2_000, "Junté lo más hermoso"), line(5_000, "Que viví yo contigo")];
        let h = [
            heard(12_000, "Junté"),
            heard(12_400, "lo"),
            heard(12_700, "más"),
            heard(13_000, "hermoso"),
            heard(15_100, "que"),
            heard(15_400, "viví"),
            heard(15_800, "yo"),
            heard(16_000, "contigo"),
        ];
        let r = resync(&lines, &h, &[]);
        assert_eq!(times(&r), [12_000, 15_100]);
        assert!(r.matched > 0.99);
    }

    #[test]
    fn tolerates_whisper_spelling_and_extra_parts() {
        // Whisper junta palabras y el audio tiene un «ay, ay, ay» que la letra no trae.
        let lines = [line(0, "Ahora voy a marcharme"), line(0, "Pues tú lo decidiste")];
        let h = [
            heard(1_000, "ay"),
            heard(1_500, "ay"),
            heard(9_000, "Ahora"),
            heard(9_300, "voy"),
            heard(9_600, "amarcharme"),
            heard(12_000, "estúlo"),
            heard(12_400, "decidiste"),
        ];
        let r = resync(&lines, &h, &[]);
        assert_eq!(r.lines[0].t_ms, 9_000);
        assert!(r.lines[1].t_ms > 11_000 && r.lines[1].t_ms <= 12_400, "{:?}", times(&r));
    }

    #[test]
    fn spreads_lines_that_whisper_piled_on_the_same_second() {
        // Whisper puso las tres líneas en el segundo 60; la voz arranca en 60, 63 y 66.
        let lines = [line(0, "Ahora voy a marcharme"), line(0, "Pues tú lo decidiste"), line(0, "Lo comprendo y me alejo")];
        let h = [
            heard(60_000, "ahora"),
            heard(60_000, "voy"),
            heard(60_000, "a"),
            heard(60_000, "marcharme"),
            heard(60_000, "tú"),
            heard(60_000, "lo"),
            heard(60_000, "decidiste"),
            heard(60_000, "comprendo"),
            heard(60_000, "me"),
            heard(60_000, "alejo"),
        ];
        let r = resync(&lines, &h, &[59_900, 63_000, 66_100]);
        assert_eq!(times(&r), [59_900, 63_000, 66_100]);
    }

    #[test]
    fn a_different_song_barely_matches() {
        let lines = [line(0, "Tengo la camisa negra"), line(4_000, "hoy mi amor está de luto")];
        let h = [heard(1_000, "despacito"), heard(2_000, "quiero"), heard(3_000, "respirar"), heard(4_000, "tu"), heard(5_000, "cuello")];
        assert!(resync(&lines, &h, &[]).matched < MIN_MATCH);
    }

    #[test]
    fn similar_words() {
        assert!(similar("marcharme", "amarcharme"));
        assert!(similar("olvidarte", "olvidar"), "{}", levenshtein("olvidarte", "olvidar"));
        assert!(!similar("amor", "ahora"));
        assert!(!similar("yo", "y"));
    }
}
