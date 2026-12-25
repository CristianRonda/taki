//! Elegir la mejor versión de la letra para el audio que se bajó.
//!
//! LRCLIB suele tener varias versiones de una canción (otro master, en vivo,
//! subidas por distinta gente) y la de duración más parecida no siempre es la
//! que mejor calza: a veces la segunda, la tercera o la séptima van mejor. Con
//! la voz separada se califica cada versión contra lo que se canta de verdad:
//!
//! - Con Whisper (lo que oye en la voz): qué parte de las palabras se oyen y qué
//!   parte de las líneas sale a tiempo después de correr toda la letra lo que
//!   haga falta (lo mismo que mide [`crate::review`]).
//! - Sin Whisper: la melodía de la voz ([`taki_core::sync::fit`]): qué parte de
//!   las líneas empieza donde arranca la voz.
//!
//! La ganadora se corre sola lo que diga la medición (lo que antes había que
//! hacer a mano con «Sincronizar con el audio» o las flechas).

use crate::resync::Heard;
use crate::review::{review, Verdict, OK_ON_TIME, PARTIAL_BELOW, WRONG_BELOW};
use taki_core::score::RefTrack;
use taki_core::LyricLine;

/// Cómo se calificó.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RatedBy {
    Whisper,
    Melody,
}

/// La nota de una versión.
#[derive(Debug, Clone, PartialEq)]
pub struct Rating {
    /// 0–1: más es mejor. Solo se comparan notas del mismo `by`.
    pub score: f32,
    /// Cuánto hay que correr toda la letra (ms; negativo = antes).
    pub shift_ms: i64,
    /// Con Whisper: qué parte de las palabras se oye (0–1).
    pub matched: Option<f32>,
    /// Con Whisper: qué parte de las líneas sale a tiempo ya corrida (0–1).
    pub on_time: Option<f32>,
    pub by: RatedBy,
}

impl Rating {
    /// ¿Se puede cantar tal cual (ya corrida)?
    pub fn good(&self) -> bool {
        match self.by {
            RatedBy::Whisper => self.matched.unwrap_or(0.0) >= PARTIAL_BELOW && self.on_time.unwrap_or(0.0) >= OK_ON_TIME,
            RatedBy::Melody => self.score >= MELODY_GOOD,
        }
    }

    /// Las palabras son las de la canción, pero los tiempos no calzan ni corriéndola:
    /// hay que volver a ponerle los tiempos escuchando el audio.
    pub fn needs_resync(&self) -> bool {
        self.by == RatedBy::Whisper && self.matched.unwrap_or(0.0) >= PARTIAL_BELOW && !self.good()
    }

    /// Casi nada de la letra se oye: es de otra canción.
    pub fn wrong(&self) -> bool {
        self.by == RatedBy::Whisper && self.matched.unwrap_or(0.0) < WRONG_BELOW
    }
}

/// Con la melodía, desde aquí se canta bien (las bien sincronizadas dan 0,6–0,85;
/// una de otra versión, ~0,4).
pub const MELODY_GOOD: f32 = 0.5;

/// Califica `lines` (tal como se verían, con el desfase ya aplicado). Prefiere a
/// Whisper; si no está o no entendió la voz, la melodía. `None`: no hay con qué.
pub fn rate(lines: &[LyricLine], heard: Option<&[Heard]>, track: Option<&RefTrack>) -> Option<Rating> {
    if let Some(r) = heard.and_then(|h| rate_heard(lines, h)) {
        return Some(r);
    }
    let track = track?;
    let score = taki_core::sync::fit(track, lines)?;
    // Solo adelantar: corrida más tarde por arranques de voz casi siempre empeoraba (ver `onset_offset`).
    let shift_ms = taki_core::sync::onset_offset(track, lines).unwrap_or(0);
    Some(Rating { score, shift_ms, matched: None, on_time: None, by: RatedBy::Melody })
}

