//! Paquetes `.taki`: canciones listas para cantar (audio, pista sin voz, voz
//! separada, letra corregida, voces, portada y melodía) en un solo archivo
//! para llevarlas a otra compu con Taki.
//!
//! Por dentro es un zip:
//! - `taki.json`: qué canciones trae y sus datos (letra, voces, géneros…).
//! - `songs/<id>/<archivo>`: los archivos de cada canción. El audio va sin
//!   volver a comprimir (ya es AAC; comprimirlo otra vez no achica nada).
//!
//! Cada canción lleva también su trivia (preguntas, datos curiosos, lo que
//! escribió la IA) y la revisión de su letra; al importar se mezclan sin
//! duplicar (ver [`crate::package_extras`]).
//!
//! Al importar no se crean duplicados: si la canción ya está (mismo video) se
//! deja la tuya, salvo que la del paquete tenga la letra corregida (a mano o
//! sacada del audio) y la tuya no; si ya tienes otra versión de la misma
//! canción (mismo artista y título), no se agrega.

use crate::library::{Library, StoredSong};
use crate::package_extras::{ExtrasCount, SongExtras};
use crate::{melody, separate};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use taki_core::genre::GenreDef;
use taki_core::{LyricLine, Song};
use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

pub const FORMAT: &str = "taki";
pub const VERSION: u32 = 1;
const MANIFEST: &str = "taki.json";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: String,
    version: u32,
    exported_at: String,
    songs: Vec<PackedSong>,
    /// Los géneros que usan estas canciones (para crearlos si no existen).
    genres: Vec<GenreDef>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackedSong {
    song: Song,
    lyrics: Vec<LyricLine>,
    lyrics_by: Option<String>,
    lyrics_src_s: Option<f64>,
    lyrics_offset_ms: Option<i64>,
    parts: Vec<i8>,
    labels: Vec<String>,
    files: PackedFiles,
    /// Trivia y revisión de la letra (los paquetes viejos no la traen).
    #[serde(default)]
    extras: SongExtras,
}

/// Nombres de los archivos dentro de `songs/<id>/`.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackedFiles {
    audio: String,
    instrumental: Option<String>,
    vocals: Option<String>,
    cover: Option<String>,
    melody: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub songs: usize,
    pub bytes: u64,
}

/// Qué pasó con cada canción del paquete.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub id: String,
    pub title: String,
    pub artist: String,
    /// added · exists · lyricsUpdated · duplicate · failed
    pub state: &'static str,
    pub detail: Option<String>,
    /// Lo que se sumó de trivia y revisión (sin contar lo repetido).
    pub extras: ExtrasCount,
}

fn name_of(p: &Path) -> Option<String> {
    p.file_name().map(|n| n.to_string_lossy().to_string())
}

/// El archivo de la portada a partir de su URL (`/media/<archivo>?v=…`).
fn cover_file(songs_dir: &Path, song: &Song) -> Option<PathBuf> {
    let url = song.cover.as_deref()?;
    let name = url.strip_prefix("/media/")?.split('?').next()?;
    Some(songs_dir.join(name)).filter(|p| p.is_file())
}

/// Cuánto pesarían estas canciones en un paquete (para mostrarlo antes).
pub fn estimate(lib: &Library, songs_dir: &Path, ids: &[String]) -> anyhow::Result<ExportSummary> {
    let mut sum = ExportSummary { songs: 0, bytes: 0 };
    for id in ids {
        let Some(s) = lib.song(id)? else { continue };
        sum.songs += 1;
        sum.bytes += files_of(songs_dir, &s).iter().filter_map(|(_, p)| std::fs::metadata(p).ok()).map(|m| m.len()).sum::<u64>();
    }
    Ok(sum)
}

