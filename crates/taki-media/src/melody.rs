//! Melodía de referencia para el puntaje de voz: una nota cada 100 ms.
//!
//! Sale del audio original con el detector de tono YIN sobre el canal central
//! (donde casi siempre está la voz), quitando los graves para que el bajo y el
//! bombo no confundan. No es perfecto en mezclas muy cargadas, pero alcanza
//! para saber si alguien va afinado. En modo demo se usa la melodía exacta.

use crate::demo::DemoSong;
use std::path::{Path, PathBuf};
use taki_core::score::{RefTrack, FRAME_MS};
use tokio::process::Command;

const RATE: u32 = 16_000;
const WINDOW: usize = 1_024;
const MIN_HZ: f32 = 90.0;
const MAX_HZ: f32 = 900.0;
const YIN_THRESHOLD: f32 = 0.15;
/// Si ningún valle baja del umbral (música mezclada), se acepta el mínimo
/// global hasta este valor: la voz casi nunca sale limpia en una canción.
const YIN_FALLBACK: f32 = 0.35;

/// El número sube cuando cambia cómo se saca la melodía: así las guardadas
/// con la versión vieja se vuelven a calcular solas.
pub fn path_for(audio: &Path) -> PathBuf {
    let stem = audio.file_stem().unwrap_or_default().to_string_lossy();
    audio.with_file_name(format!("{stem}.melody2.json"))
}

pub fn load(path: &Path) -> Option<RefTrack> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

pub fn save(path: &Path, t: &RefTrack) -> anyhow::Result<()> {
    std::fs::write(path, serde_json::to_vec(t)?)?;
    Ok(())
}

/// De dónde sale la melodía.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// La canción mezclada: se filtra la banda de la voz, pero los instrumentos se cuelan.
    Mix,
    /// La voz sola, separada con IA: casi sin instrumentos.
    Vocals,
}

