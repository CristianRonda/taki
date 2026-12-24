//! Banco de preguntas de la trivia: las preguntas guardadas, cuántas veces
//! salieron y cómo les fue, y qué tipo de pregunta tuvo cada canción en las
//! últimas partidas (para no repetir).

use crate::library::{row_song, Library, SONG_COLS};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use taki_core::trivia::{Question, QuestionKind};
use taki_core::{LyricLine, Song};

pub(crate) const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS trivia_questions (
        id TEXT PRIMARY KEY,
        song_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        body_json TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'plantilla',
        variant INTEGER NOT NULL DEFAULT 0,
        edited INTEGER NOT NULL DEFAULT 0,
        disabled INTEGER NOT NULL DEFAULT 0,
        asked INTEGER NOT NULL DEFAULT 0,
        last_asked TEXT,
        teams_total INTEGER NOT NULL DEFAULT 0,
        teams_right INTEGER NOT NULL DEFAULT 0,
        year_off_sum INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS trivia_questions_song ON trivia_questions(song_id);
     CREATE TABLE IF NOT EXISTS trivia_games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        filter TEXT NOT NULL,
        questions INTEGER NOT NULL
     );
     CREATE TABLE IF NOT EXISTS trivia_asked (
        game_id INTEGER NOT NULL,
        question_id TEXT NOT NULL,
        song_id TEXT NOT NULL,
        kind TEXT NOT NULL
     );";

/// Una canción con todo lo que hace falta para armar preguntas.
#[derive(Debug, Clone)]
pub struct FactRow {
    pub song: Song,
    pub audio: PathBuf,
    /// Con el desfase ya aplicado.
    pub lyrics: Vec<LyricLine>,
    pub plays: u32,
    pub best_score: Option<u32>,
}

/// Lo que se sabe de una pregunta guardada.
#[derive(Debug, Clone)]
pub struct BankMeta {
    pub song_id: String,
    pub kind: QuestionKind,
    pub variant: u32,
    pub asked: u32,
    pub disabled: bool,
    pub edited: bool,
}

/// Una fila de la lista del administrador.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BankRow {
    pub id: String,
    pub kind: QuestionKind,
    pub source: String,
    pub question: Question,
    pub edited: bool,
    pub disabled: bool,
    pub asked: u32,
    pub teams_total: u32,
    pub teams_right: u32,
    pub year_off_sum: u32,
    pub created_at: String,
    pub last_asked: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BankCounts {
    pub fresh: u32,
    pub used: u32,
    pub dropped: u32,
}

/// Qué preguntas mostrar en el administrador.
#[derive(Debug, Clone, Default)]
pub struct BankQuery {
    /// `fresh`, `used` o `dropped`.
    pub status: String,
    pub kind: Option<QuestionKind>,
    /// Solo estas canciones (filtro por década).
    pub songs: Option<HashSet<String>>,
    pub text: String,
    pub limit: usize,
    pub offset: usize,
}

fn now() -> String {
    chrono::Local::now().to_rfc3339()
}