/// Los archivos de una canción: (para qué es, dónde está).
fn files_of(songs_dir: &Path, s: &StoredSong) -> Vec<(&'static str, PathBuf)> {
    let vocals = separate::vocals_path(&s.audio);
    let melody = melody::path_for(&vocals);
    let mut out = vec![("audio", s.audio.clone())];
    if let Some(i) = s.instrumental.clone().filter(|p| *p != s.audio) {
        out.push(("instrumental", i));
    }
    if vocals.is_file() {
        out.push(("vocals", vocals));
    }
    if melody.is_file() {
        out.push(("melody", melody));
    }
    if let Some(c) = cover_file(songs_dir, &s.song) {
        out.push(("cover", c));
    }
    out
}

/// Cuánto va: `(hechas, total)`. Si devuelve `false`, se cancela.
pub type Progress<'a> = &'a mut dyn FnMut(usize, usize) -> bool;

/// Se canceló a pedido (no es un error de verdad).
#[derive(Debug)]
pub struct Cancelled;
impl std::fmt::Display for Cancelled {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("cancelado")
    }
}
impl std::error::Error for Cancelled {}

/// Arma el paquete con estas canciones en `out`. Las que ya no tienen el
/// audio en disco se saltan.
pub fn export(lib: &Library, songs_dir: &Path, ids: &[String], out: &Path, progress: Progress) -> anyhow::Result<ExportSummary> {
    let mut zip = zip::ZipWriter::new(File::create(out)?);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored).large_file(true);
    let mut songs = vec![];
    let mut used_genres = std::collections::BTreeSet::new();
    for (k, id) in ids.iter().enumerate() {
        if !progress(k, ids.len()) {
            return Err(Cancelled.into());
        }
        let Some(s) = lib.song(id)? else {
            tracing::warn!(id, "exportar: la canción no tiene el audio en disco; se salta");
            continue;
        };
        let mut files = PackedFiles::default();
        for (kind, path) in files_of(songs_dir, &s) {
            let Some(name) = name_of(&path) else { continue };
            zip.start_file(format!("songs/{id}/{name}"), stored)?;
            std::io::copy(&mut File::open(&path)?, &mut zip)?;
            match kind {
                "audio" => files.audio = name,
                "instrumental" => files.instrumental = Some(name),
                "vocals" => files.vocals = Some(name),
                "melody" => files.melody = Some(name),
                _ => files.cover = Some(name),
            }
        }
        if let Some(g) = &s.song.style {
            used_genres.insert(g.clone());
        }
        let (src, by) = lib.lyrics_origin(id)?;
        songs.push(PackedSong {
            lyrics: s.lyrics.clone(),
            lyrics_by: by,
            lyrics_src_s: src,
            lyrics_offset_ms: lib.lyrics_offset(id)?,
            parts: lib.parts(id)?,
            labels: lib.labels(id)?,
            extras: lib.song_extras(id)?,
            song: s.song,
            files,
        });
    }
    let genres = lib.genre_defs()?.into_iter().filter(|g| used_genres.contains(&g.id)).collect();
    let manifest = Manifest { format: FORMAT.into(), version: VERSION, exported_at: chrono::Local::now().to_rfc3339(), songs, genres };
    zip.start_file(MANIFEST, SimpleFileOptions::default().compression_method(CompressionMethod::Deflated))?;
    zip.write_all(&serde_json::to_vec_pretty(&manifest)?)?;
    let n = manifest.songs.len();
    zip.finish()?;
    progress(ids.len(), ids.len());
    Ok(ExportSummary { songs: n, bytes: std::fs::metadata(out)?.len() })
}

/// Solo un nombre de archivo simple, que empiece con el id de la canción (que
/// un paquete raro no pueda escribir fuera de la carpeta de canciones).
fn safe_name(id: &str, name: &str) -> bool {
    !name.is_empty()
        && name.starts_with(id)
        && !name.contains(['/', '\\'])
        && !name.contains("..")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
}

/// Las canciones que trae un paquete, sin importarlas.
pub fn peek(file: &Path) -> anyhow::Result<usize> {
    Ok(read_manifest(&mut zip::ZipArchive::new(File::open(file)?)?)?.songs.len())
}

