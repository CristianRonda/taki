//! Biblioteca local en SQLite: canciones ya preparadas (para no bajarlas
//! otra vez y poder buscarlas) y jugadores frecuentes (autocompletar).

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use taki_core::protocol::LibraryMatch;
use taki_core::{Character, LyricLine, Song};

/// Versión del esquema. Subirla y agregar el paso en `init` al cambiarlo.
const SCHEMA_VERSION: i64 = 15;

#[derive(Debug, Clone)]
pub struct StoredSong {
    pub song: Song,
    pub audio: PathBuf,
    pub instrumental: Option<PathBuf>,
    pub lyrics: Vec<LyricLine>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownPlayer {
    pub name: String,
    pub color: String,
    pub character: Character,
    pub times: u32,
    /// Canciones cantadas en total.
    pub songs: u32,
    /// Mejor puntaje de voz (0–10 000).
    pub best_voice: Option<u32>,
}

/// Una persona que Taki recuerda, con su clave (el nombre normalizado).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RememberedPlayer {
    pub key: String,
    pub name: String,
    pub color: String,
    pub character: Character,
    pub times: u32,
    pub songs: u32,
    pub best_voice: Option<u32>,
    pub last_seen: String,
}

/// Canción de la biblioteca con sus estadísticas (para buscar y sugerir).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedSong {
    #[serde(flatten)]
    pub song: Song,
    pub plays: u32,
    pub best_score: Option<u32>,
    pub best_by: Option<String>,
}

/// Lo que se puede corregir a mano de una canción.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongEdit {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub year: Option<u16>,
    /// Tema visual (`rock`, `balada`…); `None`: Neón Taki. Si hay `style`, sale de él.
    #[serde(default)]
    pub genre: Option<String>,
    /// Género de la biblioteca (`bachata`…).
    #[serde(default)]
    pub style: Option<String>,
}

/// Una fila de la pantalla de la biblioteca.
#[derive(Debug, Clone)]
pub struct AdminRow {
    pub song: Song,
    pub plays: u32,
    pub best_score: Option<u32>,
    pub best_by: Option<String>,
    pub added_at: String,
    pub lyric_lines: u32,
    pub lyrics_preview: Vec<String>,
    pub lyrics_offset_ms: Option<i64>,
    pub audio: PathBuf,
    /// Etiquetas de género tal como llegaron (para volver a clasificar).
    pub labels: Vec<String>,
    /// Ya se sabe qué voz canta cada línea.
    pub has_parts: bool,
    /// Cuánto duraba la versión de la letra y quién puso sus tiempos.
    pub lyrics_src_s: Option<f64>,
    pub lyrics_by: Option<String>,
    /// Huella de la letra como se canta hoy (texto, tiempos y desfase).
    pub lyrics_fp: String,
    /// La última revisión de la letra (puede ser de una letra anterior: ver `current`).
    pub review: Option<StoredReview>,
    /// Lo último que informaron desde un celular (ver `SongReport::current`).
    pub report: Option<SongReport>,
}

/// «Esta canción tiene un problema», informado durante la noche.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongReport {
    pub reason: taki_core::model::ReportReason,
    /// Quién lo informó (su nombre en la sala).
    pub by: String,
    pub at: String,
    #[serde(skip)]
    pub fp: String,
}

impl SongReport {
    /// ¿Sigue valiendo? Si era de la letra y la letra ya cambió, se da por arreglado.
    pub fn current(&self, lyrics_fp: &str) -> bool {
        !self.reason.about_lyrics() || self.fp == lyrics_fp
    }
}

/// Una revisión de letra guardada, con la huella de la letra que se revisó.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredReview {
    pub fp: String,
    #[serde(flatten)]
    pub review: crate::review::Review,
    /// `whisper` o `user` (alguien la escuchó y dijo que está bien).
    pub by: String,
    pub at: String,
}

/// Revisión hecha con los tiempos de Whisper de antes (ver
/// `Library::mark_auto_reviews_stale`): se muestra, pero hay que rehacerla.
pub const STALE_REVIEW: &str = "whisper-old";

impl StoredReview {
    /// ¿Sigue valiendo para la letra con esta huella?
    pub fn current(&self, fp: &str) -> bool {
        self.fp == fp && self.by != STALE_REVIEW
    }
}

/// Lee las columnas `fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at` desde `i`.
fn review_cols(r: &rusqlite::Row, i: usize) -> rusqlite::Result<Option<StoredReview>> {
    let Some(fp) = r.get::<_, Option<String>>(i)? else { return Ok(None) };
    let Some(verdict) = crate::review::Verdict::parse(&r.get::<_, String>(i + 1)?) else { return Ok(None) };
    Ok(Some(StoredReview {
        fp,
        review: crate::review::Review {
            verdict,
            matched: r.get::<_, f64>(i + 2)? as f32,
            shift_ms: r.get(i + 3)?,
            on_time: r.get::<_, Option<f64>>(i + 4)?.map(|v| v as f32),
            first_bad_ms: r.get::<_, Option<i64>>(i + 5)?.map(|v| v.max(0) as u64),
        },
        by: r.get(i + 6)?,
        at: r.get(i + 7)?,
    }))
}

/// Algo que revisar en una canción.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Issue {
    /// Alguien informó en la noche que tiene un problema.
    Reported,
    /// Sin letra: no se puede cantar bien.
    NoLyrics,
    /// Letra sin tiempos: avanza aproximado.
    UnsyncedLyrics,
    /// La letra es de otra versión (en vivo, dúo, remix): no calza con el audio.
    LyricsOtherVersion,
    /// La revisión encontró que la letra es de otra canción.
    LyricsWrong,
    /// La revisión encontró que solo se oye una parte de la letra.
    LyricsPartial,
    /// La revisión encontró la letra correcta, pero toda corrida lo mismo.
    LyricsShifted,
    /// Whisper no entendió la voz: hay que escucharla a mano.
    LyricsUnclear,
    /// La voz se quitó con el filtro rápido (suena robótica).
    NoAiSeparation,
    /// El título trae ruido del video («Sub. Español», «Letra»…).
    NoisyTitle,
    NoGenre,
    NoYear,
    NoAlbum,
    NoCover,
}

impl Issue {
    /// ¿Es un problema de la letra (no se canta bien)? Los de datos (género, portada…) no.
    /// «Whisper no entendió» tampoco: puede estar bien y no hay cómo saberlo. Un
    /// informe depende de qué dijeron (ver [`AdminRow::reported_lyrics`]).
    pub fn is_lyrics(self) -> bool {
        matches!(
            self,
            Self::NoLyrics
                | Self::UnsyncedLyrics
                | Self::LyricsOtherVersion
                | Self::LyricsWrong
                | Self::LyricsPartial
                | Self::LyricsShifted
        )
    }
}

/// Qué le falta o qué tiene mal una canción (lo más grave primero).
pub fn issues(s: &Song, lyric_lines: u32, ai_separated: bool) -> Vec<Issue> {
    issues_with(s, lyric_lines, ai_separated, false)
}

/// Igual que [`issues`], sabiendo si la letra es de otra versión y nadie la arregló.
pub fn issues_with(s: &Song, lyric_lines: u32, ai_separated: bool, other_version: bool) -> Vec<Issue> {
    let mut v = vec![];
    if lyric_lines == 0 {
        v.push(Issue::NoLyrics);
    } else if !s.synced_lyrics {
        v.push(Issue::UnsyncedLyrics);
    } else if other_version {
        v.push(Issue::LyricsOtherVersion);
    }
    if !ai_separated {
        v.push(Issue::NoAiSeparation);
    }
    if crate::ytdlp::strip_noise(&s.title) != s.title.trim() {
        v.push(Issue::NoisyTitle);
    }
    if s.genre.is_none() {
        v.push(Issue::NoGenre);
    }
    if s.year.is_none() {
        v.push(Issue::NoYear);
    }
    if s.album.is_none() {
        v.push(Issue::NoAlbum);
    }
    if s.cover.is_none() {
        v.push(Issue::NoCover);
    }
    v
}

