//! Alinear la letra con el audio. La letra con tiempos (LRCLIB) a veces viene de
//! otra versión de la canción (otra intro, otro master) y queda corrida un
//! segundo o más respecto al audio que bajamos de YouTube.
//!
//! Idea: con la voz separada con IA se sabe dónde arranca a cantar (después de
//! un silencio). Cada línea de la letra debería empezar en uno de esos arranques.
//! Se mide, línea por línea, la distancia al arranque más cercano y se toma la
//! mediana: así unas pocas líneas mal marcadas no tuercen el resultado.
//! Con la canción mezclada no sirve (los instrumentos parecen voz): ahí no se toca.

use crate::model::LyricLine;
use crate::score::RefTrack;

/// Lo más lejos que se busca el arranque de cada línea, para cada lado.
pub const MAX_SHIFT_MS: i64 = 2_000;
/// Hacen falta al menos estas líneas con un arranque cerca para opinar.
const MIN_MATCHES: usize = 8;
/// Silencio mínimo antes de un arranque de voz.
const GAP_MS: i64 = 300;
/// Menos que esto no se nota: no se mueve.
const MIN_SHIFT_MS: i64 = 150;

/// Momentos (ms) en que la voz arranca después de un silencio.
pub fn voice_onsets(track: &RefTrack) -> Vec<i64> {
    let step = track.step_ms.max(1) as i64;
    let gap = (GAP_MS / step).max(1) as usize;
    let v: Vec<bool> = track.notes.iter().map(Option::is_some).collect();
    (gap..v.len()).filter(|&i| v[i] && !v[i - gap..i].iter().any(|x| *x)).map(|i| i as i64 * step).collect()
}

/// Cuántos ms hay que sumarle a cada línea (negativo = que salga antes) para que
/// calce con la voz. `track` tiene que salir de la voz separada. `None` si no hay
/// datos suficientes o la letra ya está bien.
pub fn estimate_offset(track: &RefTrack, lines: &[LyricLine]) -> Option<i64> {
    let onsets = voice_onsets(track);
    if onsets.is_empty() {
        return None;
    }
    let mut diffs: Vec<i64> = lines
        .iter()
        .filter(|l| !l.text.trim().is_empty())
        .filter_map(|l| {
            let t = l.t_ms as i64;
            let near = onsets.iter().copied().min_by_key(|o| (o - t).abs())?;
            ((near - t).abs() <= MAX_SHIFT_MS).then_some(near - t)
        })
        .collect();
    if diffs.len() < MIN_MATCHES {
        return None;
    }
    diffs.sort_unstable();
    let median = diffs[diffs.len() / 2];
    // Redondeado a 50 ms: más fino no tiene sentido con cuadros de 100 ms.
    let rounded = (median as f64 / 50.0).round() as i64 * 50;
    (rounded.abs() >= MIN_SHIFT_MS).then_some(rounded)
}

/// El desfase por arranques de voz, solo si adelanta la letra. Medido contra
/// Whisper en 78 canciones reales: cuando corría la letra más tarde, empeoró
/// 39 de 40 (la voz se detecta cuando ya hay una nota afinada, después de las
/// consonantes, y eso lo atrasa ~0,4 s); cuando la adelantaba, mejoró 9 de 13.
pub fn onset_offset(track: &RefTrack, lines: &[LyricLine]) -> Option<i64> {
    estimate_offset(track, lines).filter(|ms| *ms < 0)
}

/// Qué tan cerca de un arranque de voz tiene que empezar una línea para contar
/// como «en su lugar».
const FIT_MS: i64 = 600;

/// ¿La letra calza con lo que se canta? La parte (0–1) de las líneas que,
/// después del desfase automático, empiezan cerca de un arranque de voz. Una
/// letra de otra versión (otro orden, otras pausas) queda muy por debajo.
/// `None` si no hay voz o muy pocas líneas para opinar.
pub fn fit(track: &RefTrack, lines: &[LyricLine]) -> Option<f32> {
    let onsets = voice_onsets(track);
    let sung: Vec<i64> = lines.iter().filter(|l| !l.text.trim().is_empty()).map(|l| l.t_ms as i64).collect();
    if onsets.is_empty() || sung.len() < MIN_MATCHES {
        return None;
    }
    let off = estimate_offset(track, lines).unwrap_or(0);
    let near = sung.iter().filter(|&&t| onsets.iter().any(|o| (o - (t + off)).abs() <= FIT_MS)).count();
    Some(near as f32 / sung.len() as f32)
}

/// Lo más que se deja mover la letra a mano, para cada lado.
pub const MAX_MANUAL_MS: i64 = 10_000;

