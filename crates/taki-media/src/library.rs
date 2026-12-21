//! Biblioteca local en SQLite: canciones ya preparadas (para no bajarlas
//! otra vez y poder buscarlas) y jugadores frecuentes (autocompletar).

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use taki_core::protocol::LibraryMatch;
use taki_core::{Gender, LyricLine, Song};

/// Versión del esquema. Subirla y agregar el paso en `init` al cambiarlo.
const SCHEMA_VERSION: i64 = 3;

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
    pub gender: Gender,
    pub times: u32,
    /// Canciones cantadas en total.
    pub songs: u32,
    /// Mejor puntaje de voz (0–10 000).
    pub best_voice: Option<u32>,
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
const SONG_COLS: &str = "id,title,artist,duration_s,lyrics_json!='[]',synced,instrumental_path IS NOT NULL,genre,genre_label,year";

fn row_song(r: &rusqlite::Row) -> rusqlite::Result<Song> {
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
        conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn save_song(&self, s: &StoredSong) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,instrumental_path,lyrics_json,synced,added_at,genre,genre_label,year,song_key)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)
             ON CONFLICT(id) DO UPDATE SET title=?2, artist=?3, search=?4, duration_s=?5, audio_path=?6,
               instrumental_path=?7, lyrics_json=?8, synced=?9, genre=?11, genre_label=?12, year=?13, song_key=?14",
            params![
                s.song.id,
                s.song.title,
                s.song.artist,
                fold(&format!("{} {}", s.song.title, s.song.artist)),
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
            ],
        )?;
        Ok(())
    }

    /// Cuánto se mueve la letra de esa canción (ms). `None`: todavía no se calculó.
    pub fn lyrics_offset(&self, id: &str) -> anyhow::Result<Option<i64>> {
        Ok(self.c().query_row("SELECT lyrics_offset_ms FROM songs WHERE id=?1", [id], |r| r.get::<_, Option<i64>>(0)).optional()?.flatten())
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
                Ok((row_song(r)?, r.get::<_, String>(10)?, r.get::<_, Option<String>>(11)?, r.get::<_, String>(12)?))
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

    fn songs_where(&self, filter: &str, args: &[&dyn rusqlite::ToSql], order: &str, limit: usize) -> anyhow::Result<Vec<ListedSong>> {
        let sql = format!("SELECT {SONG_COLS},play_count,best_score,best_by FROM songs {filter} ORDER BY {order} LIMIT {limit}");
        let c = self.c();
        let mut st = c.prepare(&sql)?;
        let rows =
            st.query_map(args, |r| Ok(ListedSong { song: row_song(r)?, plays: r.get(10)?, best_score: r.get(11)?, best_by: r.get(12)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Busca por nombre o artista (sin tildes ni mayúsculas). Vacío = las más cantadas.
    pub fn search(&self, q: &str, limit: usize) -> anyhow::Result<Vec<ListedSong>> {
        let words: Vec<String> = fold(q).split_whitespace().map(|w| format!("%{w}%")).collect();
        let filter = if words.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", (1..=words.len()).map(|i| format!("search LIKE ?{i}")).collect::<Vec<_>>().join(" AND "))
        };
        let args: Vec<&dyn rusqlite::ToSql> = words.iter().map(|w| w as &dyn rusqlite::ToSql).collect();
        self.songs_where(&filter, &args, "play_count DESC, added_at DESC", limit)
    }

    /// Canciones de un tema de género (`None`: las que no tienen tema).
    pub fn by_genre(&self, genre: Option<&str>, limit: usize) -> anyhow::Result<Vec<ListedSong>> {
        match genre {
            Some(g) => self.songs_where("WHERE genre=?1", &[&g], "play_count DESC, title", limit),
            None => self.songs_where("WHERE genre IS NULL", &[], "added_at DESC", limit),
        }
    }

    /// Todas, para filtrar por categorías de la noche (décadas, géneros).
    pub fn all_songs(&self) -> anyhow::Result<Vec<ListedSong>> {
        self.songs_where("", &[], "play_count DESC, added_at DESC", 10_000)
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

    pub fn remember_player(&self, name: &str, color: &str, gender: Gender) -> anyhow::Result<()> {
        let g = match gender {
            Gender::F => "f",
            Gender::M => "m",
        };
        self.c().execute(
            "INSERT INTO players (key,name,color,gender,last_seen) VALUES (?1,?2,?3,?4,?5)
             ON CONFLICT(key) DO UPDATE SET name=?2, color=?3, gender=?4, times=times+1, last_seen=?5",
            params![fold(name), name.trim(), color, g, chrono::Local::now().to_rfc3339()],
        )?;
        Ok(())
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
            "SELECT name,color,gender,times,songs,NULLIF(best_voice,0) FROM players WHERE key LIKE ?1
             ORDER BY times DESC, last_seen DESC LIMIT ?2",
        )?;
        let rows = st.query_map(params![format!("{}%", fold(prefix)), limit as i64], |r| {
            Ok(KnownPlayer {
                name: r.get(0)?,
                color: r.get(1)?,
                gender: if r.get::<_, String>(2)? == "m" { Gender::M } else { Gender::F },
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
            },
            audio,
            instrumental: None,
            lyrics: vec![LyricLine { t_ms: 1000, text: "hola".into() }],
        }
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
        lib.remember_player("Ána", "#FF4FA3", Gender::F).unwrap();
        lib.remember_player("ana", "#3FD8FF", Gender::F).unwrap();
        lib.remember_player("Diego", "#C6FF4A", Gender::M).unwrap();
        let p = lib.players("an", 5).unwrap();
        assert_eq!(
            p,
            vec![KnownPlayer { name: "ana".into(), color: "#3FD8FF".into(), gender: Gender::F, times: 2, songs: 0, best_voice: None }]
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