impl AdminRow {
    /// ¿Alguien informó en la noche que la letra de hoy no calza o es de otra canción?
    pub fn reported_lyrics(&self) -> bool {
        use taki_core::model::ReportReason;
        self.report
            .as_ref()
            .is_some_and(|x| x.current(&self.lyrics_fp) && matches!(x.reason, ReportReason::LyricsOff | ReportReason::LyricsWrong))
    }
}

/// Los problemas de una fila, contando la revisión de la letra si sigue valiendo:
/// esa manda sobre la sospecha por la duración (y «está bien» a mano la calla).
pub fn row_issues(r: &AdminRow, ai_separated: bool, other_version: bool) -> Vec<Issue> {
    let review = r.review.as_ref().filter(|x| x.current(&r.lyrics_fp));
    let mut v = issues_with(&r.song, r.lyric_lines, ai_separated, other_version && review.is_none());
    let reported = r.report.as_ref().is_some_and(|x| x.current(&r.lyrics_fp));
    if r.lyric_lines > 0 && r.song.synced_lyrics {
        use crate::review::Verdict;
        let found = match review.map(|x| x.review.verdict) {
            Some(Verdict::Wrong) => Some(Issue::LyricsWrong),
            Some(Verdict::Partial) => Some(Issue::LyricsPartial),
            Some(Verdict::OtherVersion) => Some(Issue::LyricsOtherVersion),
            Some(Verdict::Shifted) => Some(Issue::LyricsShifted),
            Some(Verdict::Unclear) => Some(Issue::LyricsUnclear),
            Some(Verdict::Ok) | None => None,
        };
        if let Some(i) = found {
            v.insert(0, i);
        }
    }
    if reported {
        v.insert(0, Issue::Reported);
    }
    v
}

fn search_text(s: &Song) -> String {
    fold(&format!("{} {} {}", s.title, s.artist, s.album.as_deref().unwrap_or("")))
}

/// Cuántas canciones hay de cada tema de género.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenreCount {
    pub genre: Option<String>,
    pub label: Option<String>,
    pub songs: u32,
}

pub struct Library {
    conn: Mutex<Connection>,
}

/// Columnas para armar un `Song` con [`row_song`].
pub(crate) const SONG_COLS: &str =
    "id,title,artist,duration_s,lyrics_json!='[]',synced,instrumental_path IS NOT NULL,genre,genre_label,year,album,cover,style,voices_json";

pub(crate) fn row_song(r: &rusqlite::Row) -> rusqlite::Result<Song> {
    Ok(Song {
        id: r.get(0)?,
        title: r.get(1)?,
        artist: r.get(2)?,
        duration_s: r.get(3)?,
        has_lyrics: r.get(4)?,
        synced_lyrics: r.get(5)?,
        has_instrumental: r.get(6)?,
        genre: r.get(7)?,
        genre_label: r.get(8)?,
        year: r.get(9)?,
        album: r.get(10)?,
        cover: r.get(11)?,
        style: r.get(12)?,
        voices: r.get::<_, Option<String>>(13)?.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default(),
    })
}

