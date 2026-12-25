//! Quién canta cada línea cuando la canción tiene varias voces («Aventura &
//! Don Omar»). Con la voz ya separada, un modelo pequeño de reconocimiento de
//! voces (ECAPA-TDNN, ~80 MB, se instala con la separación) saca la «huella»
//! de cada línea; aquí se agrupan en tantas voces como artistas tenga la
//! canción. Todo en la compu, sin internet. Lo que salga mal se corrige a mano
//! en la Biblioteca.

use std::path::{Path, PathBuf};
use std::time::Duration;
use taki_core::LyricLine;
use tokio::process::Command;

/// Una línea que cantan todos (o no se sabe quién).
pub const ALL: i8 = -1;
/// Lo más que se reconoce: más voces es un coro.
pub const MAX_VOICES: usize = 4;
const TIMEOUT: Duration = Duration::from_secs(5 * 60);
const SCRIPT: &str = include_str!("voices.py");
/// Grupos de más al agrupar (ver [`assign`]).
const EXTRA_GROUPS: usize = 2;

/// Los artistas de una canción: «Aventura & Don Omar», «Aventura feat. Don
/// Omar», «Shakira, Bizarrap» → cada uno por separado.
pub fn credited_artists(credit: &str) -> Vec<String> {
    let mut s = format!(" {credit} ");
    for sep in [" & ", " y ", " x ", " X ", ", ", " feat. ", " Feat. ", " ft. ", " Ft. ", " featuring ", " Featuring ", " con ", "; "] {
        s = s.replace(sep, "|");
    }
    let mut out: Vec<String> = vec![];
    for a in s.split('|').map(str::trim).filter(|a| !a.is_empty()) {
        if !out.iter().any(|o| taki_core::genre::fold(o) == taki_core::genre::fold(a)) {
            out.push(a.to_string());
        }
    }
    out.truncate(MAX_VOICES);
    out
}

fn cos(a: &[f32], b: &[f32]) -> f32 {
    let (mut d, mut na, mut nb) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        d += x * y;
        na += x * x;
        nb += y * y;
    }
    d / (na.sqrt() * nb.sqrt()).max(1e-9)
}

fn centroid(v: &[&Vec<f32>]) -> Vec<f32> {
    let n = v.first().map_or(0, |x| x.len());
    let mut c = vec![0.0; n];
    for x in v {
        for (ci, xi) in c.iter_mut().zip(x.iter()) {
            *ci += xi;
        }
    }
    c
}

/// Agrupa las huellas en `voices` voces. Devuelve, por línea, la voz (0..) o
/// [`ALL`]. Se arman dos grupos de más (lo hablado de la intro, coros, gritos:
/// con uno solo, lo hablado se quedaba con un grupo y las dos voces cantadas
/// terminaban juntas en el otro) y se quedan los `voices` más grandes,
/// numerados por orden de aparición; las
/// líneas del resto van a la voz más parecida si se nota la diferencia, si no
/// a «todos». Sin huella (silencio, muy corta): la voz de la línea anterior.
pub fn assign(emb: &[Option<Vec<f32>>], voices: usize) -> Vec<i8> {
    let idx: Vec<usize> = (0..emb.len()).filter(|&i| emb[i].is_some()).collect();
    let groups = voices + EXTRA_GROUPS;
    if voices < 2 || idx.len() < groups * 2 {
        return vec![ALL; emb.len()];
    }
    let x: Vec<&Vec<f32>> = idx.iter().map(|&i| emb[i].as_ref().expect("filtrado")).collect();
    // Aglomerativo, enlace promedio, similitud coseno.
    let mut clusters: Vec<Vec<usize>> = (0..x.len()).map(|j| vec![j]).collect();
    let sim: Vec<Vec<f32>> = x.iter().map(|a| x.iter().map(|b| cos(a, b)).collect()).collect();
    while clusters.len() > groups {
        let mut best = (f32::MIN, 0, 1);
        for a in 0..clusters.len() {
            for b in a + 1..clusters.len() {
                let mut s = 0.0;
                for &i in &clusters[a] {
                    for &j in &clusters[b] {
                        s += sim[i][j];
                    }
                }
                let s = s / (clusters[a].len() * clusters[b].len()) as f32;
                if s > best.0 {
                    best = (s, a, b);
                }
            }
        }
        let merged = clusters.remove(best.2);
        clusters[best.1].extend(merged);
    }
    clusters.sort_by_key(|c| std::cmp::Reverse(c.len()));
    let mut main: Vec<Vec<usize>> = clusters[..voices].to_vec();
    main.sort_by_key(|c| c.iter().copied().min().unwrap_or(0));
    let centroids: Vec<Vec<f32>> = main.iter().map(|c| centroid(&c.iter().map(|&j| x[j]).collect::<Vec<_>>())).collect();
    let mut by_pos = vec![None; x.len()];
    for (v, c) in main.iter().enumerate() {
        for &j in c {
            by_pos[j] = Some(v as i8);
        }
    }
    let mut out = vec![ALL; emb.len()];
    let mut last = ALL;
    for (i, e) in emb.iter().enumerate() {
        let Some(e) = e else {
            out[i] = last;
            continue;
        };
        let j = idx.iter().position(|&k| k == i).expect("está");
        let v = by_pos[j].unwrap_or_else(|| {
            let mut s: Vec<(f32, i8)> = centroids.iter().enumerate().map(|(v, c)| (cos(e, c), v as i8)).collect();
            s.sort_by(|a, b| b.0.total_cmp(&a.0));
            if s[0].0 - s[1].0 >= 0.08 {
                s[0].1
            } else {
                ALL
            }
        });
        out[i] = v;
        last = v;
    }
    out
}