fn rate_heard(lines: &[LyricLine], heard: &[Heard]) -> Option<Rating> {
    let r = review(lines, heard)?;
    if r.verdict == Verdict::Unclear {
        return None;
    }
    let shift_ms = r.shift_ms.unwrap_or(0);
    // Las líneas a tiempo después de correrla (la revisión las cuenta sin correr).
    let on_time = if shift_ms == 0 { r.on_time } else { review(&taki_core::sync::shift(lines, shift_ms), heard).and_then(|s| s.on_time) };
    // Sin bastantes líneas para opinar de los tiempos, cuentan solo las palabras.
    let score = r.matched * on_time.unwrap_or(r.matched);
    Some(Rating { score, shift_ms, matched: Some(r.matched), on_time, by: RatedBy::Whisper })
}

/// La mejor de las versiones calificadas: `(posición, nota)`. Si una se calificó
/// con Whisper y otra solo con la melodía, gana Whisper (oye las palabras). En
/// empate gana la primera (la que ya estaba, o la de duración más parecida).
pub fn best(ratings: &[Option<Rating>]) -> Option<(usize, &Rating)> {
    let mut out: Option<(usize, &Rating)> = None;
    for (i, r) in ratings.iter().enumerate() {
        let Some(r) = r else { continue };
        let better = match out {
            None => true,
            Some((_, b)) => match (r.by, b.by) {
                (RatedBy::Whisper, RatedBy::Melody) => true,
                (RatedBy::Melody, RatedBy::Whisper) => false,
                _ => r.score > b.score + 0.001,
            },
        };
        if better {
            out = Some((i, r));
        }
    }
    out
}

/// Cuánto mejor tiene que calificar otra versión para reemplazar a la que ya
/// estaba (con la melodía se mide más grueso): así no se cambia por ruido.
const KEEP_WHISPER: f32 = 0.05;
const KEEP_MELODY: f32 = 0.1;

