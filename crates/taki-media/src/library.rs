//! Biblioteca local en SQLite: canciones ya preparadas (para no bajarlas
//! otra vez y poder buscarlas) y jugadores frecuentes (autocompletar).

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use taki_core::{Gender, LyricLine, Song};

/// Versión del esquema. Subirla y agregar el paso en `migrate` al cambiarlo.
const SCHEMA_VERSION: i64 = 1;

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
}

pub struct Library {
    conn: Mutex<Connection>,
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
        conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn save_song(&self, s: &StoredSong) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,instrumental_path,lyrics_json,synced,added_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
             ON CONFLICT(id) DO UPDATE SET title=?2, artist=?3, search=?4, duration_s=?5, audio_path=?6,
               instrumental_path=?7, lyrics_json=?8, synced=?9",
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
            ],
        )?;
        Ok(())
    }

    /// La canción si ya está bajada y el archivo sigue existiendo.
    pub fn song(&self, id: &str) -> anyhow::Result<Option<StoredSong>> {
        let row = self
            .c()
            .query_row(
                "SELECT id,title,artist,duration_s,audio_path,instrumental_path,lyrics_json,synced FROM songs WHERE id=?1",
                [id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, u32>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, Option<String>>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, bool>(7)?,
                    ))
                },
            )
            .optional()?;
        let Some((id, title, artist, dur, audio, instr, lyr, synced)) = row else { return Ok(None) };
        let audio = PathBuf::from(audio);
        if !audio.is_file() {
            tracing::warn!(target: "taki_media::library", id, "el audio guardado ya no existe; se bajará de nuevo");
            return Ok(None);
        }
        let lyrics: Vec<LyricLine> = serde_json::from_str(&lyr).unwrap_or_default();
        let instrumental = instr.map(PathBuf::from).filter(|p| p.is_file());
        Ok(Some(StoredSong {
            song: Song {
                id,
                title,
                artist,
                duration_s: dur,
                has_lyrics: !lyrics.is_empty(),
                synced_lyrics: synced,
                has_instrumental: instrumental.is_some(),
            },
            audio,
            instrumental,
            lyrics,
        }))
    }

    /// Busca por nombre o artista (sin tildes ni mayúsculas). Vacío = las más cantadas.
    pub fn search(&self, q: &str, limit: usize) -> anyhow::Result<Vec<Song>> {
        let words: Vec<String> = fold(q).split_whitespace().map(|w| format!("%{w}%")).collect();
        let mut sql = "SELECT id,title,artist,duration_s,lyrics_json!='[]',synced,instrumental_path IS NOT NULL FROM songs".to_string();
        if !words.is_empty() {
            sql += " WHERE ";
            sql += &(1..=words.len()).map(|i| format!("search LIKE ?{i}")).collect::<Vec<_>>().join(" AND ");
        }
        sql += &format!(" ORDER BY play_count DESC, added_at DESC LIMIT {limit}");
        let c = self.c();
        let mut st = c.prepare(&sql)?;
        let rows = st.query_map(rusqlite::params_from_iter(words.iter()), |r| {
            Ok(Song {
                id: r.get(0)?,
                title: r.get(1)?,
                artist: r.get(2)?,
                duration_s: r.get(3)?,
                has_lyrics: r.get(4)?,
                synced_lyrics: r.get(5)?,
                has_instrumental: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn mark_played(&self, id: &str) -> anyhow::Result<()> {
        self.c().execute(
            "UPDATE songs SET play_count=play_count+1, last_played=?2 WHERE id=?1",
            params![id, chrono::Local::now().to_rfc3339()],
        )?;
        Ok(())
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

    /// Jugadores que ya vinieron antes, para autocompletar el nombre.
    pub fn players(&self, prefix: &str, limit: usize) -> anyhow::Result<Vec<KnownPlayer>> {
        let c = self.c();
        let mut st =
            c.prepare("SELECT name,color,gender,times FROM players WHERE key LIKE ?1 ORDER BY times DESC, last_seen DESC LIMIT ?2")?;
        let rows = st.query_map(params![format!("{}%", fold(prefix)), limit as i64], |r| {
            Ok(KnownPlayer {
                name: r.get(0)?,
                color: r.get(1)?,
                gender: if r.get::<_, String>(2)? == "m" { Gender::M } else { Gender::F },
                times: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn count_songs(&self) -> anyhow::Result<u64> {
        Ok(self.c().query_row("SELECT COUNT(*) FROM songs", [], |r| r.get(0))?)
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
        assert_eq!(lib.search("cancion", 10).unwrap()[0].id, "b2");
        assert_eq!(lib.search("juanes camisa", 10).unwrap().len(), 1);
        assert!(lib.search("nada", 10).unwrap().is_empty());
        lib.mark_played("a1").unwrap();
        assert_eq!(lib.search("", 10).unwrap()[0].id, "a1");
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
        assert_eq!(p, vec![KnownPlayer { name: "ana".into(), color: "#3FD8FF".into(), gender: Gender::F, times: 2 }]);
        assert_eq!(lib.players("", 5).unwrap().len(), 2);
    }
}
