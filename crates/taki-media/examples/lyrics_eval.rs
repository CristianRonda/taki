//! Califica las versiones de la letra de canciones reales contra su voz separada,
//! sin tocar la biblioteca ni la carpeta de canciones (solo lee):
//!
//! ```sh
//! cargo run -p taki-media --example lyrics_eval -- <taki.db> <carpeta bin con whisper> <caché> <id>...
//! ```
//!
//! Lo que oye Whisper se guarda en `<caché>` para no volver a escucharlo.

use std::path::{Path, PathBuf};
use taki_media::{
    lyrics::LrcLib,
    pick::{self, Rating},
    resync::Heard,
    review, separate, tools,
    transcribe::LocalWhisper,
    Library,
};

/// Contra una letra buena (hecha a mano): qué parte de sus líneas sale a menos de
/// 1 s y el error típico (mediana, ms). Las líneas se emparejan por el texto, en orden.
fn vs_truth(truth: &[taki_core::LyricLine], got: &[taki_core::LyricLine]) -> Option<(f32, i64)> {
    let norm = |t: &str| taki_core::genre::fold(t).chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let got: Vec<(String, u64)> = got.iter().filter(|l| !l.text.trim().is_empty()).map(|l| (norm(&l.text), l.t_ms)).collect();
    let mut from = 0;
    let mut diffs = vec![];
    let mut n = 0;
    for l in truth.iter().filter(|l| !l.text.trim().is_empty()) {
        n += 1;
        let t = norm(&l.text);
        if let Some(k) = (from..got.len().min(from + 6)).find(|&k| got[k].0 == t) {
            diffs.push((got[k].1 as i64 - l.t_ms as i64).abs());
            from = k + 1;
        }
    }
    if diffs.len() < 6 {
        return None;
    }
    let ok = diffs.iter().filter(|d| **d <= 1000).count() as f32 / n as f32;
    diffs.sort_unstable();
    Some((ok, diffs[diffs.len() / 2]))
}

fn show_truth(t: Option<(f32, i64)>) -> String {
    t.map_or("   —   ".into(), |(ok, med)| format!("{:>3.0}% {:>5}ms", ok * 100.0, med))
}

