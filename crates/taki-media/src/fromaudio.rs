//! «Sacar la letra del audio»: cuando ninguna letra publicada calza con la
//! grabación (un dúo, una versión en vivo), Whisper escucha la voz separada y
//! escribe lo que se canta con su tiempo. Aquí se limpia lo que escribe:
//!
//! - Se queda pegado y repite la misma línea varias veces seguidas.
//! - Inventa frases en los silencios («nos vemos en el próximo video»).
//! - Escribe lo hablado (la charla de una grabación en vivo).
//! - Escribe mal algunas palabras («Pero este donde esté»).
//!
//! Si hay una letra de referencia (LRCLIB, aunque sea de otra versión), cada
//! frase se corrige con la línea de la referencia que más se le parece, y lo
//! que no se parece a nada de la letra (charla, inventos) se descarta. Así los
//! tiempos y el orden salen del audio y las palabras bien escritas, de la letra.

use taki_core::genre::fold;
use taki_core::LyricLine;

/// Frases que Whisper inventa en los silencios o al final de los videos.
const INVENTED: &[&str] =
    &["musica", "proximo video", "suscribete", "suscribanse", "gracias por ver", "subtitulos", "thanks for watching", "amara org"];

fn words(s: &str) -> Vec<String> {
    fold(s).split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect()
}

/// Lo que Whisper dice en los silencios cuando es la frase entera (dentro de una
/// letra en inglés «thank you» puede ser de verdad).
const INVENTED_WHOLE: &[&str] = &["thank you", "thanks", "gracias", "you"];

fn invented(text: &str) -> bool {
    let n = words(text).join(" ");
    n.is_empty()
        || INVENTED_WHOLE.contains(&n.as_str())
        || INVENTED.iter().any(|i| n.contains(i))
        || crate::transcribe::is_hallucination(text)
}

fn close(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let (la, lb) = (a.chars().count(), b.chars().count());
    if la < 3 || lb < 3 {
        return false;
    }
    let d = strsim(a, b);
    d as f32 / la.max(lb) as f32 <= 0.34
}

