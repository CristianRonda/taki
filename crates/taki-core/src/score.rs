//! Puntaje de voz: compara la nota que canta cada persona (medida en su
//! celular) con la melodía de referencia de la canción.
//!
//! Todo en «cents» MIDI (nota × 100): 6900 = La 440 Hz. La afinación no
//! depende de la octava: un hombre puede cantar una octava abajo.

use crate::model::{LyricLine, VoiceScore};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Frames de referencia y de micrófono: uno cada `FRAME_MS`.
pub const FRAME_MS: u32 = 100;
/// Hasta aquí (en cents) cuenta como afinado.
pub const IN_TUNE_CENTS: i32 = 100;
/// Hasta aquí es «¡Perfecto!».
pub const PERFECT_CENTS: i32 = 35;
/// Cada tantos frames afinados seguidos sube el combo.
pub const COMBO_FRAMES: u32 = 10;

/// Melodía de referencia: una nota (o silencio) cada `step_ms`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RefTrack {
    pub step_ms: u32,
    /// Cents MIDI, o `null` donde no hay voz clara.
    pub notes: Vec<Option<i32>>,
}

impl RefTrack {
    pub fn at(&self, t_ms: u64) -> Option<i32> {
        if self.step_ms == 0 {
            return None;
        }
        self.notes.get((t_ms / self.step_ms as u64) as usize).copied().flatten()
    }
    pub fn has_notes(&self) -> bool {
        self.notes.iter().filter(|n| n.is_some()).count() > 20
    }
}

/// Lo que manda el celular: en qué momento de la canción y qué nota oyó.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PitchFrame {
    #[ts(type = "number")]
    pub t_ms: u64,
    /// `None`: silencio o ruido.
    pub cents: Option<i32>,
    /// Volumen en dB relativo a la voz calibrada de ese celular (0 = como
    /// cantó «aaa» al calibrar). Lo usan los equipos para saber de quién es la nota.
    #[serde(default)]
    #[ts(optional)]
    pub level: Option<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum VoiceHint {
    /// No se te escucha (y deberías estar cantando).
    Silent,
    Up,
    Down,
    Good,
    Perfect,
}

/// Respuesta en vivo para la TV y el celular de quien canta.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VoiceLive {
    pub points: u32,
    pub combo: u32,
    pub hint: VoiceHint,
    /// Puntos ganados en este tramo («+250»).
    pub gained: u32,
    pub cents: Option<i32>,
    pub target: Option<i32>,
    /// % afinado hasta ahora (si ya hubo notas para comparar).
    #[serde(default)]
    pub tuning: Option<u8>,
    /// Cómo va el puntaje final (0 – 10.000) con lo cantado hasta ahora.
    #[serde(default)]
    pub score: Option<u32>,
}

/// Distancia entre dos notas sin importar la octava (−600 … 600 cents).
pub fn interval(sung: i32, target: i32) -> i32 {
    let d = (sung - target).rem_euclid(1200);
    if d > 600 {
        d - 1200
    } else {
        d
    }
}

/// ¿Hay una línea de letra cantándose en `t_ms`? Una línea dura hasta la
/// siguiente, con un máximo de 6 s (después suele venir un instrumental).
pub fn line_active(lines: &[LyricLine], t_ms: u64) -> bool {
    let Some(i) = lines.iter().rposition(|l| l.t_ms <= t_ms) else { return false };
    let l = &lines[i];
    if l.text.trim().is_empty() {
        return false;
    }
    let end = lines.get(i + 1).map_or(l.t_ms + 6_000, |n| n.t_ms.min(l.t_ms + 6_000));
    t_ms < end
}

#[derive(Debug, Clone, Default)]
pub struct VoiceTracker {
    /// Frames donde la referencia tiene nota y la persona cantó.
    both: u32,
    in_tune: u32,
    /// Frames dentro de líneas de letra / de esos, con voz.
    in_lines: u32,
    voiced_in_lines: u32,
    run: u32,
    pub combo: u32,
    best_combo: u32,
    live_points: u32,
    last_t: Option<u64>,
    /// (inicio, % afinado) del mejor tramo de 5 s, para «Mejor momento».
    window: Vec<bool>,
    best_window: Option<(u64, u8)>,
}