/// Decodifica el audio (mono, 16 kHz) con ffmpeg y saca la melodía.
pub async fn extract(ffmpeg: &Path, audio: &Path, source: Source) -> anyhow::Result<RefTrack> {
    let filter = match source {
        // Centro (L+R), sin graves (bajo y bombo) y sin agudos (platillos):
        // queda sobre todo la banda de la voz.
        Source::Mix => "pan=mono|c0=0.5*c0+0.5*c1,highpass=f=180,highpass=f=180,lowpass=f=1400,lowpass=f=1400",
        // La voz separada ya viene limpia: solo se saca el retumbe de abajo.
        Source::Vocals => "pan=mono|c0=0.5*c0+0.5*c1,highpass=f=70",
    };
    let out = Command::new(ffmpeg)
        .kill_on_drop(true)
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(audio)
        .args(["-af", filter, "-ar", &RATE.to_string(), "-f", "f32le", "-"])
        .output()
        .await?;
    if !out.status.success() {
        anyhow::bail!("ffmpeg no pudo leer el audio: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    let samples: Vec<f32> = out.stdout.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).collect();
    Ok(track(&samples, RATE))
}

/// Melodía de una señal mono.
pub fn track(samples: &[f32], rate: u32) -> RefTrack {
    let step = (rate as u64 * FRAME_MS as u64 / 1000) as usize;
    let mut notes = vec![];
    let mut i = 0;
    // Nivel de referencia para separar voz de silencio.
    let loud = rms(samples).max(1e-4);
    while i + WINDOW <= samples.len() {
        let w = &samples[i..i + WINDOW];
        notes.push(if rms(w) > loud * 0.35 { yin(w, rate).map(hz_to_cents) } else { None });
        i += step;
    }
    RefTrack { step_ms: FRAME_MS, notes: smooth(notes) }
}

fn rms(x: &[f32]) -> f32 {
    if x.is_empty() {
        return 0.0;
    }
    (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
}

/// Frecuencia fundamental con YIN (de Cheveigné y Kawahara, 2002).
pub fn yin(w: &[f32], rate: u32) -> Option<f32> {
    let min_lag = (rate as f32 / MAX_HZ) as usize;
    let max_lag = ((rate as f32 / MIN_HZ) as usize).min(w.len() / 2);
    let n = w.len() - max_lag;
    let mut d = vec![0f32; max_lag + 1];
    for (lag, dv) in d.iter_mut().enumerate().skip(1) {
        *dv = (0..n).map(|j| (w[j] - w[j + lag]).powi(2)).sum();
    }
    // Diferencia normalizada acumulada.
    let mut cmnd = vec![1f32; max_lag + 1];
    let mut acc = 0.0;
    for lag in 1..=max_lag {
        acc += d[lag];
        cmnd[lag] = if acc > 0.0 { d[lag] * lag as f32 / acc } else { 1.0 };
    }
    // Interpolación parabólica para más precisión.
    let refine = |lag: usize| {
        let (a, b, c) = (cmnd[lag - 1], cmnd[lag], cmnd[lag + 1]);
        let den = a + c - 2.0 * b;
        let shift = if den.abs() > 1e-9 { 0.5 * (a - c) / den } else { 0.0 };
        rate as f32 / (lag as f32 + shift)
    };
    let mut lag = min_lag.max(2);
    let mut best = lag;
    while lag < max_lag {
        if cmnd[lag] < YIN_THRESHOLD {
            while lag + 1 < max_lag && cmnd[lag + 1] < cmnd[lag] {
                lag += 1;
            }
            return Some(refine(lag));
        }
        if cmnd[lag] < cmnd[best] {
            best = lag;
        }
        lag += 1;
    }
    (cmnd[best] < YIN_FALLBACK).then(|| refine(best))
}

pub fn hz_to_cents(hz: f32) -> i32 {
    (6900.0 + 1200.0 * (hz / 440.0).log2()).round() as i32
}

/// Quita notas sueltas de un solo frame (suelen ser errores) y suaviza con la
/// mediana de 5 para que la guía no salte con cada vibración.
fn smooth(n: Vec<Option<i32>>) -> Vec<Option<i32>> {
    let n = median5(n);
    (0..n.len())
        .map(|i| {
            let prev = i.checked_sub(1).and_then(|j| n[j]);
            let next = n.get(i + 1).copied().flatten();
            match n[i] {
                Some(_) if prev.is_none() && next.is_none() => None,
                // Salto de octava aislado: se corrige al vecino.
                Some(c) if prev.is_some_and(|p| (p - c).abs() > 900) && next.is_some_and(|q| (q - c).abs() > 900) => prev,
                x => x,
            }
        })
        .collect()
}

fn median5(n: Vec<Option<i32>>) -> Vec<Option<i32>> {
    (0..n.len())
        .map(|i| {
            let c = n[i]?;
            let mut w: Vec<i32> =
                (i.saturating_sub(2)..(i + 3).min(n.len())).filter_map(|j| n[j]).filter(|v| (v - c).abs() < 700).collect();
            w.sort_unstable();
            Some(w[w.len() / 2])
        })
        .collect()
}

/// La melodía exacta de una canción demo (una nota por tiempo).
pub fn demo_track(s: &DemoSong) -> RefTrack {
    let total_ms = crate::demo::duration_s(s) as u64 * 1000;
    let beat_ms = 60_000.0 / s.bpm as f64;
    let notes = (0..total_ms / FRAME_MS as u64)
        .map(|f| {
            let t = (f * FRAME_MS as u64) as f64;
            let b = (t / beat_ms) as usize;
            let in_beat = (t % beat_ms) / beat_ms;
            let n = s.melody[b % s.melody.len()];
            (n > 0 && in_beat < 0.85).then_some(n as i32 * 100)
        })
        .collect();
    RefTrack { step_ms: FRAME_MS, notes }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    fn tone(hz: f32, secs: f32) -> Vec<f32> {
        (0..(RATE as f32 * secs) as usize).map(|i| (TAU * hz * i as f32 / RATE as f32).sin() * 0.5).collect()
    }

    #[test]
    fn yin_finds_the_note() {
        let f = yin(&tone(440.0, 0.1)[..WINDOW], RATE).unwrap();
        assert!((f - 440.0).abs() < 2.0, "{f}");
        let f = yin(&tone(196.0, 0.1)[..WINDOW], RATE).unwrap();
        assert!((f - 196.0).abs() < 1.5, "{f}");
        assert_eq!(hz_to_cents(440.0), 6900);
        assert_eq!(hz_to_cents(261.63), 6000);
    }

    #[test]
    fn track_has_notes_and_silences() {
        let mut s = tone(330.0, 1.0);
        s.extend(vec![0.0; RATE as usize]);
        s.extend(tone(262.0, 1.0));
        let t = track(&s, RATE);
        assert_eq!(t.step_ms, FRAME_MS);
        let c = |ms: u64| t.at(ms);
        assert!((c(500).unwrap() - 6400).abs() < 20);
        assert_eq!(c(1_500), None);
        assert!((c(2_500).unwrap() - 6000).abs() < 20);
    }

    #[test]
    fn demo_track_matches_the_written_melody() {
        let s = &crate::demo::CATALOG[0];
        let t = demo_track(s);
        assert_eq!(t.at(0), Some(6700));
        assert!(t.has_notes());
    }
}

#[cfg(test)]
mod real_audio {
    /// Diagnóstico con un audio de verdad: `TAKI_MELODY_FILE=… cargo test -p taki-media real_audio -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn coverage_of_a_real_song() {
        let Ok(f) = std::env::var("TAKI_MELODY_FILE") else { return };
        let ff = crate::tools::find(crate::tools::Tool::Ffmpeg, std::path::Path::new("/nonexistent")).expect("ffmpeg");
        let src = if f.contains("vocals") { super::Source::Vocals } else { super::Source::Mix };
        let t = super::extract(&ff, std::path::Path::new(&f), src).await.unwrap();
        println!("{f} ({src:?})");
        if let Ok(out) = std::env::var("TAKI_MELODY_OUT") {
            super::save(std::path::Path::new(&out), &t).unwrap();
        }
        let voiced = t.notes.iter().filter(|n| n.is_some()).count();
        println!("frames={} con nota={} ({}%)", t.notes.len(), voiced, voiced * 100 / t.notes.len().max(1));
        let from: usize = std::env::var("TAKI_MELODY_FROM").ok().and_then(|v| v.parse().ok()).unwrap_or(300);
        let line: String =
            t.notes.iter().skip(from).take(200).map(|n| n.map_or('.', |c| char::from(b'a' + ((c / 100) % 26) as u8))).collect();
        println!("{line}");
    }
}