fn strsim(a: &str, b: &str) -> usize {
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

/// Qué tanto se parece lo oído a una línea de la letra (0–1): palabras de la
/// línea que aparecen (parecidas) en lo oído, y al revés; el promedio.
fn likeness(heard: &[String], line: &[String]) -> f32 {
    if heard.is_empty() || line.is_empty() {
        return 0.0;
    }
    let hit = |a: &[String], b: &[String]| a.iter().filter(|w| b.iter().any(|x| close(w, x))).count() as f32 / a.len() as f32;
    (hit(line, heard) + hit(heard, line)) / 2.0
}

/// Lo que se parece lo bastante a una línea de la letra para corregirla con ella.
const SAME_LINE: f32 = 0.55;

/// Limpia las frases de Whisper y arma la letra. `reference`: la letra
/// publicada (aunque sea de otra versión) para corregir palabras y descartar
/// lo que no es letra.
pub fn build(phrases: &[(u64, String)], reference: &[LyricLine]) -> Vec<LyricLine> {
    let refs: Vec<(Vec<String>, &str)> =
        reference.iter().filter(|l| !l.text.trim().is_empty()).map(|l| (words(&l.text), l.text.trim())).collect();
    // Whisper se queda pegado: el mismo texto tres o más veces en 15 s es un
    // bucle (no se cantó así) y se quita todo el tramo. Se mira lo que escribió
    // tal cual, antes de corregirlo con la letra.
    let heard: Vec<(u64, &str)> = phrases.iter().filter(|(_, t)| !invented(t)).map(|(t, s)| (*t, s.as_str())).collect();
    let key: Vec<Vec<String>> = heard.iter().map(|(_, s)| words(s)).collect();
    let mut looped = vec![false; heard.len()];
    for i in 0..heard.len() {
        let run: Vec<usize> = (i..heard.len()).filter(|&j| key[j] == key[i] && heard[j].0.saturating_sub(heard[i].0) < 15_000).collect();
        if run.len() >= 3 {
            for j in run {
                looped[j] = true;
            }
        }
    }
    let mut out: Vec<LyricLine> = vec![];
    for (k, (t, text)) in heard.iter().enumerate() {
        if looped[k] {
            continue;
        }
        let heard_words = &key[k];
        let line = if refs.is_empty() {
            Some(text.trim().to_string())
        } else {
            // La línea de la letra que más se parece; si nada se parece, no es letra.
            refs.iter()
                .map(|(w, txt)| (likeness(heard_words, w), *txt))
                .max_by(|a, b| a.0.total_cmp(&b.0))
                .filter(|(score, _)| *score >= SAME_LINE)
                .map(|(_, txt)| txt.to_string())
        };
        let Some(line) = line else { continue };
        // La misma línea otra vez enseguida: o es un eco, o Whisper partió en
        // dos frases una línea que en la letra va entera («Yo te juro que no» /
        // «Trataré de olvidarte»). En los dos casos vale la primera.
        if out.last().is_some_and(|l| words(&l.text) == words(&line) && t.saturating_sub(l.t_ms) < 6_000) {
            continue;
        }
        out.push(LyricLine { t_ms: *t, text: line });
    }
    out
}

#[cfg(test)]
mod tests {

    #[test]
    fn whispers_thank_you_in_the_silence_is_dropped() {
        assert!(invented("Thank you."));
        assert!(invented(" Gracias. "));
        assert!(!invented("Thank you for the music"));
    }

    use super::*;

    fn p(t: u64, s: &str) -> (u64, String) {
        (t, s.into())
    }
    fn l(s: &str) -> LyricLine {
        LyricLine { t_ms: 0, text: s.into() }
    }

    /// Lo que de verdad escribió Whisper (large-v3-turbo) con el dúo de Bronco.
    fn bronco() -> Vec<(u64, String)> {
        vec![
            p(0, "Música"),
            p(14_000, "Pero este donde esté"),
            p(16_700, "Nunca voy a olvidarte"),
            p(29_600, "¿Qué le parece?"),
            p(62_300, "Ahora voy a marcharme"),
            p(83_500, "Y en mi adiós te deseo lo mejor"),
            p(102_700, "Y en mi adiós te deseo lo mejor"),
            p(103_700, "Yo te quiero a morir"),
            p(105_800, "Y en mi adiós te deseo lo mejor"),
            p(108_900, "Y en mi adiós te deseo lo mejor"),
            p(110_900, "Y en mi adiós te deseo lo mejor"),
            p(116_100, "Junte lo más hermoso"),
            p(184_800, "Eso es Nutrician"),
            p(195_800, "Los quiero mucho Bronco"),
            p(199_200, "Gracias a todos los que nos vemos en el próximo video"),
        ]
    }

    fn lrclib() -> Vec<LyricLine> {
        [
            "Junté lo más hermoso",
            "Ahora voy a marcharme",
            "Y en mi adiós te deseo lo mejor",
            "Pero esté, donde esté",
            "Nunca voy a olvidarte",
            "Yo te quiero a morir",
        ]
        .into_iter()
        .map(l)
        .collect()
    }

    #[test]
    fn with_a_reference_fixes_words_and_drops_talk_and_loops() {
        let got = build(&bronco(), &lrclib());
        let text: Vec<(u64, &str)> = got.iter().map(|x| (x.t_ms, x.text.as_str())).collect();
        assert_eq!(
            text,
            [
                (14_000, "Pero esté, donde esté"),
                (16_700, "Nunca voy a olvidarte"),
                (62_300, "Ahora voy a marcharme"),
                (83_500, "Y en mi adiós te deseo lo mejor"),
                (103_700, "Yo te quiero a morir"),
                (116_100, "Junté lo más hermoso"),
            ]
        );
    }

    #[test]
    fn a_line_heard_in_two_pieces_stays_one() {
        let heard = [p(23_600, "Yo te juro que no"), p(26_600, "Trataré de olvidarte"), p(29_000, "Si no tienes amor")];
        let reference = [l("Yo te juro que no trataré de olvidarte"), l("Si no tienes amor")];
        let got = build(&heard, &reference);
        assert_eq!(
            got.iter().map(|x| (x.t_ms, x.text.as_str())).collect::<Vec<_>>(),
            [(23_600, "Yo te juro que no trataré de olvidarte"), (29_000, "Si no tienes amor")]
        );
    }

    #[test]
    fn without_a_reference_keeps_what_was_heard_minus_inventions() {
        let got = build(&bronco(), &[]);
        assert_eq!(got[0].text, "Pero este donde esté");
        assert!(got.iter().all(|x| !x.text.contains("próximo video") && x.text != "Música"));
        assert!(got.iter().filter(|x| x.text.starts_with("Y en mi adiós")).count() <= 3, "sin el eco");
    }
}