impl Library {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    pub fn in_memory() -> anyhow::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> anyhow::Result<Self> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        let v: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
        if v < 1 {
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS songs (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    artist TEXT NOT NULL,
                    search TEXT NOT NULL,
                    duration_s INTEGER NOT NULL,
                    audio_path TEXT NOT NULL,
                    instrumental_path TEXT,
                    lyrics_json TEXT NOT NULL,
                    synced INTEGER NOT NULL,
                    added_at TEXT NOT NULL,
                    play_count INTEGER NOT NULL DEFAULT 0,
                    last_played TEXT
                );
                CREATE TABLE IF NOT EXISTS players (
                    key TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    color TEXT NOT NULL,
                    gender TEXT NOT NULL,
                    times INTEGER NOT NULL DEFAULT 1,
                    last_seen TEXT NOT NULL
                );",
            )?;
            tracing::info!(target: "taki_media::library", "base de datos creada (esquema v1)");
        }
        if v < 2 {
            conn.execute_batch(
                "ALTER TABLE songs ADD COLUMN genre TEXT;
                 ALTER TABLE songs ADD COLUMN genre_label TEXT;
                 ALTER TABLE songs ADD COLUMN year INTEGER;
                 ALTER TABLE songs ADD COLUMN song_key TEXT NOT NULL DEFAULT '';
                 ALTER TABLE songs ADD COLUMN best_score INTEGER;
                 ALTER TABLE songs ADD COLUMN best_by TEXT;
                 ALTER TABLE players ADD COLUMN songs INTEGER NOT NULL DEFAULT 0;
                 ALTER TABLE players ADD COLUMN best_voice INTEGER;
                 CREATE INDEX IF NOT EXISTS songs_key ON songs(song_key);
                 CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);",
            )?;
            // Las canciones viejas no tenían clave: se calcula aquí.
            let rows: Vec<(String, String, String)> = {
                let mut st = conn.prepare("SELECT id,artist,title FROM songs")?;
                let r = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
                r.collect::<Result<_, _>>()?
            };
            for (id, artist, title) in rows {
                conn.execute("UPDATE songs SET song_key=?2 WHERE id=?1", params![id, taki_core::genre::song_key(&artist, &title)])?;
            }
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v2 (géneros, récords y ajustes)");
        }
        if v < 3 {
            // Desfase de la letra (ms): NULL = todavía no se calculó.
            conn.execute_batch("ALTER TABLE songs ADD COLUMN lyrics_offset_ms INTEGER;")?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v3 (desfase de la letra)");
        }
        if v < 4 {
            // Disco y portada (`/media/<id>.cover.jpg`), para agrupar como una app de música.
            conn.execute_batch("ALTER TABLE songs ADD COLUMN album TEXT; ALTER TABLE songs ADD COLUMN cover TEXT;")?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v4 (disco y portada)");
        }
        if v < 5 {
            // Géneros de la biblioteca (los de fábrica y los que crea el usuario).
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS genres (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    theme TEXT NOT NULL,
                    keywords_json TEXT NOT NULL,
                    builtin INTEGER NOT NULL DEFAULT 0
                 );
                 ALTER TABLE songs ADD COLUMN style TEXT;
                 ALTER TABLE songs ADD COLUMN labels TEXT;",
            )?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v5 (géneros de la biblioteca)");
        }
        if v < 6 {
            // Voces de la canción (nombres) y qué voz canta cada línea de la letra.
            conn.execute_batch("ALTER TABLE songs ADD COLUMN voices_json TEXT; ALTER TABLE songs ADD COLUMN parts_json TEXT;")?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v6 (voces de la canción)");
        }
        if v < 7 {
            // De dónde salieron los tiempos de la letra: cuánto duraba esa versión y
            // quién los puso (lrclib, resync = resincronizada con el audio, ia, manual).
            conn.execute_batch("ALTER TABLE songs ADD COLUMN lyrics_src_s REAL; ALTER TABLE songs ADD COLUMN lyrics_by TEXT;")?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v7 (origen de la letra)");
        }
        if v < 8 {
            // El personaje que eligió cada jugador (antes solo había versión mujer u hombre).
            conn.execute_batch("ALTER TABLE players ADD COLUMN character TEXT NOT NULL DEFAULT 'oso';")?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v8 (personaje del jugador)");
        }
        if v < 9 {
            // Revisión de letras: qué encontró Whisper (o «está bien» a mano) para
            // la letra con esa huella. Si la letra cambia, la huella ya no calza.
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS lyrics_reviews (
                    id TEXT PRIMARY KEY,
                    fp TEXT NOT NULL,
                    verdict TEXT NOT NULL,
                    matched REAL NOT NULL,
                    shift_ms INTEGER,
                    on_time REAL,
                    first_bad_ms INTEGER,
                    by TEXT NOT NULL,
                    at TEXT NOT NULL
                 );",
            )?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v9 (revisión de letras)");
        }
        if v < 10 {
            // Banco de preguntas de la trivia, partidas y qué salió en cada una.
            conn.execute_batch(crate::trivia_bank::SCHEMA)?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v10 (banco de preguntas de la trivia)");
        }
        if v < 11 {
            // IA: consultas con su costo, modelos y precios, datos curiosos y lo que armó para la trivia.
            conn.execute_batch(crate::ai::SCHEMA)?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v11 (IA y datos curiosos)");
        }
        if v < 12 {
            // Datos curiosos del artista: van con `song_id = "artist:<nombre>"` y su nombre aquí.
            conn.execute_batch("ALTER TABLE trivia_facts ADD COLUMN artist TEXT;")?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v12 (datos curiosos del artista)");
        }
        if v < 13 {
            // «Esta canción tiene un problema» desde el celular: queda por revisar.
            // `fp`: la huella de la letra cuando se informó (si la letra cambia, se olvida).
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS song_reports (
                    id TEXT PRIMARY KEY,
                    reason TEXT NOT NULL,
                    by TEXT NOT NULL,
                    fp TEXT NOT NULL,
                    at TEXT NOT NULL
                 );",
            )?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v13 (canciones informadas)");
        }
        if v < 14 {
            // La pregunta corta de cada dato curioso, con su respuesta y las opciones falsas
            // (una por línea). Los datos de antes quedan sin pregunta: «¿verdadero o falso?».
            conn.execute_batch(
                "ALTER TABLE trivia_facts ADD COLUMN question TEXT NOT NULL DEFAULT '';
                 ALTER TABLE trivia_facts ADD COLUMN answer TEXT NOT NULL DEFAULT '';
                 ALTER TABLE trivia_facts ADD COLUMN wrong TEXT NOT NULL DEFAULT '';",
            )?;
            tracing::info!(target: "taki_media::library", "base de datos actualizada al esquema v14 (preguntas de los datos curiosos)");
        }
        if v < 15 {
            // Las respuestas de la IA que «no eran JSON» casi siempre lo eran, solo revueltas
            // (ahora `ai_json` las lee): esas canciones y artistas se vuelven a buscar.
            let n = conn.execute(
                "DELETE FROM trivia_ai WHERE kind='wiki' AND text IS NULL
                   AND request_id IN (SELECT id FROM ai_requests WHERE err_title='La respuesta no era JSON')",
                [],
            )?;
            tracing::info!(target: "taki_media::library", canciones = n, "base de datos actualizada al esquema v15 (datos curiosos por volver a buscar)");
        }
        // Los géneros de fábrica: los que falten se agregan (sin pisar los editados).
        for g in taki_core::genre::default_genres() {
            conn.execute(
                "INSERT OR IGNORE INTO genres (id,name,theme,keywords_json,builtin) VALUES (?1,?2,?3,?4,1)",
                params![g.id, g.name, g.theme, serde_json::to_string(&g.keywords)?],
            )?;
        }
        conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    pub(crate) fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn save_song(&self, s: &StoredSong) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,instrumental_path,lyrics_json,synced,added_at,genre,genre_label,year,song_key,album,cover,style,voices_json)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)
             ON CONFLICT(id) DO UPDATE SET title=?2, artist=?3, search=?4, duration_s=?5, audio_path=?6,
               instrumental_path=?7, lyrics_json=?8, synced=?9, genre=?11, genre_label=?12, year=?13, song_key=?14,
               album=?15, cover=?16, style=?17, voices_json=?18",
            params![
                s.song.id,
                s.song.title,
                s.song.artist,
                search_text(&s.song),
                s.song.duration_s,
                s.audio.to_string_lossy(),
                s.instrumental.as_ref().map(|p| p.to_string_lossy().to_string()),
                serde_json::to_string(&s.lyrics)?,
                s.song.synced_lyrics,
                chrono::Local::now().to_rfc3339(),
                s.song.genre,
                s.song.genre_label,
                s.song.year,
                taki_core::genre::song_key(&s.song.artist, &s.song.title),
                s.song.album,
                s.song.cover,
                s.song.style,
                serde_json::to_string(&s.song.voices)?,
            ],
        )?;
        Ok(())
    }

    /// Todos los géneros de la biblioteca, por nombre.
    pub fn genre_defs(&self) -> anyhow::Result<Vec<taki_core::genre::GenreDef>> {
        let c = self.c();
        let mut st = c.prepare("SELECT id,name,theme,keywords_json,builtin FROM genres ORDER BY name COLLATE NOCASE")?;
        let r = st.query_map([], |r| {
            Ok(taki_core::genre::GenreDef {
                id: r.get(0)?,
                name: r.get(1)?,
                theme: r.get(2)?,
                keywords: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default(),
                builtin: r.get(4)?,
            })
        })?;
        Ok(r.collect::<Result<_, _>>()?)
    }

    pub fn genre(&self, id: &str) -> anyhow::Result<Option<taki_core::genre::GenreDef>> {
        Ok(self.genre_defs()?.into_iter().find(|g| g.id == id))
    }

    /// Crea o edita un género. Si se cambia el tema, las canciones de ese género lo siguen.
    pub fn save_genre(&self, g: &taki_core::genre::GenreDef) -> anyhow::Result<()> {
        let builtin = self.genre(&g.id)?.is_some_and(|old| old.builtin);
        let c = self.c();
        c.execute(
            "INSERT INTO genres (id,name,theme,keywords_json,builtin) VALUES (?1,?2,?3,?4,?5)
             ON CONFLICT(id) DO UPDATE SET name=?2, theme=?3, keywords_json=?4",
            params![g.id, g.name, g.theme, serde_json::to_string(&g.keywords)?, builtin],
        )?;
        let theme = Some(g.theme.as_str()).filter(|t| *t != "neon");
        c.execute("UPDATE songs SET genre=?2 WHERE style=?1", params![g.id, theme])?;
        Ok(())
    }

    /// Borra un género creado por el usuario; sus canciones quedan sin género.
    pub fn delete_genre(&self, id: &str) -> anyhow::Result<bool> {
        let c = self.c();
        let n = c.execute("DELETE FROM genres WHERE id=?1 AND builtin=0", [id])?;
        if n > 0 {
            c.execute("UPDATE songs SET style=NULL WHERE style=?1", [id])?;
        }
        Ok(n > 0)
    }

    /// Cuánto duraba la versión de la letra y quién puso sus tiempos.
    pub fn lyrics_origin(&self, id: &str) -> anyhow::Result<(Option<f64>, Option<String>)> {
        Ok(self
            .c()
            .query_row("SELECT lyrics_src_s, lyrics_by FROM songs WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?
            .unwrap_or((None, None)))
    }

    /// Letra nueva (resincronizada, elegida o marcada a mano). `offset`: el
    /// desfase con que queda (`None`: que se calcule solo). Si cambió la cantidad
    /// de líneas, se pierde quién canta cada una.
    pub fn set_lyrics(
        &self,
        id: &str,
        lines: &[LyricLine],
        synced: bool,
        src_s: Option<f64>,
        by: &str,
        offset: Option<i64>,
    ) -> anyhow::Result<()> {
        let same_count = self.song(id)?.is_some_and(|s| s.lyrics.len() == lines.len());
        let c = self.c();
        c.execute(
            "UPDATE songs SET lyrics_json=?2, synced=?3, lyrics_src_s=?4, lyrics_by=?5, lyrics_offset_ms=?6 WHERE id=?1",
            params![id, serde_json::to_string(lines)?, synced, src_s, by, offset],
        )?;
        if !same_count {
            c.execute("UPDATE songs SET parts_json=NULL WHERE id=?1", [id])?;
        }
        Ok(())
    }

    /// Qué voz canta cada línea (mismo orden que la letra; -1: todos).
    pub fn parts(&self, id: &str) -> anyhow::Result<Vec<i8>> {
        let j: Option<String> = self.c().query_row("SELECT parts_json FROM songs WHERE id=?1", [id], |r| r.get(0)).optional()?.flatten();
        Ok(j.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default())
    }

    /// Las voces de la canción y qué voz canta cada línea.
    pub fn set_voices(&self, id: &str, voices: &[String], parts: &[i8]) -> anyhow::Result<()> {
        self.c().execute(
            "UPDATE songs SET voices_json=?2, parts_json=?3 WHERE id=?1",
            params![id, serde_json::to_string(voices)?, serde_json::to_string(parts)?],
        )?;
        Ok(())
    }

    /// Guarda las etiquetas de género que llegaron (YouTube, iTunes, MusicBrainz).
    pub fn labels(&self, id: &str) -> anyhow::Result<Vec<String>> {
        let j: Option<String> = self.c().query_row("SELECT labels FROM songs WHERE id=?1", [id], |r| r.get(0)).optional()?.flatten();
        Ok(j.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default())
    }

    pub fn set_labels(&self, id: &str, labels: &[String]) -> anyhow::Result<()> {
        self.c().execute("UPDATE songs SET labels=?2 WHERE id=?1", params![id, serde_json::to_string(labels)?])?;
        Ok(())
    }

    /// Género y tema de una canción, sin tocar lo demás.
    pub fn set_style(&self, id: &str, style: Option<&str>, theme: Option<&str>) -> anyhow::Result<()> {
        self.c().execute("UPDATE songs SET style=?2, genre=?3 WHERE id=?1", params![id, style, theme])?;
        Ok(())
    }

    /// Corrección a mano desde la pantalla de la biblioteca.
    pub fn update_meta(&self, id: &str, e: &SongEdit) -> anyhow::Result<bool> {
        let Some(mut s) = self.song_row(id)? else { return Ok(false) };
        s.title = e.title.trim().to_string();
        s.artist = e.artist.trim().to_string();
        s.album = e.album.as_deref().map(str::trim).filter(|a| !a.is_empty()).map(String::from);
        s.year = e.year;
        // El género manda; el tema visual sale de él (o el que se eligió a mano).
        s.style = e.style.clone();
        s.genre = match e.style.as_deref().and_then(|id| self.genre(id).ok().flatten()) {
            Some(g) => Some(g.theme).filter(|t| t != "neon"),
            None => e.genre.clone(),
        };
        self.c().execute(
            "UPDATE songs SET title=?2, artist=?3, album=?4, year=?5, genre=?6, search=?7, song_key=?8, style=?9 WHERE id=?1",
            params![
                id,
                s.title,
                s.artist,
                s.album,
                s.year,
                s.genre,
                search_text(&s),
                taki_core::genre::song_key(&s.artist, &s.title),
                s.style
            ],
        )?;
        Ok(true)
    }

    /// La fila tal cual (aunque falte el archivo de audio).
    fn song_row(&self, id: &str) -> anyhow::Result<Option<Song>> {
        Ok(self.c().query_row(&format!("SELECT {SONG_COLS} FROM songs WHERE id=?1"), [id], row_song).optional()?)
    }

    /// Borra la canción de la biblioteca. Devuelve la carpeta y el id para borrar sus archivos.
    pub fn delete(&self, id: &str) -> anyhow::Result<Option<PathBuf>> {
        let audio: Option<String> = self.c().query_row("SELECT audio_path FROM songs WHERE id=?1", [id], |r| r.get(0)).optional()?;
        self.c().execute("DELETE FROM songs WHERE id=?1", [id])?;
        self.c().execute("DELETE FROM lyrics_reviews WHERE id=?1", [id])?;
        self.c().execute("DELETE FROM song_reports WHERE id=?1", [id])?;
        Ok(audio.map(PathBuf::from))
    }

    /// Todo lo que muestra la pantalla de la biblioteca, las más nuevas primero.
    pub fn admin_list(&self) -> anyhow::Result<Vec<AdminRow>> {
        self.admin_rows(None)
    }

    /// Lo mismo que [`Self::admin_list`] para una sola canción.
    pub fn admin_row(&self, id: &str) -> anyhow::Result<Option<AdminRow>> {
        Ok(self.admin_rows(Some(id))?.into_iter().next())
    }

    fn admin_rows(&self, only: Option<&str>) -> anyhow::Result<Vec<AdminRow>> {
        let c = self.c();
        let mut st = c.prepare(&format!(
            "SELECT {SONG_COLS},play_count,best_score,best_by,added_at,lyrics_json,lyrics_offset_ms,audio_path,labels,parts_json,lyrics_src_s,lyrics_by,
                    rv.fp,rv.verdict,rv.matched,rv.shift_ms,rv.on_time,rv.first_bad_ms,rv.by,rv.at,
                    rp.reason,rp.by,rp.fp,rp.at
             FROM songs LEFT JOIN (SELECT id AS rid,fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at FROM lyrics_reviews) rv
               ON rv.rid = songs.id
             LEFT JOIN (SELECT id AS pid,reason,by,fp,at FROM song_reports) rp ON rp.pid = songs.id
             WHERE ?1 IS NULL OR songs.id = ?1
             ORDER BY added_at DESC"
        ))?;
        let rows = st.query_map([only], |r| {
            let lyrics: Vec<LyricLine> = serde_json::from_str(&r.get::<_, String>(18)?).unwrap_or_default();
            let offset: Option<i64> = r.get(19)?;
            let review = review_cols(r, 25)?;
            let report = match r.get::<_, Option<String>>(33)?.as_deref().and_then(taki_core::model::ReportReason::parse) {
                Some(reason) => Some(SongReport { reason, by: r.get(34)?, fp: r.get(35)?, at: r.get(36)? }),
                None => None,
            };
            Ok(AdminRow {
                report,
                lyrics_fp: crate::review::fingerprint(&lyrics, offset.unwrap_or(0)),
                review,
                song: row_song(r)?,
                plays: r.get(14)?,
                best_score: r.get(15)?,
                best_by: r.get(16)?,
                added_at: r.get(17)?,
                lyric_lines: lyrics.len() as u32,
                lyrics_preview: lyrics.iter().filter(|l| !l.text.trim().is_empty()).take(4).map(|l| l.text.clone()).collect(),
                lyrics_offset_ms: r.get(19)?,
                audio: PathBuf::from(r.get::<_, String>(20)?),
                labels: serde_json::from_str(&r.get::<_, Option<String>>(21)?.unwrap_or_default()).unwrap_or_default(),
                has_parts: r.get::<_, Option<String>>(22)?.is_some_and(|p| p != "[]"),
                lyrics_src_s: r.get(23)?,
                lyrics_by: r.get(24)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Cuánto se mueve la letra de esa canción (ms). `None`: todavía no se calculó.
    pub fn lyrics_offset(&self, id: &str) -> anyhow::Result<Option<i64>> {
        Ok(self.c().query_row("SELECT lyrics_offset_ms FROM songs WHERE id=?1", [id], |r| r.get::<_, Option<i64>>(0)).optional()?.flatten())
    }

    /// Lo que se encontró la última vez que se revisó la letra.
    pub fn lyrics_review(&self, id: &str) -> anyhow::Result<Option<StoredReview>> {
        Ok(self
            .c()
            .query_row("SELECT fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at FROM lyrics_reviews WHERE id=?1", [id], |r| {
                review_cols(r, 0)
            })
            .optional()?
            .flatten())
    }

    /// Guarda una revisión (`by`: `whisper`, o `user` si alguien la escuchó y está bien).
    pub fn save_lyrics_review(&self, id: &str, fp: &str, r: &crate::review::Review, by: &str) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT OR REPLACE INTO lyrics_reviews (id,fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,datetime('now'))",
            params![id, fp, r.verdict.as_str(), r.matched, r.shift_ms, r.on_time, r.first_bad_ms.map(|t| t as i64), by],
        )?;
        Ok(())
    }

    /// Las revisiones que hizo la app sola quedan «viejas» (`by = whisper-old`):
    /// se siguen mostrando hasta que se vuelvan a hacer. Las marcadas a mano se quedan.
    pub fn mark_auto_reviews_stale(&self) -> anyhow::Result<usize> {
        Ok(self.c().execute("UPDATE lyrics_reviews SET by='whisper-old' WHERE by='whisper'", [])?)
    }

    /// Olvida la revisión de una canción: vuelve a quedar «por revisar» (Whisper la escucha de nuevo).
    /// Guarda lo que informaron de una canción (reemplaza lo anterior).
    pub fn report_song(&self, id: &str, reason: taki_core::model::ReportReason, by: &str, fp: &str) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT OR REPLACE INTO song_reports (id,reason,by,fp,at) VALUES (?1,?2,?3,?4,?5)",
            params![id, reason.as_str(), by, fp, chrono::Local::now().to_rfc3339()],
        )?;
        Ok(())
    }

    /// Lo que informaron de una canción, si hay algo.
    pub fn song_report(&self, id: &str) -> anyhow::Result<Option<SongReport>> {
        Ok(self
            .c()
            .query_row("SELECT reason,by,fp,at FROM song_reports WHERE id=?1", [id], |r| {
                Ok(taki_core::model::ReportReason::parse(&r.get::<_, String>(0)?)
                    .map(|reason| Ok::<_, rusqlite::Error>(SongReport { reason, by: r.get(1)?, fp: r.get(2)?, at: r.get(3)? })))
            })
            .optional()?
            .flatten()
            .transpose()?)
    }

    /// «Ya está bien»: se olvida lo que informaron. `true` si había algo.
    pub fn forget_report(&self, id: &str) -> anyhow::Result<bool> {
        Ok(self.c().execute("DELETE FROM song_reports WHERE id=?1", [id])? > 0)
    }

    pub fn forget_lyrics_review(&self, id: &str) -> anyhow::Result<bool> {
        Ok(self.c().execute("DELETE FROM lyrics_reviews WHERE id=?1", [id])? > 0)
    }

    /// Borra las revisiones que hizo la app sola (las marcadas a mano se quedan).
    pub fn forget_auto_reviews(&self) -> anyhow::Result<usize> {
        Ok(self.c().execute("DELETE FROM lyrics_reviews WHERE by <> 'user'", [])?)
    }

    pub fn set_instrumental(&self, id: &str, path: &Path) -> anyhow::Result<()> {
        self.c().execute("UPDATE songs SET instrumental_path=?2 WHERE id=?1", params![id, path.to_string_lossy()])?;
        Ok(())
    }

    /// Que el desfase se vuelva a calcular (por ejemplo, porque ahora hay voz separada).
    pub fn reset_lyrics_offset(&self, id: &str) -> anyhow::Result<()> {
        self.c().execute("UPDATE songs SET lyrics_offset_ms=NULL WHERE id=?1", [id])?;
        Ok(())
    }

    /// Todas las canciones guardadas (ids), las más nuevas primero.
    pub fn song_ids(&self) -> anyhow::Result<Vec<String>> {
        let c = self.c();
        let mut st = c.prepare("SELECT id FROM songs ORDER BY added_at DESC")?;
        let r = st.query_map([], |r| r.get(0))?;
        Ok(r.collect::<Result<_, _>>()?)
    }

    pub fn set_lyrics_offset(&self, id: &str, ms: i64) -> anyhow::Result<()> {
        self.c().execute("UPDATE songs SET lyrics_offset_ms=?2 WHERE id=?1", params![id, ms])?;
        Ok(())
    }

    /// La canción si ya está bajada y el archivo sigue existiendo.
    pub fn song(&self, id: &str) -> anyhow::Result<Option<StoredSong>> {
        let row = self
            .c()
            .query_row(&format!("SELECT {SONG_COLS},audio_path,instrumental_path,lyrics_json FROM songs WHERE id=?1"), [id], |r| {
                Ok((row_song(r)?, r.get::<_, String>(14)?, r.get::<_, Option<String>>(15)?, r.get::<_, String>(16)?))
            })
            .optional()?;
        let Some((mut song, audio, instr, lyr)) = row else { return Ok(None) };
        let audio = PathBuf::from(audio);
        if !audio.is_file() {
            tracing::warn!(target: "taki_media::library", id, "el audio guardado ya no existe; se bajará de nuevo");
            return Ok(None);
        }
        let lyrics: Vec<LyricLine> = serde_json::from_str(&lyr).unwrap_or_default();
        let instrumental = instr.map(PathBuf::from).filter(|p| p.is_file());
        song.has_lyrics = !lyrics.is_empty();
        song.has_instrumental = instrumental.is_some();
        Ok(Some(StoredSong { song, audio, instrumental, lyrics }))
    }

    fn songs_where(
        &self,
        filter: &str,
        args: &[&dyn rusqlite::ToSql],
        order: &str,
        limit: usize,
        offset: usize,
    ) -> anyhow::Result<Vec<ListedSong>> {
        let sql =
            format!("SELECT {SONG_COLS},play_count,best_score,best_by FROM songs {filter} ORDER BY {order} LIMIT {limit} OFFSET {offset}");
        let c = self.c();
        let mut st = c.prepare(&sql)?;
        let rows =
            st.query_map(args, |r| Ok(ListedSong { song: row_song(r)?, plays: r.get(14)?, best_score: r.get(15)?, best_by: r.get(16)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Busca por nombre o artista (sin tildes ni mayúsculas). Vacío = las más cantadas.
    pub fn search(&self, q: &str, limit: usize) -> anyhow::Result<Vec<ListedSong>> {
        self.search_page(q, limit, 0)
    }

    /// Una página de la búsqueda (`offset` canciones saltadas).
    pub fn search_page(&self, q: &str, limit: usize, offset: usize) -> anyhow::Result<Vec<ListedSong>> {
        let words: Vec<String> = fold(q).split_whitespace().map(|w| format!("%{w}%")).collect();
        let filter = if words.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", (1..=words.len()).map(|i| format!("search LIKE ?{i}")).collect::<Vec<_>>().join(" AND "))
        };
        let args: Vec<&dyn rusqlite::ToSql> = words.iter().map(|w| w as &dyn rusqlite::ToSql).collect();
        self.songs_where(&filter, &args, "play_count DESC, added_at DESC", limit, offset)
    }

    /// Canciones de un tema de género (`None`: las que no tienen tema).
    pub fn by_genre(&self, genre: Option<&str>, limit: usize) -> anyhow::Result<Vec<ListedSong>> {
        self.by_genre_page(genre, limit, 0)
    }

    pub fn by_genre_page(&self, genre: Option<&str>, limit: usize, offset: usize) -> anyhow::Result<Vec<ListedSong>> {
        match genre {
            Some(g) => self.songs_where("WHERE genre=?1", &[&g], "play_count DESC, title", limit, offset),
            None => self.songs_where("WHERE genre IS NULL", &[], "added_at DESC", limit, offset),
        }
    }

    /// Todas, para filtrar por categorías de la noche (décadas, géneros).
    pub fn all_songs(&self) -> anyhow::Result<Vec<ListedSong>> {
        self.songs_where("", &[], "play_count DESC, added_at DESC", 10_000, 0)
    }

    pub fn genres(&self) -> anyhow::Result<Vec<GenreCount>> {
        let c = self.c();
        let mut st =
            c.prepare("SELECT genre, MIN(genre_label), COUNT(*) FROM songs GROUP BY genre ORDER BY genre IS NULL, COUNT(*) DESC")?;
        let rows = st.query_map([], |r| Ok(GenreCount { genre: r.get(0)?, label: r.get(1)?, songs: r.get(2)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Corrige el género a mano (desde el menú del anfitrión).
    pub fn set_genre(&self, id: &str, genre: Option<&str>) -> anyhow::Result<bool> {
        Ok(self.c().execute("UPDATE songs SET genre=?2 WHERE id=?1", params![id, genre])? > 0)
    }

    /// Otra versión ya bajada de la misma canción (mismo artista y título).
    /// Esa misma canción (por id del video o por artista y título): para
    /// avisar «ya la tienes» en lo que se busca en YouTube.
    pub fn already_have(&self, id: &str, artist: &str, title: &str) -> anyhow::Result<Option<LibraryMatch>> {
        let by_id = self
            .c()
            .query_row(
                "SELECT id,title,artist,duration_s,play_count,best_score,best_by FROM songs WHERE id=?1",
                params![id],
                Self::library_match,
            )
            .optional()?;
        if by_id.is_some() {
            return Ok(by_id);
        }
        // Algunos videos ponen «Título - Artista»: se prueba también al revés.
        for (artist, title) in [(artist, title), (title, artist)] {
            if let Some(m) = self.find_same(artist, title, id)? {
                return Ok(Some(m));
            }
        }
        // El mismo título y un artista dentro del otro («Selena» y «Selena y
        // Los Dinos», «Jarabe de Palo» y «Jarabe De Palo ft. …»).
        let guesses: Vec<(String, String)> = [(artist, title), (title, artist)]
            .iter()
            .map(|(a, t)| (fold(a), taki_core::youtube::normalize_title(t)))
            .filter(|(a, t)| !a.is_empty() && !t.is_empty())
            .collect();
        if guesses.is_empty() {
            return Ok(None);
        }
        let c = self.c();
        let mut q = c.prepare("SELECT id,title,artist,duration_s,play_count,best_score,best_by FROM songs ORDER BY play_count DESC")?;
        let rows = q.query_map([], Self::library_match)?;
        for m in rows {
            let m = m?;
            let la = fold(&m.artist);
            let lt = taki_core::youtube::normalize_title(&m.title);
            if !la.is_empty() && guesses.iter().any(|(a, t)| *t == lt && (a.contains(&la) || la.contains(a))) {
                return Ok(Some(m));
            }
        }
        Ok(None)
    }

    fn library_match(r: &rusqlite::Row) -> rusqlite::Result<LibraryMatch> {
        let best: Option<u32> = r.get(5)?;
        let by: Option<String> = r.get(6)?;
        Ok(LibraryMatch {
            song_id: r.get(0)?,
            title: r.get(1)?,
            artist: r.get(2)?,
            duration_s: r.get(3)?,
            plays: r.get(4)?,
            record: best.zip(by),
        })
    }

    pub fn find_same(&self, artist: &str, title: &str, except_id: &str) -> anyhow::Result<Option<LibraryMatch>> {
        let key = taki_core::genre::song_key(artist, title);
        Ok(self
            .c()
            .query_row(
                "SELECT id,title,artist,duration_s,play_count,best_score,best_by FROM songs
                 WHERE song_key=?1 AND id!=?2 ORDER BY play_count DESC LIMIT 1",
                params![key, except_id],
                |r| {
                    let best: Option<u32> = r.get(5)?;
                    let by: Option<String> = r.get(6)?;
                    Ok(LibraryMatch {
                        song_id: r.get(0)?,
                        title: r.get(1)?,
                        artist: r.get(2)?,
                        duration_s: r.get(3)?,
                        plays: r.get(4)?,
                        record: best.zip(by),
                    })
                },
            )
            .optional()?)
    }

    pub fn mark_played(&self, id: &str) -> anyhow::Result<()> {
        self.c().execute(
            "UPDATE songs SET play_count=play_count+1, last_played=?2 WHERE id=?1",
            params![id, chrono::Local::now().to_rfc3339()],
        )?;
        Ok(())
    }

    /// Guarda el puntaje de voz si es récord de la canción. Devuelve `true` si lo fue.
    pub fn record_score(&self, id: &str, points: u32, who: &str) -> anyhow::Result<bool> {
        Ok(self.c().execute(
            "UPDATE songs SET best_score=?2, best_by=?3 WHERE id=?1 AND (best_score IS NULL OR best_score < ?2)",
            params![id, points, who],
        )? > 0)
    }

    pub fn remember_player(&self, name: &str, color: &str, character: Character) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT INTO players (key,name,color,gender,character,last_seen) VALUES (?1,?2,?3,'f',?4,?5)
             ON CONFLICT(key) DO UPDATE SET name=?2, color=?3, character=?4, times=times+1, last_seen=?5",
            params![fold(name), name.trim(), color, character.as_str(), chrono::Local::now().to_rfc3339()],
        )?;
        Ok(())
    }

    /// Cambió su color o su personaje en la sala.
    pub fn update_player_look(&self, name: &str, color: &str, character: Character) -> anyhow::Result<()> {
        self.c().execute("UPDATE players SET color=?2, character=?3 WHERE key=?1", params![fold(name), color, character.as_str()])?;
        Ok(())
    }

    /// Todas las personas que Taki recuerda (para el admin), las más recientes primero.
    pub fn all_players(&self) -> anyhow::Result<Vec<RememberedPlayer>> {
        let c = self.c();
        let mut st =
            c.prepare("SELECT key,name,color,character,times,songs,NULLIF(best_voice,0),last_seen FROM players ORDER BY last_seen DESC")?;
        let rows = st.query_map([], |r| {
            Ok(RememberedPlayer {
                key: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
                character: Character::parse(&r.get::<_, String>(3)?),
                times: r.get(4)?,
                songs: r.get(5)?,
                best_voice: r.get(6)?,
                last_seen: r.get(7)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Olvida a alguien: deja de sugerirse su nombre y se borra su historial.
    pub fn forget_player(&self, key: &str) -> anyhow::Result<bool> {
        Ok(self.c().execute("DELETE FROM players WHERE key=?1", params![key])? > 0)
    }

    /// Suma una canción cantada (y su puntaje de voz, si hubo) al jugador.
    pub fn player_sang(&self, name: &str, voice: Option<u32>) -> anyhow::Result<()> {
        self.c().execute(
            "UPDATE players SET songs=songs+1, best_voice=MAX(COALESCE(best_voice,0), COALESCE(?2,0)) WHERE key=?1",
            params![fold(name), voice],
        )?;
        Ok(())
    }

    /// Jugadores que ya vinieron antes, para autocompletar el nombre.
    pub fn players(&self, prefix: &str, limit: usize) -> anyhow::Result<Vec<KnownPlayer>> {
        let c = self.c();
        let mut st = c.prepare(
            "SELECT name,color,character,times,songs,NULLIF(best_voice,0) FROM players WHERE key LIKE ?1
             ORDER BY times DESC, last_seen DESC LIMIT ?2",
        )?;
        let rows = st.query_map(params![format!("{}%", fold(prefix)), limit as i64], |r| {
            Ok(KnownPlayer {
                name: r.get(0)?,
                color: r.get(1)?,
                character: Character::parse(&r.get::<_, String>(2)?),
                times: r.get(3)?,
                songs: r.get(4)?,
                best_voice: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn count_songs(&self) -> anyhow::Result<u64> {
        Ok(self.c().query_row("SELECT COUNT(*) FROM songs", [], |r| r.get(0))?)
    }

    pub fn setting(&self, k: &str) -> anyhow::Result<Option<String>> {
        Ok(self.c().query_row("SELECT v FROM settings WHERE k=?1", [k], |r| r.get(0)).optional()?)
    }

    pub fn set_setting(&self, k: &str, v: &str) -> anyhow::Result<()> {
        self.c().execute("INSERT INTO settings (k,v) VALUES (?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", params![k, v])?;
        Ok(())
    }
}

/// Minúsculas y sin tildes, para comparar ("Canción" = "cancion").
pub fn fold(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c => c,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stored(dir: &Path, id: &str, title: &str, artist: &str) -> StoredSong {
        let audio = dir.join(format!("{id}.wav"));
        std::fs::write(&audio, b"x").unwrap();
        StoredSong {
            song: Song {
                id: id.into(),
                title: title.into(),
                artist: artist.into(),
                duration_s: 180,
                has_lyrics: true,
                synced_lyrics: true,
                has_instrumental: false,
                genre: Some("pop".into()),
                genre_label: Some("pop".into()),
                year: Some(2005),
                album: None,
                cover: None,
                style: None,
                voices: vec![],
            },
            audio,
            instrumental: None,
            lyrics: vec![LyricLine { t_ms: 1000, text: "hola".into() }],
        }
    }

    #[test]
    fn already_have_finds_the_song_by_video_name_or_artist() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        lib.save_song(&stored(dir.path(), "a1", "Como La Flor", "Selena Y Los Dinos")).unwrap();
        lib.save_song(&stored(dir.path(), "b2", "Bolero Falaz", "Aterciopelados")).unwrap();
        // El mismo video.
        assert_eq!(lib.already_have("a1", "", "").unwrap().unwrap().song_id, "a1");
        // Otro video, artista dentro del otro.
        assert_eq!(lib.already_have("zz", "Selena", "Como la Flor (Video Oficial)").unwrap().unwrap().song_id, "a1");
        // Otro video con «Título - Artista» al revés.
        assert_eq!(lib.already_have("yy", "Bolero Falaz", "Aterciopelados").unwrap().unwrap().song_id, "b2");
        // Otra canción con el mismo nombre, de otro artista: no es la misma.
        assert!(lib.already_have("xx", "Eruca Sativa", "Bolero Falaz").unwrap().is_none());
    }

    #[test]
    fn saves_searches_and_counts_plays() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        lib.save_song(&stored(dir.path(), "a1", "La Camisa Negra", "Juanes")).unwrap();
        lib.save_song(&stored(dir.path(), "b2", "Canción Bonita", "Carlos Vives")).unwrap();
        assert_eq!(lib.search("cancion", 10).unwrap()[0].song.id, "b2");
        assert_eq!(lib.search("juanes camisa", 10).unwrap().len(), 1);
        assert!(lib.search("nada", 10).unwrap().is_empty());
        // De a una por página: la segunda página trae la otra.
        let (p1, p2) = (lib.search_page("", 1, 0).unwrap(), lib.search_page("", 1, 1).unwrap());
        assert_eq!(p1.len() + p2.len(), 2);
        assert_ne!(p1[0].song.id, p2[0].song.id);
        lib.mark_played("a1").unwrap();
        let top = &lib.search("", 10).unwrap()[0];
        assert_eq!((top.song.id.as_str(), top.plays), ("a1", 1));
        let s = lib.song("a1").unwrap().unwrap();
        assert_eq!(s.lyrics.len(), 1);
        std::fs::remove_file(&s.audio).unwrap();
        assert!(lib.song("a1").unwrap().is_none(), "si borraron el archivo, hay que volver a bajarlo");
    }

    #[test]
    fn remembers_players() {
        let lib = Library::in_memory().unwrap();
        lib.remember_player("Ána", "#FF4FA3", Character::Oso).unwrap();
        lib.remember_player("ana", "#3FD8FF", Character::Oso).unwrap();
        lib.remember_player("Diego", "#C6FF4A", Character::Zorro).unwrap();
        let p = lib.players("an", 5).unwrap();
        assert_eq!(
            p,
            vec![KnownPlayer {
                name: "ana".into(),
                color: "#3FD8FF".into(),
                character: Character::Oso,
                times: 2,
                songs: 0,
                best_voice: None
            }]
        );
        lib.player_sang("Ana", Some(7200)).unwrap();
        lib.player_sang("ana", None).unwrap();
        let p = &lib.players("ana", 1).unwrap()[0];
        assert_eq!((p.songs, p.best_voice), (2, Some(7200)));
        assert_eq!(lib.players("", 5).unwrap().len(), 2);
    }

    #[test]
    fn genres_records_duplicates_and_settings() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        lib.save_song(&stored(dir.path(), "a1", "La Camisa Negra", "Juanes")).unwrap();
        let m = lib.find_same("JUANES", "La camisa negra (Video Oficial)", "zz").unwrap().unwrap();
        assert_eq!(m.song_id, "a1");
        assert!(lib.find_same("Juanes", "La Camisa Negra", "a1").unwrap().is_none(), "la misma no es duplicado de sí misma");
        assert!(lib.record_score("a1", 6000, "Ana").unwrap());
        assert!(!lib.record_score("a1", 5000, "Leo").unwrap());
        assert_eq!(lib.find_same("Juanes", "La Camisa Negra", "x").unwrap().unwrap().record, Some((6000, "Ana".into())));
        assert_eq!(lib.genres().unwrap()[0].genre.as_deref(), Some("pop"));
        assert!(lib.set_genre("a1", Some("rock")).unwrap());
        assert_eq!(lib.by_genre(Some("rock"), 5).unwrap().len(), 1);
        assert_eq!(lib.song("a1").unwrap().unwrap().song.year, Some(2005));
        assert_eq!(lib.setting("last_host").unwrap(), None);
        lib.set_setting("last_host", "Ana").unwrap();
        lib.set_setting("last_host", "Leo").unwrap();
        assert_eq!(lib.setting("last_host").unwrap().as_deref(), Some("Leo"));
    }

    #[test]
    fn edit_delete_and_admin_list() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        lib.save_song(&stored(dir.path(), "low", "Lowlife Sub. Español +", "YUNGBLUD")).unwrap();
        let row = &lib.admin_list().unwrap()[0];
        assert_eq!(row.lyric_lines, 1);
        let found = issues(&row.song, row.lyric_lines, false);
        assert!(found.contains(&Issue::NoisyTitle) && found.contains(&Issue::NoAiSeparation) && found.contains(&Issue::NoCover));
        let edit = SongEdit {
            title: "Lowlife".into(),
            artist: "YUNGBLUD".into(),
            album: Some("weird!".into()),
            year: Some(2020),
            genre: None,
            style: Some("rap-rock".into()),
        };
        assert!(lib.update_meta("low", &edit).unwrap());
        let s = lib.song("low").unwrap().unwrap().song;
        assert_eq!((s.title.as_str(), s.album.as_deref(), s.year), ("Lowlife", Some("weird!"), Some(2020)));
        assert_eq!((s.style.as_deref(), s.genre.as_deref()), (Some("rap-rock"), Some("rock")), "el tema sale del género");
        assert_eq!(lib.search("weird", 5).unwrap().len(), 1, "se busca también por disco");
        assert!(!issues(&s, 1, true).contains(&Issue::NoisyTitle));
        assert!(lib.delete("low").unwrap().is_some());
        assert!(lib.song("low").unwrap().is_none());
        assert!(!lib.update_meta("low", &edit).unwrap());
    }

    #[test]
    fn voices_and_parts_are_saved() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        lib.save_song(&stored(dir.path(), "e", "Ella y Yo", "Aventura")).unwrap();
        assert!(lib.parts("e").unwrap().is_empty());
        lib.set_voices("e", &["Romeo".into(), "Don Omar".into()], &[0, 1, -1]).unwrap();
        assert_eq!(lib.parts("e").unwrap(), vec![0, 1, -1]);
        assert_eq!(lib.song("e").unwrap().unwrap().song.voices, ["Romeo", "Don Omar"]);
        assert!(lib.admin_list().unwrap()[0].has_parts);
    }

    #[test]
    fn genres_come_by_default_and_can_be_added() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        assert!(lib.genre_defs().unwrap().len() >= 50, "de fábrica");
        let mut g = taki_core::genre::GenreDef {
            id: "rock-andino".into(),
            name: "Rock andino".into(),
            theme: "andina".into(),
            keywords: vec!["rock andino".into()],
            builtin: false,
        };
        lib.save_genre(&g).unwrap();
        lib.save_song(&stored(dir.path(), "s1", "Canción", "Banda")).unwrap();
        lib.set_style("s1", Some("rock-andino"), Some("andina")).unwrap();
        // Cambiar el tema del género cambia el de sus canciones.
        g.theme = "rock".into();
        lib.save_genre(&g).unwrap();
        assert_eq!(lib.song("s1").unwrap().unwrap().song.genre.as_deref(), Some("rock"));
        assert!(!lib.delete_genre("pop").unwrap(), "los de fábrica no se borran");
        assert!(lib.delete_genre("rock-andino").unwrap());
        assert_eq!(lib.song("s1").unwrap().unwrap().song.style, None);
    }

    #[test]
    fn lyrics_review_counts_only_for_the_lyrics_it_reviewed() {
        use crate::review::{fingerprint, Review, Verdict};
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        let s = stored(dir.path(), "abc", "Una", "Alguien");
        lib.save_song(&s).unwrap();
        let row = |lib: &Library| lib.admin_list().unwrap().remove(0);
        assert_eq!(row(&lib).review, None);

        // Whisper: va 23 s tarde.
        let fp = fingerprint(&s.lyrics, 0);
        let shifted =
            Review { verdict: Verdict::Shifted, matched: 0.97, shift_ms: Some(23_000), on_time: Some(0.0), first_bad_ms: Some(1000) };
        lib.save_lyrics_review("abc", &fp, &shifted, "whisper").unwrap();
        let r = row(&lib);
        assert_eq!(r.lyrics_fp, fp);
        assert_eq!(r.review.as_ref().map(|x| &x.review), Some(&shifted));
        assert_eq!(row_issues(&r, true, false)[0], Issue::LyricsShifted);
        // Una revisión vigente manda sobre la sospecha por la duración.
        assert!(!row_issues(&r, true, true).contains(&Issue::LyricsOtherVersion));

        // Se corrió la letra: la revisión ya no vale (vuelve a estar pendiente).
        lib.set_lyrics_offset("abc", 23_000).unwrap();
        let r = row(&lib);
        assert!(!r.review.as_ref().unwrap().current(&r.lyrics_fp));
        assert!(!row_issues(&r, true, false).contains(&Issue::LyricsShifted));
        assert_eq!(lib.lyrics_review("abc").unwrap().unwrap().by, "whisper");

        // «Está bien» a mano para la letra de hoy: sin problemas de letra.
        let ok = Review { verdict: Verdict::Ok, matched: 0.97, shift_ms: None, on_time: None, first_bad_ms: None };
        lib.save_lyrics_review("abc", &fingerprint(&s.lyrics, 23_000), &ok, "user").unwrap();
        let r = row(&lib);
        assert!(r.review.as_ref().unwrap().current(&r.lyrics_fp));
        assert!(!row_issues(&r, true, true).iter().any(|i| matches!(i, Issue::LyricsOtherVersion | Issue::LyricsShifted)));

        // «Volver a revisarla»: se olvida la revisión y queda pendiente.
        assert!(lib.forget_lyrics_review("abc").unwrap());
        assert_eq!(row(&lib).review, None);
        assert!(!lib.forget_lyrics_review("abc").unwrap());
        lib.save_lyrics_review("abc", &fingerprint(&s.lyrics, 23_000), &ok, "user").unwrap();

        // Al borrar la canción se va su revisión.
        lib.delete("abc").unwrap();
        assert_eq!(lib.lyrics_review("abc").unwrap(), None);
    }

    #[test]
    fn only_lyrics_problems_put_the_lyrics_in_doubt() {
        use crate::review::{fingerprint, Review, Verdict};
        use taki_core::model::ReportReason;
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        let s = stored(dir.path(), "abc", "Una", "Alguien");
        lib.save_song(&s).unwrap();
        let doubt = |lib: &Library| {
            let r = lib.admin_row("abc").unwrap().unwrap();
            r.reported_lyrics() || row_issues(&r, true, false).iter().any(|i| i.is_lyrics())
        };
        assert!(lib.admin_row("otra").unwrap().is_none());
        // Sin género ni portada, pero la letra está bien: se puede cantar ya.
        assert!(!doubt(&lib));
        // «El audio está mal» no es de la letra.
        lib.report_song("abc", ReportReason::Audio, "Ana", &fingerprint(&s.lyrics, 0)).unwrap();
        assert!(!doubt(&lib));
        // «Whisper no entendió» tampoco: no hay cómo saber si está mal.
        let unclear = Review { verdict: Verdict::Unclear, matched: 0.1, shift_ms: None, on_time: None, first_bad_ms: None };
        lib.save_lyrics_review("abc", &fingerprint(&s.lyrics, 0), &unclear, "whisper").unwrap();
        assert!(!doubt(&lib));
        // De otra canción, o que alguien dice que no calza: por revisar.
        let wrong = Review { verdict: Verdict::Wrong, ..unclear };
        lib.save_lyrics_review("abc", &fingerprint(&s.lyrics, 0), &wrong, "whisper").unwrap();
        assert!(doubt(&lib));
        lib.forget_lyrics_review("abc").unwrap();
        lib.report_song("abc", ReportReason::LyricsOff, "Ana", &fingerprint(&s.lyrics, 0)).unwrap();
        assert!(doubt(&lib));
    }

    #[test]
    fn a_reported_song_stays_to_review_until_its_fixed() {
        use crate::review::fingerprint;
        use taki_core::model::ReportReason;
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        let s = stored(dir.path(), "abc", "Una", "Alguien");
        lib.save_song(&s).unwrap();
        let row = |lib: &Library| lib.admin_list().unwrap().remove(0);
        assert_eq!(row(&lib).report, None);

        // Ana dice en la noche que la letra no calza: va primero en lo que hay que revisar.
        lib.report_song("abc", ReportReason::LyricsOff, "Ana", &fingerprint(&s.lyrics, 0)).unwrap();
        let r = row(&lib);
        assert_eq!(r.report.as_ref().map(|x| (x.reason, x.by.as_str())), Some((ReportReason::LyricsOff, "Ana")));
        assert_eq!(row_issues(&r, true, false)[0], Issue::Reported);

        // Se corrió la letra: lo informado de la letra se da por arreglado.
        lib.set_lyrics_offset("abc", 1_500).unwrap();
        assert!(!row_issues(&row(&lib), true, false).contains(&Issue::Reported));

        // Lo del audio no depende de la letra: sigue hasta que alguien dice «Ya está bien».
        lib.report_song("abc", ReportReason::Audio, "Leo", "otra-huella").unwrap();
        assert_eq!(row_issues(&row(&lib), true, false)[0], Issue::Reported);
        assert!(lib.forget_report("abc").unwrap());
        assert!(!row_issues(&row(&lib), true, false).contains(&Issue::Reported));
        assert!(!lib.forget_report("abc").unwrap());

        // Al borrar la canción se va lo informado.
        lib.report_song("abc", ReportReason::Other, "Ana", "x").unwrap();
        lib.delete("abc").unwrap();
        assert_eq!(lib.song_report("abc").unwrap(), None);
    }

    #[test]
    fn lyrics_offset_starts_unknown_and_is_saved() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::in_memory().unwrap();
        lib.save_song(&stored(dir.path(), "abc", "Una", "Alguien")).unwrap();
        assert_eq!(lib.lyrics_offset("abc").unwrap(), None);
        lib.set_lyrics_offset("abc", -500).unwrap();
        assert_eq!(lib.lyrics_offset("abc").unwrap(), Some(-500));
        lib.reset_lyrics_offset("abc").unwrap();
        assert_eq!(lib.lyrics_offset("abc").unwrap(), None);
        assert_eq!(lib.song_ids().unwrap(), vec!["abc".to_string()]);
        assert_eq!(lib.lyrics_offset("no-existe").unwrap(), None);
    }

    #[test]
    fn migrates_a_v1_database() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("v1.db");
        {
            let c = Connection::open(&db).unwrap();
            c.execute_batch(
                "CREATE TABLE songs (id TEXT PRIMARY KEY, title TEXT NOT NULL, artist TEXT NOT NULL, search TEXT NOT NULL,
                   duration_s INTEGER NOT NULL, audio_path TEXT NOT NULL, instrumental_path TEXT, lyrics_json TEXT NOT NULL,
                   synced INTEGER NOT NULL, added_at TEXT NOT NULL, play_count INTEGER NOT NULL DEFAULT 0, last_played TEXT);
                 CREATE TABLE players (key TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, gender TEXT NOT NULL,
                   times INTEGER NOT NULL DEFAULT 1, last_seen TEXT NOT NULL);
                 INSERT INTO songs VALUES ('v1','Lamento Boliviano','Enanitos Verdes','x',200,'/a.wav',NULL,'[]',0,'2026',3,NULL);
                 PRAGMA user_version=1;",
            )
            .unwrap();
        }
        let lib = Library::open(&db).unwrap();
        assert_eq!(lib.find_same("Enanitos Verdes", "Lamento Boliviano", "zz").unwrap().unwrap().plays, 3);
    }
}