impl Library {
    /// Todas las canciones con su letra (para armar preguntas).
    pub fn trivia_facts(&self) -> anyhow::Result<Vec<FactRow>> {
        let c = self.c();
        let mut st = c.prepare(&format!(
            "SELECT {SONG_COLS},audio_path,lyrics_json,COALESCE(lyrics_offset_ms,0),play_count,best_score FROM songs ORDER BY added_at"
        ))?;
        let rows = st.query_map([], |r| {
            let offset: i64 = r.get(16)?;
            let lyrics: Vec<LyricLine> = serde_json::from_str::<Vec<LyricLine>>(&r.get::<_, String>(15)?)
                .unwrap_or_default()
                .into_iter()
                .map(|l| LyricLine { t_ms: (l.t_ms as i64 + offset).max(0) as u64, text: l.text })
                .collect();
            Ok(FactRow {
                song: row_song(r)?,
                audio: PathBuf::from(r.get::<_, String>(14)?),
                lyrics,
                plays: r.get(17)?,
                best_score: r.get(18)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn trivia_meta(&self) -> anyhow::Result<HashMap<String, BankMeta>> {
        let c = self.c();
        let mut st = c.prepare("SELECT id,song_id,kind,variant,asked,disabled,edited FROM trivia_questions")?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, u32>(3)?,
                r.get::<_, u32>(4)?,
                r.get::<_, bool>(5)?,
                r.get::<_, bool>(6)?,
            ))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (id, song_id, kind, variant, asked, disabled, edited) = row?;
            let Some(kind) = QuestionKind::parse(&kind) else { continue };
            out.insert(id, BankMeta { song_id, kind, variant, asked, disabled, edited });
        }
        Ok(out)
    }

    /// Las preguntas guardadas de un tipo, con lo que se sabe de cada una.
    pub fn trivia_of_kind(&self, kind: QuestionKind) -> anyhow::Result<Vec<(String, BankMeta, Question)>> {
        let c = self.c();
        let mut st =
            c.prepare("SELECT id,song_id,variant,asked,disabled,edited,body_json FROM trivia_questions WHERE kind=?1 ORDER BY id")?;
        let rows = st.query_map([kind.as_str()], |r| {
            Ok((
                r.get::<_, String>(0)?,
                BankMeta { song_id: r.get(1)?, kind, variant: r.get(2)?, asked: r.get(3)?, disabled: r.get(4)?, edited: r.get(5)? },
                r.get::<_, String>(6)?,
            ))
        })?;
        let mut out = vec![];
        for row in rows {
            let (id, meta, body) = row?;
            if let Ok(q) = serde_json::from_str::<Question>(&body) {
                out.push((id, meta, q));
            }
        }
        Ok(out)
    }

    /// Borra una pregunta que ya no se puede armar (las editadas a mano se quedan).
    pub fn trivia_drop(&self, id: &str) -> anyhow::Result<bool> {
        Ok(self.c().execute("DELETE FROM trivia_questions WHERE id=?1 AND edited=0", [id])? > 0)
    }

    /// Guarda preguntas nuevas (las que ya están no se tocan).
    pub fn trivia_add(&self, qs: &[(String, Question)]) -> anyhow::Result<usize> {
        let mut c = self.c();
        let tx = c.transaction()?;
        let mut n = 0;
        let at = now();
        for (song_id, q) in qs {
            n += tx.execute(
                "INSERT OR IGNORE INTO trivia_questions (id,song_id,kind,body_json,created_at) VALUES (?1,?2,?3,?4,?5)",
                params![q.id, song_id, q.kind.as_str(), serde_json::to_string(q)?, at],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }

    /// Vuelve a armar una pregunta que ya salió (otras opciones u otra línea):
    /// cuenta como nueva.
    pub fn trivia_renew(&self, q: &Question, variant: u32) -> anyhow::Result<()> {
        self.c().execute(
            "UPDATE trivia_questions SET body_json=?2, variant=?3, asked=0, teams_total=0, teams_right=0, year_off_sum=0, created_at=?4
             WHERE id=?1 AND edited=0",
            params![q.id, serde_json::to_string(q)?, variant, now()],
        )?;
        Ok(())
    }

    pub fn trivia_question(&self, id: &str) -> anyhow::Result<Option<Question>> {
        let body: Option<String> =
            self.c().query_row("SELECT body_json FROM trivia_questions WHERE id=?1", [id], |r| r.get(0)).optional()?;
        Ok(body.and_then(|b| serde_json::from_str(&b).ok()))
    }

    /// (canción, tipo) que salieron en las últimas `games` partidas.
    pub fn trivia_recent(&self, games: usize) -> anyhow::Result<HashSet<(String, String)>> {
        let c = self.c();
        let mut st =
            c.prepare("SELECT song_id,kind FROM trivia_asked WHERE game_id IN (SELECT id FROM trivia_games ORDER BY id DESC LIMIT ?1)")?;
        let rows = st.query_map([games as i64], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Una partida nueva con sus preguntas. Devuelve el id de la partida.
    pub fn trivia_record_game(&self, filter: &str, qs: &[(String, String, QuestionKind)]) -> anyhow::Result<i64> {
        let mut c = self.c();
        let tx = c.transaction()?;
        let at = now();
        tx.execute("INSERT INTO trivia_games (at,filter,questions) VALUES (?1,?2,?3)", params![at, filter, qs.len() as i64])?;
        let game = tx.last_insert_rowid();
        for (id, song, kind) in qs {
            tx.execute(
                "INSERT INTO trivia_asked (game_id,question_id,song_id,kind) VALUES (?1,?2,?3,?4)",
                params![game, id, song, kind.as_str()],
            )?;
            tx.execute("UPDATE trivia_questions SET asked=asked+1, last_asked=?2 WHERE id=?1", params![id, at])?;
        }
        tx.commit()?;
        Ok(game)
    }

    /// Cómo les fue a los equipos en una pregunta.
    pub fn trivia_record_result(&self, id: &str, teams: u32, right: u32, year_off: u32) -> anyhow::Result<()> {
        self.c().execute(
            "UPDATE trivia_questions SET teams_total=teams_total+?2, teams_right=teams_right+?3, year_off_sum=year_off_sum+?4 WHERE id=?1",
            params![id, teams, right, year_off],
        )?;
        Ok(())
    }

    // ---------- administrador ----------

    fn bank_where(q: &BankQuery) -> (String, Vec<String>) {
        let mut w = vec![match q.status.as_str() {
            "used" => "disabled=0 AND asked>0",
            "dropped" => "disabled=1",
            _ => "disabled=0 AND asked=0",
        }
        .to_string()];
        let mut args: Vec<String> = vec![];
        if let Some(k) = q.kind {
            args.push(k.as_str().into());
            w.push(format!("kind=?{}", args.len()));
        }
        if !q.text.trim().is_empty() {
            args.push(format!("%{}%", crate::library::fold(q.text.trim())));
            w.push(format!("song_id IN (SELECT id FROM songs WHERE search LIKE ?{})", args.len()));
        }
        if let Some(songs) = &q.songs {
            let list: Vec<String> = songs.iter().map(|s| format!("'{}'", s.replace('\'', "''"))).collect();
            w.push(format!("song_id IN ({})", list.join(",")));
        }
        (w.join(" AND "), args)
    }

    pub fn trivia_list(&self, q: &BankQuery) -> anyhow::Result<(Vec<BankRow>, u32)> {
        let (w, args) = Self::bank_where(q);
        let c = self.c();
        let total: u32 =
            c.query_row(&format!("SELECT COUNT(*) FROM trivia_questions WHERE {w}"), rusqlite::params_from_iter(args.iter()), |r| {
                r.get(0)
            })?;
        let mut st = c.prepare(&format!(
            "SELECT id,kind,source,body_json,edited,disabled,asked,teams_total,teams_right,year_off_sum,created_at,last_asked
             FROM trivia_questions WHERE {w} ORDER BY COALESCE(last_asked,created_at) DESC, id LIMIT {} OFFSET {}",
            q.limit.clamp(1, 100),
            q.offset
        ))?;
        let rows = st.query_map(rusqlite::params_from_iter(args.iter()), |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, bool>(4)?,
                r.get::<_, bool>(5)?,
                r.get::<_, u32>(6)?,
                r.get::<_, u32>(7)?,
                r.get::<_, u32>(8)?,
                r.get::<_, u32>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, Option<String>>(11)?,
            ))
        })?;
        let mut out = vec![];
        for row in rows {
            let (id, kind, source, body, edited, disabled, asked, teams_total, teams_right, year_off_sum, created_at, last_asked) = row?;
            let (Some(kind), Ok(question)) = (QuestionKind::parse(&kind), serde_json::from_str::<Question>(&body)) else { continue };
            out.push(BankRow {
                id,
                kind,
                source,
                question,
                edited,
                disabled,
                asked,
                teams_total,
                teams_right,
                year_off_sum,
                created_at,
                last_asked,
            });
        }
        Ok((out, total))
    }

    pub fn trivia_counts(&self, q: &BankQuery) -> anyhow::Result<BankCounts> {
        let mut out = BankCounts::default();
        for (status, slot) in [("fresh", &mut out.fresh), ("used", &mut out.used), ("dropped", &mut out.dropped)] {
            let (w, args) = Self::bank_where(&BankQuery { status: status.into(), ..q.clone() });
            *slot = self.c().query_row(
                &format!("SELECT COUNT(*) FROM trivia_questions WHERE {w}"),
                rusqlite::params_from_iter(args.iter()),
                |r| r.get(0),
            )?;
        }
        Ok(out)
    }

    /// Descartar (no vuelve a salir) o volver a usar.
    pub fn trivia_set_disabled(&self, id: &str, disabled: bool) -> anyhow::Result<bool> {
        Ok(self.c().execute("UPDATE trivia_questions SET disabled=?2 WHERE id=?1", params![id, disabled])? > 0)
    }

    /// Corrección a mano: ya no se vuelve a armar sola.
    pub fn trivia_edit(&self, q: &Question) -> anyhow::Result<bool> {
        Ok(self.c().execute("UPDATE trivia_questions SET body_json=?2, edited=1 WHERE id=?1", params![q.id, serde_json::to_string(q)?])?
            > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use taki_core::trivia::Clip;

    fn q(id: &str, kind: QuestionKind) -> Question {
        Question {
            id: id.into(),
            kind,
            prompt: "¿Quién la canta?".into(),
            line: None,
            options: vec!["A".into(), "B".into(), "C".into(), "D".into()],
            answer: Some(1),
            bed: None,
            clip: Some(Clip {
                song_id: "s1".into(),
                track: taki_core::trivia::Track::Original,
                start_ms: 0,
                end_ms: None,
                url: String::new(),
            }),
            after: None,
            picture: None,
            song: None,
            playing: None,
            fact: None,
        }
    }

    #[test]
    fn bank_keeps_questions_and_remembers_games() {
        let lib = Library::in_memory().unwrap();
        let added =
            lib.trivia_add(&[("s1".into(), q("intro:s1", QuestionKind::Intro)), ("s2".into(), q("year:s2", QuestionKind::Year))]).unwrap();
        assert_eq!(added, 2);
        assert_eq!(lib.trivia_add(&[("s1".into(), q("intro:s1", QuestionKind::Intro))]).unwrap(), 0, "no se duplica");
        let all = BankQuery { status: "fresh".into(), limit: 10, ..Default::default() };
        assert_eq!(lib.trivia_counts(&all).unwrap().fresh, 2);
        lib.trivia_record_game("all", &[("intro:s1".into(), "s1".into(), QuestionKind::Intro)]).unwrap();
        lib.trivia_record_result("intro:s1", 3, 2, 0).unwrap();
        let c = lib.trivia_counts(&all).unwrap();
        assert_eq!((c.fresh, c.used), (1, 1));
        let recent = lib.trivia_recent(5).unwrap();
        assert!(recent.contains(&("s1".to_string(), "intro".to_string())));
        let (rows, total) = lib.trivia_list(&BankQuery { status: "used".into(), limit: 10, ..Default::default() }).unwrap();
        assert_eq!(total, 1);
        assert_eq!((rows[0].teams_total, rows[0].teams_right), (3, 2));
        // Volver a armarla la deja como nueva.
        lib.trivia_renew(&q("intro:s1", QuestionKind::Intro), 1).unwrap();
        assert_eq!(lib.trivia_meta().unwrap()["intro:s1"].asked, 0);
        // Descartar.
        assert!(lib.trivia_set_disabled("year:s2", true).unwrap());
        assert_eq!(lib.trivia_counts(&all).unwrap().dropped, 1);
        // Editada: no se vuelve a armar sola.
        let mut e = q("intro:s1", QuestionKind::Intro);
        e.prompt = "¿Quién canta esto?".into();
        lib.trivia_edit(&e).unwrap();
        lib.trivia_renew(&q("intro:s1", QuestionKind::Intro), 2).unwrap();
        assert_eq!(lib.trivia_question("intro:s1").unwrap().unwrap().prompt, "¿Quién canta esto?");
    }
}
