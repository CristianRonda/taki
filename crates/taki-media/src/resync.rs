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
    /// Cuándo empieza la palabra (DTW, o corregido con [`tighten`] si no hay DTW).
    pub t_ms: u64,
    pub word: String,
    /// Cuándo termina (los archivos de antes no lo tienen).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_ms: Option<u64>,
}

/// Dónde empieza cada línea según Whisper: su primera palabra encontrada
/// (entre las tres primeras, menos un poquito por cada palabra de antes), salvo
/// que no cuadre con el resto de la línea: Whisper a veces «oye» la primera
/// palabra en la intro o en otra parte; entonces vale la mediana de todas las
/// palabras de la línea. Medido contra 86 letras de LRCLIB: la primera línea
/// lejos (más de 3 s) bajó de 38 canciones a 19.
pub(crate) fn line_starts(pairs: &[Option<usize>], line_of: &[usize], heard: &[Heard], n_lines: usize) -> Vec<Option<i64>> {
    /// Más que esto entre la primera palabra y el resto: la primera está mal.
    const AGREE_MS: i64 = 1_500;
    let mut first: Vec<Option<i64>> = vec![None; n_lines];
    let mut all: Vec<Vec<i64>> = vec![vec![]; n_lines];
    let mut pos = 0i64;
    for (k, p) in pairs.iter().enumerate() {
        if k > 0 && line_of[k] != line_of[k - 1] {
            pos = 0;
        }
        if let Some(j) = p {
            let t = heard[*j].t_ms as i64;
            let li = line_of[k];
            all[li].push(t - pos * 350);
            if pos <= 2 && first[li].is_none() {
                first[li] = Some(t - pos * 300);
            }
        }
        pos += 1;
    }
    all.into_iter()
        .zip(first)
        .map(|(mut c, f)| {
            if c.is_empty() {
                return None;
            }
            c.sort_unstable();
            let median = c[(c.len() - 1) / 2];
            Some(f.filter(|f| (f - median).abs() <= AGREE_MS).unwrap_or(median))
        })
        .collect()
}

/// Lo más que dura una palabra cantada al empezar una frase (según sus letras).
fn word_ms(word: &str) -> u64 {
    (150 + 75 * word.chars().filter(|c| c.is_alphanumeric()).count() as u64).clamp(300, 1_000)
}