/// El desfase nuevo después de un ajuste a mano.
pub fn nudge(current_ms: i64, delta_ms: i64) -> i64 {
    (current_ms + delta_ms).clamp(-MAX_MANUAL_MS, MAX_MANUAL_MS)
}

/// La letra movida `offset_ms` (sin tiempos negativos).
pub fn shift(lines: &[LyricLine], offset_ms: i64) -> Vec<LyricLine> {
    lines.iter().map(|l| LyricLine { t_ms: (l.t_ms as i64 + offset_ms).max(0) as u64, text: l.text.clone() }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Voz en [inicio, inicio + 2 s) de cada línea; las líneas cada 4 s.
    fn song(voice_shift_ms: i64) -> (RefTrack, Vec<LyricLine>) {
        let lines: Vec<LyricLine> = (0..20).map(|i| LyricLine { t_ms: 5_000 + i * 4_000, text: format!("línea {i}") }).collect();
        let mut notes = vec![None; 1_000];
        for l in &lines {
            let a = (l.t_ms as i64 + voice_shift_ms) / 100;
            for (k, n) in notes.iter_mut().enumerate().skip(a as usize).take(20) {
                *n = Some(6_000 + (k as i32 % 3) * 100);
            }
        }
        (RefTrack { step_ms: 100, notes }, lines)
    }

    #[test]
    fn finds_lyrics_that_come_late() {
        // La voz arranca 1 s antes de lo que dice la letra: hay que adelantarla.
        let (track, lines) = song(-1_000);
        let got = estimate_offset(&track, &lines).expect("debería mover la letra");
        assert!((got + 1_000).abs() <= 100, "{got}");
    }

    #[test]
    fn finds_lyrics_that_come_early() {
        let (track, lines) = song(1_500);
        let got = estimate_offset(&track, &lines).expect("debería mover la letra");
        assert!((got - 1_500).abs() <= 100, "{got}");
    }

    #[test]
    fn leaves_good_lyrics_alone() {
        let (track, lines) = song(0);
        assert_eq!(estimate_offset(&track, &lines), None);
    }

    #[test]
    fn no_opinion_without_voice() {
        let (_, lines) = song(0);
        assert_eq!(estimate_offset(&RefTrack { step_ms: 100, notes: vec![None; 1_000] }, &lines), None);
    }

    #[test]
    fn good_lyrics_fit_and_lyrics_from_another_version_do_not() {
        let (track, lines) = song(800);
        assert!(fit(&track, &lines).unwrap() > 0.9, "corrida pero en orden: calza");
        // Otra versión: los tiempos no tienen nada que ver con la voz.
        let other: Vec<LyricLine> =
            lines.iter().enumerate().map(|(i, l)| LyricLine { t_ms: 2_000 + i as u64 * 2_700, text: l.text.clone() }).collect();
        assert!(fit(&track, &other).unwrap() < 0.5, "{:?}", fit(&track, &other));
    }

    #[test]
    fn manual_nudge_has_a_limit() {
        assert_eq!(nudge(-250, -250), -500);
        assert_eq!(nudge(9_900, 500), MAX_MANUAL_MS);
    }

    #[test]
    fn shift_never_goes_negative() {
        let lines = vec![LyricLine { t_ms: 300, text: "a".into() }, LyricLine { t_ms: 2_000, text: "b".into() }];
        let out = shift(&lines, -500);
        assert_eq!((out[0].t_ms, out[1].t_ms), (0, 1_500));
    }

    /// Con canciones de verdad: `TAKI_SYNC_DIR` con `<id>.melody2.json` y `<id>.lyrics.json`.
    #[test]
    #[ignore]
    fn real_songs() {
        let dir = std::env::var("TAKI_SYNC_DIR").expect("TAKI_SYNC_DIR");
        for e in std::fs::read_dir(&dir).unwrap().flatten() {
            let p = e.path();
            let name = p.file_name().unwrap().to_string_lossy().to_string();
            let Some(id) = name.strip_suffix(".lyrics.json") else { continue };
            let lines: Vec<LyricLine> = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
            let track: RefTrack =
                serde_json::from_str(&std::fs::read_to_string(p.with_file_name(format!("{id}.melody2.json"))).unwrap()).unwrap();
            println!(
                "{id}: offset={:?} fit={:?} arranques={}",
                estimate_offset(&track, &lines),
                fit(&track, &lines),
                voice_onsets(&track).len()
            );
        }
    }

    #[test]
    fn onset_offset_only_moves_the_lyrics_earlier() {
        // La voz llega 800 ms después de la línea: no se atrasa la letra.
        let (track, lines) = song(800);
        assert_eq!(onset_offset(&track, &lines), None);
        let (track, lines) = song(-800);
        assert!(onset_offset(&track, &lines).is_some_and(|ms| ms < 0));
    }
}
