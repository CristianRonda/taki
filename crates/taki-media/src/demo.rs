//! Modo demo: canciones inventadas, generadas en el momento, para probar la
//! app completa sin internet, sin yt-dlp y sin ffmpeg (tests, Docker, CI).
//! Se activa con `TAKI_DEMO=1`. Cualquier link de YouTube válido "funciona".

use std::f32::consts::TAU;
use std::path::Path;
use taki_core::LyricLine;

pub struct DemoSong {
    pub title: &'static str,
    pub artist: &'static str,
    /// (segundo, texto)
    pub lines: &'static [(f32, &'static str)],
    /// Notas MIDI de la melodía, una por tiempo (0 = silencio).
    pub melody: &'static [u8],
    pub bpm: f32,
    pub genre: &'static str,
    pub year: u16,
}

pub const CATALOG: [DemoSong; 3] = [
    DemoSong {
        title: "Luna de Neón",
        artist: "Los Takis",
        bpm: 112.0,
        genre: "synth-pop",
        year: 1987,
        melody: &[
            67, 69, 71, 72, 71, 69, 67, 0, 64, 67, 69, 67, 64, 62, 60, 0, 60, 62, 64, 67, 69, 67, 64, 0, 72, 71, 69, 67, 69, 71, 72, 0,
        ],
        lines: &[
            (2.0, "Esta noche la ciudad se pinta de neón"),
            (6.3, "y tu voz se mezcla con el corazón"),
            (10.6, "canta fuerte que nadie nos va a parar"),
            (14.9, "la luna baila y no deja de brillar"),
            (19.2, "♪ (instrumental) ♪"),
            (23.5, "Luna de neón, ilumina la canción"),
            (27.8, "Luna de neón, que se encienda el salón"),
            (32.1, "ooh, ooh, ooh"),
        ],
    },
    DemoSong {
        title: "Baila en la Sala",
        artist: "DJ Prueba",
        bpm: 124.0,
        genre: "reggaeton",
        year: 2019,
        melody: &[
            60, 64, 67, 64, 60, 64, 67, 72, 71, 67, 64, 67, 71, 0, 69, 0, 65, 69, 72, 69, 65, 69, 72, 77, 76, 72, 69, 72, 76, 0, 74, 0,
        ],
        lines: &[
            (1.5, "Mueve los pies, que empieza el show"),
            (5.4, "el sofá es tarima y el micro soy yo"),
            (9.3, "baila en la sala, baila sin parar"),
            (13.2, "que los vecinos se vengan a cantar"),
            (17.1, "♪ (instrumental) ♪"),
            (21.0, "una vuelta más, una vuelta más"),
            (24.9, "baila en la sala y no mires atrás"),
        ],
    },
    DemoSong {
        title: "Mi Dúo Favorito",
        artist: "Ana y Diego",
        bpm: 96.0,
        genre: "balada",
        year: 1995,
        melody: &[64, 0, 65, 67, 0, 67, 65, 64, 62, 0, 64, 65, 0, 65, 64, 62, 60, 0, 62, 64, 0, 64, 62, 60, 59, 60, 62, 0, 60, 0, 0, 0],
        lines: &[
            (2.5, "Tú cantas la primera, yo la segunda voz"),
            (7.5, "si se nos va la nota la cantamos los dos"),
            (12.5, "mi dúo favorito eres tú"),
            (17.5, "♪ (instrumental) ♪"),
            (22.5, "y aunque desafinemos, suena mejor"),
            (27.5, "mi dúo favorito, tú y yo"),
        ],
    },
];

pub fn pick(id: &str) -> &'static DemoSong {
    let h = id.bytes().fold(0usize, |a, b| a.wrapping_mul(31).wrapping_add(b as usize));
    &CATALOG[h % CATALOG.len()]
}

pub fn lyrics(s: &DemoSong) -> Vec<LyricLine> {
    s.lines.iter().map(|(t, l)| LyricLine { t_ms: (t * 1000.0) as u64, text: l.to_string() }).collect()
}

/// Duración en segundos: la melodía se repite hasta cubrir la letra.
pub fn duration_s(s: &DemoSong) -> u32 {
    let last = s.lines.last().map(|l| l.0).unwrap_or(0.0);
    (last + 6.0).ceil() as u32
}

/// Nombres para la biblioteca de prueba (`TAKI_DEMO_SONGS`): variados, para que
/// la trivia tenga artistas, años y discos distintos con que armar opciones.
const SEED_TITLES: [&str; 32] = [
    "Noche de Cumbia",
    "Mar de Fondo",
    "Corazón de Papel",
    "La Última Vuelta",
    "Cielo Rojo",
    "Ventana al Mar",
    "Fuego Lento",
    "Sombra y Sol",
    "Dime Que Sí",
    "Canción del Patio",
    "Tren de Medianoche",
    "Brisa de Abril",
    "Pasos en la Arena",
    "Hoy No Me Voy",
    "Sal de Aquí",
    "Volcán",
    "Río de Estrellas",
    "La Fiesta Sigue",
    "Media Luna",
    "Vuelve a Mí",
    "Ciudad Dormida",
    "Amor de Radio",
    "El Último Baile",
    "Tus Ojos Café",
    "Caminito Verde",
    "Siete Mares",
    "Bailemos Hoy",
    "Palabras Lindas",
    "Otra Vez Tú",
    "Café y Lluvia",
    "Luz de Faro",
    "Puerto Viejo",
];
const SEED_ARTISTS: [&str; 8] =
    ["Los Takis", "DJ Prueba", "Ana y Diego", "La Sonora Demo", "Grupo Ensayo", "Majo Ríos", "Kevin Luna", "Banda Eco"];