/// Solo para tiempos sin DTW (archivos de antes, o si DTW falla).
/// whisper.cpp con `-ml 1` hace que cada palabra empiece donde terminó la
/// anterior: después de un silencio o de la intro, la palabra «empieza» en el
/// silencio («Dime» de 0:00 a 0:26,7 cuando se canta en 0:26). El final sí es
/// confiable: si el tramo es demasiado largo para la palabra, empieza en el
/// final menos lo que dura. Sin final guardado (archivos de antes), el final es el
/// inicio de la siguiente, que es como salían. Se puede aplicar varias veces.
pub fn tighten(words: &mut [Heard]) {
    let ends: Vec<Option<u64>> = (0..words.len()).map(|i| words[i].end_ms.or_else(|| words.get(i + 1).map(|n| n.t_ms))).collect();
    for (w, end) in words.iter_mut().zip(ends) {
        let Some(end) = end.filter(|e| *e > w.t_ms) else { continue };
        let ms = word_ms(&w.word);
        // Una palabra cantada puede durar más de un segundo: solo se corrige si
        // el tramo está claramente inflado por un silencio.
        if end - w.t_ms > (2 * ms).max(1_500) {
            w.t_ms = end - ms;
        }
        w.end_ms = Some(end);
    }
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

    let rough: Vec<Option<u64>> =
        line_starts(&pairs, &line_of, heard, lines.len()).into_iter().map(|t| t.map(|t| t.max(0) as u64)).collect();

    // En orden. Con los tiempos DTW cada línea ya cae donde se canta: pegarla
    // al arranque de voz más cercano la empeoraba (medido en 26 canciones contra
    // letras hechas a mano: de 0,19 s a 0,30 s de error típico). La voz solo
    // ayuda con las que Whisper amontonó en el mismo segundo: esas toman los
    // arranques siguientes. Las que no se encontraron se reparten entre las
    // vecinas según su posición.
    let next_onset = |after: u64, before: Option<u64>| onsets.iter().copied().find(|&o| o >= after && before.is_none_or(|b| o < b));
    let mut out: Vec<u64> = Vec::with_capacity(lines.len());
    let mut prev: Option<(usize, u64)> = None;
    for i in 0..lines.len() {
        let floor = prev.map_or(0, |(_, p)| p + MIN_GAP_MS);
        // El próximo tiempo conocido más adelante (para no pasarse) y su línea.
        let ahead = rough.iter().enumerate().skip(i + 1).find_map(|(j, t)| t.filter(|&t| t > floor).map(|t| (j, t)));
        let spread = || match (prev, ahead) {
            (Some((pi, p)), Some((ai, a))) if a > p => p + (a - p) * (i - pi) as u64 / (ai - pi) as u64,
            (Some((_, p)), _) => p + 2_000,
            (None, Some((ai, a))) => a.saturating_sub(2_000 * (ai - i) as u64),
            (None, None) => lines[i].t_ms,
        };
        let t = match rough[i] {
            Some(t) if t >= floor => t,
            // Amontonada con la anterior: el siguiente arranque de voz.
            Some(_) => next_onset(floor, ahead.map(|(_, a)| a.saturating_sub(MIN_GAP_MS / 2))).unwrap_or_else(spread),
            None => spread(),
        };
        let t = t.max(floor);
        out.push(t);
        prev = Some((i, t));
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
        Heard { t_ms: t, word: w.into(), end_ms: None }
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
        // La primera se queda donde la oyó Whisper; las amontonadas toman los arranques.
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
        assert_eq!(times(&r), [60_000, 63_000, 66_100]);
    }

    #[test]
    fn lines_not_heard_go_between_their_neighbours() {
        // La del medio no se oyó: va entre las vecinas, no a un arranque de voz cualquiera.
        let lines = [line(0, "Tengo la camisa negra"), line(0, "lalala lololo"), line(0, "hoy mi amor está de luto")];
        let h = [
            heard(10_000, "tengo"),
            heard(10_400, "la"),
            heard(10_800, "camisa"),
            heard(11_300, "negra"),
            heard(20_000, "hoy"),
            heard(20_300, "mi"),
            heard(20_600, "amor"),
        ];
        let r = resync(&lines, &h, &[12_000]);
        assert_eq!(times(&r), [10_000, 15_000, 20_000]);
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

    #[test]
    fn tighten_moves_words_out_of_the_silence_before_them() {
        let h = |t: u64, w: &str, end: Option<u64>| Heard { t_ms: t, word: w.into(), end_ms: end };
        // Como salió de whisper.cpp: «Dime» se come los 26 s de intro.
        let mut w = vec![h(0, "Dime", Some(26_720)), h(26_720, "quién", Some(28_040)), h(28_040, "fue", Some(28_840))];
        tighten(&mut w);
        assert!((25_900..26_720).contains(&w[0].t_ms), "{w:?}");
        assert_eq!((w[1].t_ms, w[2].t_ms), (26_720, 28_040));
        // Otra vez no cambia nada.
        let again = {
            let mut x = w.clone();
            tighten(&mut x);
            x
        };
        assert_eq!(again, w);
        // Archivo de antes, sin finales: el final es el inicio de la siguiente.
        let mut old = vec![h(1_960, "Yo", None), h(12_100, "sé", None), h(18_000, "que", None), h(18_340, "tienes", None)];
        tighten(&mut old);
        let t: Vec<u64> = old.iter().map(|x| x.t_ms).collect();
        assert!(t[0] > 11_000 && t[1] > 17_000 && t[2] == 18_000, "{t:?}");
    }
}