impl VoiceTracker {
    /// Procesa un frame. Ignora frames repetidos o que vienen de atrás.
    pub fn feed(&mut self, f: PitchFrame, reference: &RefTrack, in_line: bool) -> VoiceLive {
        let target = reference.at(f.t_ms);
        let dup = self.last_t.is_some_and(|t| f.t_ms <= t);
        let mut gained = 0;
        let mut hint = VoiceHint::Good;
        if !dup {
            self.last_t = Some(f.t_ms);
            if in_line {
                self.in_lines += 1;
                if f.cents.is_some() {
                    self.voiced_in_lines += 1;
                }
            }
            match (f.cents, target) {
                (Some(c), Some(t)) => {
                    self.both += 1;
                    let d = interval(c, t);
                    if d.abs() <= IN_TUNE_CENTS {
                        self.in_tune += 1;
                        self.run += 1;
                        gained = if d.abs() <= PERFECT_CENTS { 25 } else { 15 };
                        if self.run.is_multiple_of(COMBO_FRAMES) {
                            self.combo += 1;
                            self.best_combo = self.best_combo.max(self.combo);
                            gained += 50 * self.combo.min(10);
                        }
                        hint = if d.abs() <= PERFECT_CENTS { VoiceHint::Perfect } else { VoiceHint::Good };
                    } else {
                        self.run = 0;
                        self.combo = 0;
                        hint = if d < 0 { VoiceHint::Up } else { VoiceHint::Down };
                    }
                    self.push_window(f.t_ms, d.abs() <= IN_TUNE_CENTS);
                }
                (None, _) if in_line => {
                    hint = VoiceHint::Silent;
                    self.run = 0;
                }
                // Línea sin nota clara (partes habladas o rapeadas): cantar a
                // tiempo también mantiene la racha, aunque suma menos.
                (Some(_), None) if in_line => {
                    self.run += 1;
                    gained = 5;
                    if self.run.is_multiple_of(COMBO_FRAMES) {
                        self.combo += 1;
                        self.best_combo = self.best_combo.max(self.combo);
                        gained += 25 * self.combo.min(10);
                    }
                }
                _ => {}
            }
            self.live_points = (self.live_points + gained).min(self.score_cap());
        }
        let so_far = self.result();
        VoiceLive {
            points: self.live_points,
            combo: self.combo,
            hint,
            gained,
            cents: f.cents,
            target,
            tuning: (self.both > 0).then(|| so_far.map_or(0, |r| r.tuning)),
            score: so_far.map(|r| r.points),
        }
    }

    fn push_window(&mut self, t_ms: u64, ok: bool) {
        const N: usize = (5_000 / FRAME_MS) as usize;
        self.window.push(ok);
        if self.window.len() > N {
            self.window.remove(0);
        }
        if self.window.len() == N {
            let pct = (self.window.iter().filter(|x| **x).count() * 100 / N) as u8;
            if self.best_window.is_none_or(|(_, p)| pct > p) {
                self.best_window = Some((t_ms.saturating_sub(5_000), pct));
            }
        }
    }

    /// Los puntos en vivo nunca pasan del puntaje final posible.
    fn score_cap(&self) -> u32 {
        10_000
    }

    pub fn sang(&self) -> bool {
        self.voiced_in_lines > 0 || self.both > 0
    }

    /// Puntaje final (0 – 10.000): 70 % afinación y 30 % ritmo. Sin melodía de
    /// referencia (letra sin voz clara) solo cuenta el ritmo.
    pub fn result(&self) -> Option<VoiceScore> {
        if !self.sang() {
            return None;
        }
        let rhythm = if self.in_lines == 0 { 0.0 } else { self.voiced_in_lines as f32 / self.in_lines as f32 };
        let tuning = if self.both == 0 { None } else { Some(self.in_tune as f32 / self.both as f32) };
        let combo_bonus = (self.best_combo as f32 * 0.01).min(0.05);
        let raw = match tuning {
            Some(t) => 0.7 * t + 0.3 * rhythm + combo_bonus,
            None => 0.9 * rhythm,
        };
        Some(VoiceScore {
            points: (raw.clamp(0.0, 1.0) * 10_000.0).round() as u32,
            tuning: (tuning.unwrap_or(0.0) * 100.0).round() as u8,
            rhythm: (rhythm * 100.0).round() as u8,
        })
    }