fn read_manifest(zip: &mut zip::ZipArchive<File>) -> anyhow::Result<Manifest> {
    let mut raw = String::new();
    zip.by_name(MANIFEST).map_err(|_| anyhow::anyhow!("no es un paquete de Taki (falta {MANIFEST})"))?.read_to_string(&mut raw)?;
    let m: Manifest = serde_json::from_str(&raw)?;
    if m.format != FORMAT {
        anyhow::bail!("no es un paquete de Taki");
    }
    if m.version > VERSION {
        anyhow::bail!("el paquete se hizo con un Taki más nuevo (versión {}); actualiza Taki", m.version);
    }
    Ok(m)
}

/// Importa un paquete `.taki`. Devuelve qué pasó con cada canción. Si se
/// cancela, las que ya entraron se quedan.
pub fn import(lib: &Library, songs_dir: &Path, file: &Path, progress: Progress) -> anyhow::Result<Vec<ImportResult>> {
    let mut zip = zip::ZipArchive::new(File::open(file)?)?;
    let m = read_manifest(&mut zip)?;
    std::fs::create_dir_all(songs_dir)?;
    let mine: Vec<String> = lib.genre_defs()?.into_iter().map(|g| g.id).collect();
    for g in m.genres.iter().filter(|g| !mine.contains(&g.id)) {
        lib.save_genre(&GenreDef { builtin: false, ..g.clone() })?;
    }
    let mut out = vec![];
    let total = m.songs.len();
    for (k, p) in m.songs.into_iter().enumerate() {
        if !progress(k, total) {
            return Err(Cancelled.into());
        }
        let r = |state, detail: Option<String>, extras| ImportResult {
            id: p.song.id.clone(),
            title: p.song.title.clone(),
            artist: p.song.artist.clone(),
            state,
            detail,
            extras,
        };
        let res = import_one(lib, songs_dir, &mut zip, &p);
        out.push(match res {
            Ok((state, detail)) => {
                // La trivia entra si la canción quedó (nueva o la que ya tenías).
                let extras = match state {
                    "added" | "lyricsUpdated" | "exists" => match lib.merge_song_extras(&p.song.id, &p.extras, state != "exists") {
                        Ok(n) => n,
                        Err(e) => {
                            tracing::warn!(id = %p.song.id, error = %format!("{e:#}"), "importar: no se pudo sumar la trivia");
                            ExtrasCount::default()
                        }
                    },
                    _ => ExtrasCount::default(),
                };
                let detail = match (state, detail) {
                    ("exists", None) if extras != ExtrasCount::default() => Some(extras_note(&extras)),
                    (_, d) => d,
                };
                r(state, detail, extras)
            }
            Err(e) => {
                tracing::warn!(id = %p.song.id, error = %format!("{e:#}"), "importar: no se pudo agregar la canción");
                r("failed", Some("El paquete trae esta canción incompleta".into()), ExtrasCount::default())
            }
        });
    }
    progress(total, total);
    Ok(out)
}

/// «Ya la tenías: se sumaron 3 preguntas y 2 datos curiosos».
fn extras_note(n: &ExtrasCount) -> String {
    let mut parts = vec![];
    if n.questions > 0 {
        parts.push(format!("{} {}", n.questions, if n.questions == 1 { "pregunta" } else { "preguntas" }));
    }
    if n.facts > 0 {
        parts.push(format!("{} {}", n.facts, if n.facts == 1 { "dato curioso" } else { "datos curiosos" }));
    }
    if n.ai > 0 || n.reviews > 0 {
        parts.push("lo que ya había hecho la IA".into());
    }
    let list = match parts.len() {
        0 => String::new(),
        1 => parts[0].clone(),
        _ => format!("{} y {}", parts[..parts.len() - 1].join(", "), parts[parts.len() - 1]),
    };
    format!("Ya la tenías: se sumaron {list}")
}

fn fixed_by_hand(by: Option<&str>) -> bool {
    matches!(by, Some("manual" | "audio"))
}