/// Tramos (ms) de cada línea para sacarle la huella: desde que empieza hasta la
/// siguiente, máximo 6 s.
pub fn segments(lines: &[LyricLine]) -> Vec<(u64, u64)> {
    lines
        .iter()
        .enumerate()
        .map(|(i, l)| {
            let next = lines.get(i + 1).map_or(l.t_ms + 4_000, |n| n.t_ms);
            (l.t_ms, next.min(l.t_ms + 6_000).max(l.t_ms))
        })
        .collect()
}

/// El reconocedor de voces, si está instalado (con la separación de voz).
#[derive(Debug, Clone)]
pub struct VoiceDetector {
    python: PathBuf,
    dir: PathBuf,
}

impl VoiceDetector {
    pub fn find(bin_dir: &Path) -> Option<Self> {
        let dir = bin_dir.join("separator");
        let python =
            if cfg!(windows) { dir.join("tools/audio-separator/Scripts/python.exe") } else { dir.join("tools/audio-separator/bin/python") };
        (python.is_file() && dir.join("voices.ok").is_file()).then_some(Self { python, dir })
    }

    /// Por línea: la voz (0..`voices`) o [`ALL`].
    pub async fn detect(&self, ffmpeg: &Path, vocals: &Path, lines: &[LyricLine], voices: usize) -> anyhow::Result<Vec<i8>> {
        let tmp = tempfile::tempdir()?;
        let wav = tmp.path().join("voz.wav");
        let conv = Command::new(ffmpeg)
            .kill_on_drop(true)
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(vocals)
            .args(["-ac", "1", "-ar", "16000"])
            .arg(&wav)
            .output()
            .await?;
        if !conv.status.success() {
            anyhow::bail!("ffmpeg no pudo preparar la voz: {}", String::from_utf8_lossy(&conv.stderr).trim());
        }
        let segs = tmp.path().join("segmentos.json");
        std::fs::write(&segs, serde_json::to_vec(&segments(lines))?)?;
        let script = tmp.path().join("voices.py");
        std::fs::write(&script, SCRIPT)?;
        let run = Command::new(&self.python)
            .kill_on_drop(true)
            .env("PATH", crate::tools::child_path(&[ffmpeg.parent().unwrap_or(Path::new(""))]))
            .arg("-I")
            .arg(&script)
            .arg(&wav)
            .arg(&segs)
            .arg(self.dir.join("models/ecapa"))
            // El modelo queda en la carpeta de Taki, no en la caché del usuario.
            .env("HF_HOME", self.dir.join("hf"))
            .output();
        let out = tokio::time::timeout(TIMEOUT, run).await.map_err(|_| anyhow::anyhow!("reconocer las voces tardó más de 5 minutos"))??;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            let tail: Vec<&str> = err.lines().rev().take(4).collect();
            anyhow::bail!("el reconocedor de voces falló: {}", tail.into_iter().rev().collect::<Vec<_>>().join(" | "));
        }
        let emb: Vec<Option<Vec<f32>>> = serde_json::from_slice(&out.stdout)?;
        Ok(assign(&emb, voices))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_credits() {
        assert_eq!(credited_artists("Aventura & Don Omar"), ["Aventura", "Don Omar"]);
        assert_eq!(credited_artists("Aventura feat. Don Omar"), ["Aventura", "Don Omar"]);
        assert_eq!(credited_artists("Shakira, Bizarrap"), ["Shakira", "Bizarrap"]);
        assert_eq!(credited_artists("Sin Bandera"), ["Sin Bandera"]);
        assert_eq!(credited_artists("Calle 13 y Calle 13"), ["Calle 13"]);
    }

    /// Huellas de juguete: voz A apunta a un lado, voz B a otro, «hablado» a un tercero.
    fn v(a: f32, b: f32, c: f32) -> Option<Vec<f32>> {
        Some(vec![a, b, c, 0.1])
    }

    #[test]
    fn groups_two_voices_and_the_spoken_parts() {
        let emb = vec![
            v(0.1, 0.1, 1.0), // intro hablada (igual de lejos de las dos voces)
            v(0.12, 0.12, 0.9),
            v(1.0, 0.1, 0.0), // A
            v(0.9, 0.2, 0.1),
            None,             // silencio: sigue A
            v(0.1, 1.0, 0.0), // B
            v(0.2, 0.9, 0.1),
            v(1.0, 0.0, 0.1),   // A
            v(0.1, 1.0, 0.1),   // B
            v(0.95, 0.05, 0.0), // A
            v(0.05, 0.95, 0.0), // B
        ];
        let got = assign(&emb, 2);
        assert_eq!(&got[2..], &[0, 0, 0, 1, 1, 0, 1, 0, 1]);
        // Lo hablado no es claramente de nadie: «todos».
        assert_eq!(&got[..2], &[ALL, ALL]);
    }

    #[test]
    fn without_enough_voice_everyone_sings_everything() {
        assert_eq!(assign(&[v(1.0, 0.0, 0.0), None], 2), vec![ALL, ALL]);
        assert_eq!(assign(&vec![v(1.0, 0.0, 0.0); 6], 1), vec![ALL; 6]);
    }

    #[test]
    fn segments_end_at_the_next_line_or_six_seconds() {
        let l = |t| LyricLine { t_ms: t, text: "x".into() };
        assert_eq!(segments(&[l(1_000), l(3_000), l(20_000)]), vec![(1_000, 3_000), (3_000, 9_000), (20_000, 24_000)]);
    }
}