/// Cuál usar: la mejor, salvo que la primera (la que ya estaba) califique casi igual.
pub fn choose(ratings: &[Option<Rating>]) -> Option<usize> {
    let (i, r) = best(ratings)?;
    let keep = |cur: &Rating| cur.by == r.by && r.score < cur.score + if r.by == RatedBy::Whisper { KEEP_WHISPER } else { KEEP_MELODY };
    Some(if i > 0 && ratings[0].as_ref().is_some_and(keep) { 0 } else { i })
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORDS: [&str; 12] = ["sol", "luna", "mar", "cielo", "fuego", "tierra", "viento", "noche", "dia", "flor", "rio", "monte"];

    /// Una canción de 16 líneas de 4 palabras, cada línea cada 4 s desde los 10 s.
    fn sung() -> Vec<LyricLine> {
        (0..16)
            .map(|i| {
                let text = (0..4).map(|k| WORDS[(i * 4 + k) % WORDS.len()]).collect::<Vec<_>>().join(" ") + &format!(" n{i}");
                LyricLine { t_ms: 10_000 + i as u64 * 4_000, text }
            })
            .collect()
    }

    /// Lo que oiría Whisper si se canta `lines` tal cual.
    fn hear(lines: &[LyricLine]) -> Vec<Heard> {
        lines
            .iter()
            .flat_map(|l| {
                l.text.split(' ').enumerate().map(move |(k, w)| Heard { t_ms: l.t_ms + k as u64 * 400, word: w.into(), end_ms: None })
            })
            .collect()
    }

    fn moved(lines: &[LyricLine], ms: i64) -> Vec<LyricLine> {
        taki_core::sync::shift(lines, ms)
    }

    #[test]
    fn a_version_that_fits_is_good() {
        let song = sung();
        let r = rate(&song, Some(&hear(&song)), None).unwrap();
        assert_eq!(r.by, RatedBy::Whisper);
        assert!(r.good(), "{r:?}");
        assert_eq!(r.shift_ms, 0);
    }

    #[test]
    fn a_shifted_version_is_moved_and_then_fits() {
        let song = sung();
        let late = moved(&song, 2_500);
        let r = rate(&late, Some(&hear(&song)), None).unwrap();
        assert!((r.shift_ms + 2_500).abs() <= 300, "{r:?}");
        assert!(r.good(), "ya corrida tiene que calzar: {r:?}");
    }

    #[test]
    fn the_version_with_the_right_words_and_times_wins_even_if_listed_later() {
        let song = sung();
        let heard = hear(&song);
        // 1.ª: otra canción. 2.ª: misma letra con los tiempos de otra versión (estiradas).
        // 3.ª: la buena, corrida 1 s.
        let other_song: Vec<LyricLine> =
            (0..16).map(|i| LyricLine { t_ms: 10_000 + i * 4_000, text: format!("nada que ver aqui x{i}") }).collect();
        let stretched: Vec<LyricLine> =
            song.iter().enumerate().map(|(i, l)| LyricLine { t_ms: 10_000 + i as u64 * 5_300, text: l.text.clone() }).collect();
        let good = moved(&song, 1_000);
        let ratings: Vec<_> = [other_song, stretched, good].iter().map(|v| rate(v, Some(&heard), None)).collect();
        let (i, r) = best(&ratings).unwrap();
        assert_eq!(i, 2, "{ratings:?}");
        assert!(r.good());
        assert!(ratings[0].as_ref().is_none_or(Rating::wrong), "la de otra canción: {:?}", ratings[0]);
        assert!(ratings[1].as_ref().unwrap().needs_resync(), "las palabras están pero no los tiempos: {:?}", ratings[1]);
    }

    #[test]
    fn whisper_beats_melody_and_ties_keep_the_first() {
        let w = Some(Rating { score: 0.3, shift_ms: 0, matched: Some(0.5), on_time: Some(0.6), by: RatedBy::Whisper });
        let m = Some(Rating { score: 0.9, shift_ms: 0, matched: None, on_time: None, by: RatedBy::Melody });
        assert_eq!(best(&[m.clone(), w.clone()]).unwrap().0, 1);
        assert_eq!(best(&[w.clone(), w.clone()]).unwrap().0, 0);
        assert_eq!(best(&[None, m]).unwrap().0, 1);
        assert!(best(&[None, None]).is_none());
    }

    #[test]
    fn the_current_one_stays_unless_another_is_clearly_better() {
        let r = |score: f32| Some(Rating { score, shift_ms: 0, matched: Some(0.9), on_time: Some(score), by: RatedBy::Whisper });
        assert_eq!(choose(&[r(0.80), r(0.82)]), Some(0), "casi igual: queda la de antes");
        assert_eq!(choose(&[r(0.60), r(0.82)]), Some(1));
        assert_eq!(choose(&[None, r(0.5)]), Some(1), "la de antes no se pudo calificar");
    }

    #[test]
    fn without_whisper_the_melody_decides() {
        // Voz en [inicio, inicio + 2 s) de cada línea.
        let song = sung();
        let mut notes = vec![None; 800];
        for l in &song {
            for n in notes.iter_mut().skip(l.t_ms as usize / 100).take(20) {
                *n = Some(6_000);
            }
        }
        let track = RefTrack { step_ms: 100, notes };
        let on_time = rate(&song, None, Some(&track)).unwrap();
        assert_eq!(on_time.by, RatedBy::Melody);
        assert!(on_time.good(), "{on_time:?}");
        let off: Vec<LyricLine> =
            song.iter().enumerate().map(|(i, l)| LyricLine { t_ms: 3_000 + i as u64 * 4_700, text: l.text.clone() }).collect();
        let worse = rate(&off, None, Some(&track)).unwrap();
        assert!(worse.score < on_time.score, "{worse:?} vs {on_time:?}");
    }
}