    /// Inicio (ms) y % afinado del mejor tramo de 5 s.
    pub fn best_moment(&self) -> Option<(u64, u8)> {
        self.best_window.filter(|(_, p)| *p >= 60)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rapping_in_time_keeps_the_combo() {
        let reference = RefTrack { step_ms: FRAME_MS, notes: vec![None; 100] };
        let mut v = VoiceTracker::default();
        let mut last = None;
        for i in 0..20 {
            last = Some(v.feed(PitchFrame { t_ms: i * FRAME_MS as u64, cents: Some(6000), level: None }, &reference, true));
        }
        let last = last.unwrap();
        assert_eq!(last.combo, 2);
        assert!(last.points > 100, "{}", last.points);
        assert_eq!(v.result().unwrap().rhythm, 100);
    }

    fn track(note: i32, n: usize) -> RefTrack {
        RefTrack { step_ms: FRAME_MS, notes: vec![Some(note); n] }
    }
    fn lines() -> Vec<LyricLine> {
        vec![LyricLine { t_ms: 0, text: "la la".into() }, LyricLine { t_ms: 5_000, text: "le le".into() }]
    }

    #[test]
    fn interval_ignores_octaves() {
        assert_eq!(interval(6900, 6900), 0);
        assert_eq!(interval(5700, 6900), 0, "una octava abajo también vale");
        assert_eq!(interval(6850, 6900), -50);
        assert_eq!(interval(7000 + 1200, 6900), 100);
        assert_eq!(interval(6300, 6900).abs(), 600, "un tritono queda en el borde");
    }

    #[test]
    fn lines_end_at_next_line_or_after_six_seconds() {
        let l = vec![
            LyricLine { t_ms: 1_000, text: "uno".into() },
            LyricLine { t_ms: 3_000, text: "".into() },
            LyricLine { t_ms: 20_000, text: "dos".into() },
        ];
        assert!(!line_active(&l, 500));
        assert!(line_active(&l, 2_000));
        assert!(!line_active(&l, 3_500), "línea vacía = instrumental");
        assert!(line_active(&l, 25_000));
        assert!(!line_active(&l, 26_500));
    }

    #[test]
    fn in_tune_singing_scores_high_and_builds_combo() {
        let r = track(6900, 100);
        let mut v = VoiceTracker::default();
        let mut last = None;
        for i in 0..100 {
            last = Some(v.feed(PitchFrame { t_ms: i * 100, cents: Some(6905), level: None }, &r, true));
        }
        let live = last.unwrap();
        assert_eq!(live.hint, VoiceHint::Perfect);
        assert_eq!(live.combo, 10);
        let s = v.result().unwrap();
        assert_eq!((s.tuning, s.rhythm), (100, 100));
        assert_eq!(s.points, 10_000);
        assert!(v.best_moment().is_some());
    }

    #[test]
    fn hints_say_up_or_down_and_silence_in_lines() {
        let r = track(6900, 10);
        let mut v = VoiceTracker::default();
        assert_eq!(v.feed(PitchFrame { t_ms: 0, cents: Some(6700), level: None }, &r, true).hint, VoiceHint::Up);
        assert_eq!(v.feed(PitchFrame { t_ms: 100, cents: Some(7100), level: None }, &r, true).hint, VoiceHint::Down);
        assert_eq!(v.feed(PitchFrame { t_ms: 200, cents: None, level: None }, &r, true).hint, VoiceHint::Silent);
        // Frame repetido o viejo: no cuenta dos veces.
        let before = v.result();
        v.feed(PitchFrame { t_ms: 200, cents: Some(6900), level: None }, &r, true);
        assert_eq!(v.result(), before);
    }

    #[test]
    fn half_tuned_half_silent() {
        let r = track(6000, 100);
        let mut v = VoiceTracker::default();
        let ls = lines();
        for i in 0..100u64 {
            let t = i * 100;
            let cents = if i % 2 == 0 { Some(6000) } else { None };
            v.feed(PitchFrame { t_ms: t, cents, level: None }, &r, line_active(&ls, t));
        }
        let s = v.result().unwrap();
        assert_eq!(s.tuning, 100);
        assert_eq!(s.rhythm, 50);
        assert_eq!(s.points, 8_500);
    }

    #[test]
    fn nobody_sang_means_no_voice_score() {
        let r = track(6000, 10);
        let mut v = VoiceTracker::default();
        for i in 0..10 {
            v.feed(PitchFrame { t_ms: i * 100, cents: None, level: None }, &r, false);
        }
        assert_eq!(v.result(), None);
    }

    #[test]
    fn without_reference_only_rhythm_counts() {
        let r = RefTrack { step_ms: FRAME_MS, notes: vec![None; 50] };
        let mut v = VoiceTracker::default();
        for i in 0..50 {
            v.feed(PitchFrame { t_ms: i * 100, cents: Some(6000), level: None }, &r, true);
        }
        let s = v.result().unwrap();
        assert_eq!(s.tuning, 0);
        assert_eq!(s.points, 9_000);
    }
}