const SEED_STYLES: [&str; 6] = ["balada", "reggaeton", "salsa", "cumbia", "rock", "pop"];

/// Llena una biblioteca vacía con `n` canciones inventadas (solo en el modo demo).
pub fn seed(library: &crate::library::Library, dir: &Path, n: usize) -> anyhow::Result<usize> {
    if library.count_songs()? > 0 {
        return Ok(0);
    }
    let n = n.min(SEED_TITLES.len());
    for i in 0..n {
        let base = &CATALOG[i % CATALOG.len()];
        let id = format!("DemoSeed{i:03}");
        let audio = dir.join(format!("{id}.wav"));
        let inst = dir.join(format!("{id}.instrumental.wav"));
        write_wav(base, &audio, true)?;
        write_wav(base, &inst, false)?;
        let artist = SEED_ARTISTS[(i * 3) % SEED_ARTISTS.len()];
        let year = 1975 + ((i * 7) % 49) as u16;
        let song = taki_core::Song {
            id: id.clone(),
            title: SEED_TITLES[i].into(),
            artist: artist.into(),
            duration_s: duration_s(base),
            has_lyrics: true,
            synced_lyrics: true,
            has_instrumental: true,
            genre: Some(base.genre.into()),
            genre_label: None,
            year: Some(year),
            album: Some(format!("{artist} Vol. {}", i % 3 + 1)),
            cover: None,
            style: Some(SEED_STYLES[i % SEED_STYLES.len()].into()),
            voices: vec![],
        };
        library.save_song(&crate::library::StoredSong { song, audio, instrumental: Some(inst), lyrics: lyrics(base) })?;
    }
    Ok(n)
}

const RATE: u32 = 22_050;

fn freq(midi: u8) -> f32 {
    440.0 * 2f32.powf((midi as f32 - 69.0) / 12.0)
}

/// Escribe un WAV mono de 16 bits. `with_voice = false` da la pista sin melodía.
pub fn write_wav(s: &DemoSong, path: &Path, with_voice: bool) -> std::io::Result<()> {
    let total = duration_s(s) as usize * RATE as usize;
    let beat = (60.0 / s.bpm * RATE as f32) as usize;
    let mut pcm = Vec::with_capacity(total);
    // Fase acumulada de la voz: con `f·t·(1+vibrato)` la desviación crecería con
    // el tiempo y a los pocos segundos la melodía sonaría como una sirena.
    let mut phase = 0f32;
    for i in 0..total {
        let t = i as f32 / RATE as f32;
        let b = i / beat;
        let in_beat = (i % beat) as f32 / beat as f32;
        // Bajo + bombo: lo que da "ritmo".
        let root = s.melody[(b / 4 * 4) % s.melody.len()].max(48);
        let bass = (TAU * freq(root - 24) * t).sin() * 0.22;
        let kick = if in_beat < 0.12 { (TAU * 55.0 * t).sin() * (1.0 - in_beat / 0.12) * 0.35 } else { 0.0 };
        let hat = if (in_beat - 0.5).abs() < 0.03 { ((i * 7919 % 1000) as f32 / 500.0 - 1.0) * 0.06 } else { 0.0 };
        let mut v = bass + kick + hat;
        if with_voice {
            let n = s.melody[b % s.melody.len()];
            if n > 0 {
                let env = (in_beat * 12.0).min(1.0) * (1.0 - in_beat * 0.4);
                let vib = (TAU * 5.5 * t).sin() * 0.004;
                phase = (phase + TAU * freq(n) * (1.0 + vib) / RATE as f32) % TAU;
                v += (phase.sin() * 0.3 + (phase * 2.0).sin() * 0.06) * env;
            }
        }
        pcm.push((v.clamp(-1.0, 1.0) * i16::MAX as f32 * 0.8) as i16);
    }
    let data_len = (pcm.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&RATE.to_le_bytes());
    out.extend_from_slice(&(RATE * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for s in pcm {
        out.extend_from_slice(&s.to_le_bytes());
    }
    std::fs::write(path, out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_valid_wav() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("x.wav");
        write_wav(&CATALOG[0], &p, true).unwrap();
        let b = std::fs::read(&p).unwrap();
        assert_eq!(&b[..4], b"RIFF");
        assert_eq!(b.len(), 44 + duration_s(&CATALOG[0]) as usize * RATE as usize * 2);
    }

    #[test]
    fn the_demo_voice_follows_the_melody() {
        // Con la voz y sin ella, la diferencia es la melodía: su tono tiene que ser
        // el de la nota escrita también al final de la canción (sin «sirena»).
        let s = &CATALOG[1];
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a.wav"), dir.path().join("b.wav"));
        write_wav(s, &a, true).unwrap();
        write_wav(s, &b, false).unwrap();
        let read = |p: &Path| -> Vec<f32> {
            std::fs::read(p).unwrap()[44..].as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c) as f32 / 32768.0).collect()
        };
        let voice: Vec<f32> = read(&a).iter().zip(read(&b)).map(|(x, y)| x - y).collect();
        let beat = (60.0 / s.bpm * RATE as f32) as usize;
        for b in [2usize, 40, 55] {
            let n = s.melody[b % s.melody.len()];
            if n == 0 {
                continue;
            }
            let start = b * beat + beat / 4;
            let hz = crate::melody::yin(&voice[start..start + 1024], RATE).unwrap();
            assert!((hz - freq(n)).abs() / freq(n) < 0.02, "tiempo {b}: {hz} Hz en vez de {}", freq(n));
        }
    }

    #[test]
    fn same_id_same_song() {
        assert_eq!(pick("abcdefghijk").title, pick("abcdefghijk").title);
    }
}