fn show(r: &Option<Rating>) -> String {
    match r {
        None => "      —      ".into(),
        Some(r) => {
            format!("{:.2} m{:.2} t{:.2} {:+5}ms", r.score, r.matched.unwrap_or(f32::NAN), r.on_time.unwrap_or(f32::NAN), r.shift_ms)
        }
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [db, bin, cache, ids @ ..] = args.as_slice() else {
        anyhow::bail!("uso: lyrics_eval <taki.db> <bin> <caché> <id>...");
    };
    let lib = Library::open(Path::new(db))?;
    let bin = PathBuf::from(bin);
    let whisper = LocalWhisper::find(&bin).ok_or_else(|| anyhow::anyhow!("no hay whisper en {}", bin.display()))?;
    let ff = tools::find(tools::Tool::Ffmpeg, &bin).ok_or_else(|| anyhow::anyhow!("no hay ffmpeg"))?;
    let lrclib = LrcLib::new(reqwest::Client::builder().user_agent("taki-eval").build()?);
    std::fs::create_dir_all(cache)?;
    for id in ids {
        let Some(s) = lib.song(id)? else {
            println!("{id}: no está");
            continue;
        };
        let offset = lib.lyrics_offset(id)?.unwrap_or(0);
        let (_, by) = lib.lyrics_origin(id)?;
        let vocals = separate::vocals_path(&s.audio);
        let track = taki_media::melody::load(&taki_media::melody::path_for(&vocals));
        let title = taki_media::ytdlp::strip_noise(&s.song.title);
        let versions = lrclib.versions(&s.song.artist, &title, s.song.duration_s).await.unwrap_or_default();
        let current = taki_core::sync::shift(&s.lyrics, offset);
        let lang = review::guess_language(if current.is_empty() { versions.first().map_or(&[][..], |v| &v.1.lines) } else { &current });
        let cached = Path::new(cache).join(format!("{id}.words.json"));
        let heard: Vec<Heard> = match std::fs::read(&cached) {
            Ok(b) => serde_json::from_slice(&b)?,
            Err(_) => {
                let t = std::time::Instant::now();
                let h = whisper.words(&ff, &vocals, lang).await?;
                eprintln!("  (Whisper: {} palabras en {:.0} s)", h.len(), t.elapsed().as_secs_f32());
                std::fs::write(&cached, serde_json::to_vec(&h)?)?;
                h
            }
        };
        println!(
            "\n{id} · {} — {} · {} s · hoy: {} (desfase {offset} ms)",
            s.song.title,
            s.song.artist,
            s.song.duration_s,
            by.unwrap_or_default()
        );
        let mut all: Vec<Vec<taki_core::LyricLine>> = vec![];
        let mut names = vec![];
        let truth_mode = std::env::var("TRUTH").is_ok();
        if s.song.synced_lyrics && !current.is_empty() && !truth_mode {
            all.push(current.clone());
            names.push("actual".to_string());
        }
        for (lid, l) in &versions {
            if all.contains(&l.lines) {
                continue;
            }
            all.push(l.lines.clone());
            names.push(format!("lrclib {lid} ({:.0} s)", l.source_duration_s.unwrap_or(0.0)));
        }
        let ratings: Vec<Option<Rating>> = all.iter().map(|l| pick::rate(l, Some(&heard), track.as_ref())).collect();
        let melody: Vec<Option<Rating>> = all.iter().map(|l| pick::rate(l, None, track.as_ref())).collect();
        let onsets: Vec<u64> =
            track.as_ref().map(|t| taki_core::sync::voice_onsets(t).into_iter().map(|o| o.max(0) as u64).collect()).unwrap_or_default();
        for (k, n) in names.iter().enumerate() {
            let extra = if truth_mode {
                let shifted = ratings[k].as_ref().map_or(all[k].clone(), |r| taki_core::sync::shift(&all[k], r.shift_ms));
                let rs = taki_media::resync::resync(&all[k], &heard, &onsets);
                format!(
                    "   tal cual {} · corrida {} · resinc {}",
                    show_truth(vs_truth(&current, &all[k])),
                    show_truth(vs_truth(&current, &shifted)),
                    show_truth(vs_truth(&current, &rs.lines))
                )
            } else {
                String::new()
            };
            println!("  {k:>2} {n:<26} whisper {}   melodía {}{extra}", show(&ratings[k]), show(&melody[k]));
        }
        let pick = pick::choose(&ratings);
        let verdict = pick.and_then(|i| ratings[i].as_ref().map(|r| (i, r)));
        match verdict {
            Some((i, r)) => println!(
                "  → elige {i} ({}){}{}",
                names[i],
                if r.good() {
                    " · calza"
                } else if r.needs_resync() {
                    " · hay que resincronizar"
                } else {
                    " · no calza: del audio"
                },
                if r.shift_ms != 0 { format!(" · corrida {:+} ms", r.shift_ms) } else { String::new() }
            ),
            None => println!("  → ninguna se pudo calificar: del audio"),
        }
        println!("  (con solo la melodía elegiría {:?})", pick::choose(&melody));
        if truth_mode {
            continue;
        }
        let fit = |l: &[taki_core::LyricLine]| track.as_ref().and_then(|t| taki_core::sync::fit(t, l));
        match verdict {
            Some((i, r)) if r.needs_resync() => {
                let rs = taki_media::resync::resync(&all[i], &heard, &onsets);
                println!(
                    "  resincronizada: {:.0}% de palabras · melodía {:?} → {:?} · whisper {}",
                    rs.matched * 100.0,
                    fit(&all[i]),
                    fit(&rs.lines),
                    show(&pick::rate(&rs.lines, Some(&heard), None))
                );
            }
            Some((_, r)) if r.good() => {}
            _ => {
                let t = std::time::Instant::now();
                let phrases = whisper.phrases(&ff, &vocals).await?;
                let reference = verdict.map(|(i, _)| all[i].clone()).unwrap_or_else(|| s.lyrics.clone());
                let lines = taki_media::fromaudio::build(&phrases, &reference);
                println!("  del audio: {} líneas en {:.0} s · melodía {:?}", lines.len(), t.elapsed().as_secs_f32(), fit(&lines));
                for l in lines.iter().take(6) {
                    println!("     {:>6} {}", l.t_ms, l.text);
                }
            }
        }
    }
    Ok(())
}