fn import_one(
    lib: &Library,
    songs_dir: &Path,
    zip: &mut zip::ZipArchive<File>,
    p: &PackedSong,
) -> anyhow::Result<(&'static str, Option<String>)> {
    let id = &p.song.id;
    if !safe_id(id) {
        anyhow::bail!("id raro: {id}");
    }
    if lib.song(id)?.is_some() {
        // Ya la tienes: queda la tuya, salvo que la del paquete traiga la letra arreglada.
        let (_, by) = lib.lyrics_origin(id)?;
        if fixed_by_hand(p.lyrics_by.as_deref()) && !fixed_by_hand(by.as_deref()) && !p.lyrics.is_empty() {
            let synced = p.lyrics.iter().any(|l| l.t_ms > 0);
            lib.set_lyrics(id, &p.lyrics, synced, p.lyrics_src_s, p.lyrics_by.as_deref().unwrap_or("manual"), p.lyrics_offset_ms)?;
            if p.parts.len() == p.lyrics.len() {
                lib.set_voices(id, &p.song.voices, &p.parts)?;
            }
            return Ok(("lyricsUpdated", Some("Ya la tenías: se usó la letra corregida del paquete".into())));
        }
        return Ok(("exists", None));
    }
    if let Some(other) = lib.find_same(&p.song.artist, &p.song.title, id)? {
        return Ok(("duplicate", Some(format!("Ya tienes otra versión: «{}»", other.title))));
    }
    // Los archivos: primero con nombre provisional; si falta alguno no queda nada a medias.
    let mut written: Vec<(PathBuf, PathBuf)> = vec![];
    let result = (|| -> anyhow::Result<()> {
        let names =
            [Some(&p.files.audio), p.files.instrumental.as_ref(), p.files.vocals.as_ref(), p.files.melody.as_ref(), p.files.cover.as_ref()];
        for name in names.into_iter().flatten() {
            if !safe_name(id, name) {
                anyhow::bail!("nombre de archivo raro: {name}");
            }
            let dest = songs_dir.join(name);
            let part = songs_dir.join(format!("{name}.part"));
            let mut entry = zip.by_name(&format!("songs/{id}/{name}"))?;
            std::io::copy(&mut entry, &mut File::create(&part)?)?;
            written.push((part, dest));
        }
        Ok(())
    })();
    if let Err(e) = result {
        for (part, _) in &written {
            let _ = std::fs::remove_file(part);
        }
        return Err(e);
    }
    for (part, dest) in &written {
        std::fs::rename(part, dest)?;
    }
    let mut song = p.song.clone();
    song.cover = p.files.cover.as_ref().map(|c| format!("/media/{c}?v={}", chrono::Utc::now().timestamp()));
    let stored = StoredSong {
        audio: songs_dir.join(&p.files.audio),
        instrumental: p.files.instrumental.as_ref().map(|n| songs_dir.join(n)),
        lyrics: p.lyrics.clone(),
        song,
    };
    lib.save_song(&stored)?;
    lib.set_lyrics(
        id,
        &p.lyrics,
        stored.song.synced_lyrics,
        p.lyrics_src_s,
        p.lyrics_by.as_deref().unwrap_or("lrclib"),
        p.lyrics_offset_ms,
    )?;
    if p.parts.len() == p.lyrics.len() && !p.parts.is_empty() {
        lib.set_voices(id, &stored.song.voices, &p.parts)?;
    }
    lib.set_labels(id, &p.labels)?;
    Ok(("added", None))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    fn song(id: &str, title: &str) -> Song {
        // Lo que no se dice queda con su valor por defecto (como al leer un paquete viejo).
        serde_json::from_value(serde_json::json!({
            "id": id, "title": title, "artist": "Bronco", "durationS": 200,
            "hasLyrics": true, "syncedLyrics": true, "hasInstrumental": true,
        }))
        .unwrap()
    }

    /// Una biblioteca con una canción (audio, voz, portada) en una carpeta temporal.
    fn library_with(dir: &Path, id: &str, title: &str, by: &str) -> (Library, PathBuf) {
        let songs = dir.join("songs");
        std::fs::create_dir_all(&songs).unwrap();
        let lib = Library::open(&dir.join("taki.db")).unwrap();
        let audio = songs.join(format!("{id}.m4a"));
        std::fs::write(&audio, b"audio").unwrap();
        std::fs::write(separate::vocals_path(&audio), b"voz").unwrap();
        std::fs::write(songs.join(format!("{id}.cover.jpg")), b"jpg").unwrap();
        let instr = separate::instrumental_path(&audio);
        std::fs::write(&instr, b"musica").unwrap();
        let mut s = song(id, title);
        s.cover = Some(format!("/media/{id}.cover.jpg?v=1"));
        s.voices = vec!["Bronco".into(), "Cristian".into()];
        let lyrics = vec![LyricLine { t_ms: 14_000, text: "Pero esté, donde esté".into() }];
        lib.save_song(&StoredSong { song: s, audio, instrumental: Some(instr), lyrics: lyrics.clone() }).unwrap();
        lib.set_lyrics(id, &lyrics, true, Some(195.0), by, Some(0)).unwrap();
        lib.set_voices(id, &["Bronco".into(), "Cristian".into()], &[1]).unwrap();
        (lib, songs)
    }

    #[test]
    fn round_trip_to_another_computer() {
        let a = tempfile::tempdir().unwrap();
        let (lib, songs) = library_with(a.path(), "jO5CV3IKAMk", "Nunca Voy a Olvidarte", "audio");
        let pkg = a.path().join("mis.taki");
        let mut seen = vec![];
        let sum = export(&lib, &songs, &["jO5CV3IKAMk".into(), "noExiste".into()], &pkg, &mut |d, t| {
            seen.push((d, t));
            true
        })
        .unwrap();
        assert_eq!(seen, [(0, 2), (1, 2), (2, 2)], "avisa cuánto va");
        assert_eq!(sum.songs, 1);
        assert_eq!(peek(&pkg).unwrap(), 1);

        let b = tempfile::tempdir().unwrap();
        let lib2 = Library::open(&b.path().join("taki.db")).unwrap();
        let songs2 = b.path().join("songs");
        let res = import(&lib2, &songs2, &pkg, &mut |_, _| true).unwrap();
        assert_eq!(res[0].state, "added");
        let s = lib2.song("jO5CV3IKAMk").unwrap().expect("quedó en la biblioteca");
        assert_eq!(s.lyrics[0].text, "Pero esté, donde esté");
        assert!(s.instrumental.as_ref().unwrap().is_file());
        assert!(separate::vocals_path(&s.audio).is_file(), "con la voz separada");
        assert!(s.song.cover.as_deref().unwrap().starts_with("/media/jO5CV3IKAMk.cover.jpg?v="));
        assert_eq!(lib2.lyrics_origin("jO5CV3IKAMk").unwrap().1.as_deref(), Some("audio"));
        assert_eq!(lib2.parts("jO5CV3IKAMk").unwrap(), vec![1]);

        // Otra vez el mismo paquete: no se duplica.
        assert_eq!(import(&lib2, &songs2, &pkg, &mut |_, _| true).unwrap()[0].state, "exists");
        assert_eq!(lib2.song_ids().unwrap().len(), 1);
    }

    #[test]
    fn brings_fixed_lyrics_and_skips_other_versions() {
        let a = tempfile::tempdir().unwrap();
        let (lib, songs) = library_with(a.path(), "jO5CV3IKAMk", "Nunca Voy a Olvidarte", "manual");
        let pkg = a.path().join("p.taki");
        export(&lib, &songs, &["jO5CV3IKAMk".into()], &pkg, &mut |_, _| true).unwrap();

        // La misma canción, con la letra de LRCLIB sin arreglar: toma la corregida.
        let b = tempfile::tempdir().unwrap();
        let (lib2, songs2) = library_with(b.path(), "jO5CV3IKAMk", "Nunca Voy a Olvidarte", "lrclib");
        assert_eq!(import(&lib2, &songs2, &pkg, &mut |_, _| true).unwrap()[0].state, "lyricsUpdated");
        assert_eq!(lib2.lyrics_origin("jO5CV3IKAMk").unwrap().1.as_deref(), Some("manual"));

        // Otra versión (otro video) de la misma canción: no se agrega.
        let c = tempfile::tempdir().unwrap();
        let (lib3, songs3) = library_with(c.path(), "OtroVideo01", "Nunca Voy a Olvidarte (Remastered)", "lrclib");
        let r = import(&lib3, &songs3, &pkg, &mut |_, _| true).unwrap();
        assert_eq!(r[0].state, "duplicate", "{r:?}");
        assert!(lib3.song("jO5CV3IKAMk").unwrap().is_none());
    }

    /// Trivia de una canción: una pregunta de plantilla, una editada, un dato
    /// curioso con su pregunta editada, un texto de la IA y la revisión de letra.
    fn seed_trivia(lib: &Library, id: &str, fact: &str) -> i64 {
        let c = lib.c();
        let now = "2026-12-01T10:00:00-05:00";
        c.execute(
            "INSERT INTO trivia_questions (id,song_id,kind,body_json,created_at,asked,teams_total) VALUES (?1,?2,'intro','{\"id\":\"x\"}',?3,9,9)",
            params![format!("intro:{id}"), id, now],
        )
        .unwrap();
        c.execute(
            "INSERT INTO trivia_questions (id,song_id,kind,body_json,edited,created_at) VALUES (?1,?2,'emoji','{\"txt\":\"🌙💔\"}',1,?3)",
            params![format!("emoji:{id}"), id, now],
        )
        .unwrap();
        c.execute(
            "INSERT INTO trivia_facts (song_id,text,quote_pre,quote_hit,quote_post,page,url,status,created_at)
             VALUES (?1,?2,'','','','Bronco','https://es.wikipedia.org/wiki/Bronco','ok',?3)",
            params![id, fact, now],
        )
        .unwrap();
        let n = c.last_insert_rowid();
        c.execute(
            "INSERT INTO trivia_questions (id,song_id,kind,body_json,edited,created_at) VALUES (?1,?2,'fact',?3,1,?4)",
            params![format!("fact:{n}"), id, format!("{{\"id\":\"fact:{n}\",\"q\":\"¿Cuántos?\"}}"), now],
        )
        .unwrap();
        c.execute("INSERT INTO trivia_ai (song_id,kind,text,at) VALUES (?1,'emoji','🌙💔',?2)", params![id, now]).unwrap();
        c.execute("INSERT INTO lyrics_reviews (id,fp,verdict,matched,by,at) VALUES (?1,'fp1','ok',0.9,'user',?2)", params![id, now])
            .unwrap();
        n
    }

    fn count(lib: &Library, sql: &str) -> i64 {
        lib.c().query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn brings_the_trivia_without_duplicating() {
        let a = tempfile::tempdir().unwrap();
        let (lib, songs) = library_with(a.path(), "jO5CV3IKAMk", "Nunca Voy a Olvidarte", "audio");
        seed_trivia(&lib, "jO5CV3IKAMk", "Bronco ganó tres Grammy Latinos.");
        let pkg = a.path().join("t.taki");
        export(&lib, &songs, &["jO5CV3IKAMk".into()], &pkg, &mut |_, _| true).unwrap();

        // A una compu nueva: llega todo, sin las estadísticas de juego.
        let b = tempfile::tempdir().unwrap();
        let lib2 = Library::open(&b.path().join("taki.db")).unwrap();
        let songs2 = b.path().join("songs");
        // Esa compu ya tenía otros datos, así que los números cambian.
        lib2.c()
            .execute(
                "INSERT INTO trivia_facts (song_id,text,quote_pre,quote_hit,quote_post,page,url,created_at) VALUES ('otra','x','','','','','','')",
                [],
            )
            .unwrap();
        let r = import(&lib2, &songs2, &pkg, &mut |_, _| true).unwrap();
        assert_eq!(r[0].state, "added");
        assert_eq!(r[0].extras, ExtrasCount { questions: 3, facts: 1, ai: 1, reviews: 1 }, "{r:?}");
        assert_eq!(count(&lib2, "SELECT asked + teams_total FROM trivia_questions WHERE kind='intro'"), 0);
        assert_eq!(count(&lib2, "SELECT edited FROM trivia_questions WHERE id='emoji:jO5CV3IKAMk'"), 1);
        // La pregunta del dato apunta al número del dato en esta compu (y su id adentro también).
        let fact: i64 = count(&lib2, "SELECT id FROM trivia_facts WHERE song_id='jO5CV3IKAMk'");
        let body: String = lib2.c().query_row("SELECT body_json FROM trivia_questions WHERE kind='fact'", [], |r| r.get(0)).unwrap();
        assert!(body.contains(&format!("\"fact:{fact}\"")), "{body}");
        assert_eq!(count(&lib2, &format!("SELECT count(*) FROM trivia_questions WHERE id='fact:{fact}'")), 1);

        // Importar otra vez: nada se repite.
        let r = import(&lib2, &songs2, &pkg, &mut |_, _| true).unwrap();
        assert_eq!((r[0].state, r[0].extras), ("exists", ExtrasCount::default()));
        assert_eq!(count(&lib2, "SELECT count(*) FROM trivia_questions"), 3);
        assert_eq!(count(&lib2, "SELECT count(*) FROM trivia_facts WHERE song_id='jO5CV3IKAMk'"), 1);

        // Una compu que ya tenía la canción y el mismo dato (con otras tildes y
        // mayúsculas): no se duplica el dato; lo editado a mano gana.
        let c = tempfile::tempdir().unwrap();
        let (lib3, songs3) = library_with(c.path(), "jO5CV3IKAMk", "Nunca Voy a Olvidarte", "audio");
        lib3.c()
            .execute(
                "INSERT INTO trivia_facts (song_id,text,quote_pre,quote_hit,quote_post,page,url,status,created_at)
                 VALUES ('jO5CV3IKAMk','bronco gano tres grammy latinos','','','','','','ok','')",
                [],
            )
            .unwrap();
        lib3.c()
            .execute(
                "INSERT INTO trivia_questions (id,song_id,kind,body_json,created_at) VALUES ('emoji:jO5CV3IKAMk','jO5CV3IKAMk','emoji','{}','')",
                [],
            )
            .unwrap();
        let r = import(&lib3, &songs3, &pkg, &mut |_, _| true).unwrap();
        assert_eq!(r[0].state, "exists");
        assert_eq!(count(&lib3, "SELECT count(*) FROM trivia_facts"), 1);
        assert_eq!(count(&lib3, "SELECT edited FROM trivia_questions WHERE id='emoji:jO5CV3IKAMk'"), 1);
        assert!(r[0].detail.as_deref().unwrap().starts_with("Ya la tenías: se sumaron"), "{r:?}");
    }

    #[test]
    fn can_be_cancelled() {
        let a = tempfile::tempdir().unwrap();
        let (lib, songs) = library_with(a.path(), "jO5CV3IKAMk", "Nunca Voy a Olvidarte", "audio");
        let e = export(&lib, &songs, &["jO5CV3IKAMk".into()], &a.path().join("x.taki"), &mut |_, _| false).unwrap_err();
        assert!(e.is::<Cancelled>());
    }

    #[test]
    fn refuses_odd_file_names() {
        assert!(safe_name("abc", "abc.vocals.m4a"));
        assert!(!safe_name("abc", "../abc.m4a"));
        assert!(!safe_name("abc", "otro.m4a"));
        assert!(!safe_name("abc", "abc/../../x"));
        assert!(!safe_id("a/b"));
    }

    #[test]
    fn not_a_package() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("x.taki");
        std::fs::write(&f, b"hola").unwrap();
        assert!(peek(&f).is_err());
    }
}
