//! Lo que la IA arma para la trivia: el título en emojis, una línea contada
//! raro y los datos curiosos de Wikipedia (cada uno con la frase exacta que lo
//! respalda, revisada por Taki). Todo queda guardado para revisarlo en el admin.

use crate::ai::Ai;
use crate::library::Library;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use taki_core::ai::{self as rules, AiTask};
use taki_core::trivia::{FactRef, Retold};
use taki_core::LyricLine;

fn now() -> String {
    chrono::Local::now().to_rfc3339()
}

/// Lo que la IA armó para cada canción.
#[derive(Debug, Clone, Default)]
pub struct SongAi {
    pub emojis: Option<String>,
    /// Títulos que la IA eligió como parecidos a esos emojis (opciones falsas).
    pub emoji_lookalikes: Vec<String>,
    pub retold: Option<Retold>,
    pub facts: Vec<FactRef>,
}

/// Un dato curioso para el admin.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactItem {
    pub id: i64,
    pub song_id: String,
    /// Dato del artista (no de una canción): `song` va vacío.
    pub artist_fact: bool,
    pub song: String,
    pub artist: String,
    pub year: Option<u16>,
    pub cover: Option<String>,
    pub text: String,
    pub falso: String,
    /// La pregunta corta (vacía en los datos de antes, que salen como «¿verdadero o falso?»).
    pub question: String,
    pub answer: String,
    pub wrong: Vec<String>,
    pub pre: String,
    pub hit: String,
    pub post: String,
    pub page: String,
    pub url: String,
    pub section: Option<String>,
    /// `pending`, `ok` o `no`.
    pub status: String,
    pub edited: bool,
    pub request_id: Option<i64>,
    pub model: Option<String>,
    pub cost: Option<f64>,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct FactCounts {
    pub pending: usize,
    pub ok: usize,
    pub no: usize,
}

/// Lo que se puede cambiar de un dato.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct FactPatch {
    pub status: Option<String>,
    pub text: Option<String>,
    pub falso: Option<String>,
    pub question: Option<String>,
    pub answer: Option<String>,
    pub wrong: Option<Vec<String>>,
}

/// Las opciones falsas se guardan una por línea.
fn wrong_lines(wrong: &[String]) -> String {
    wrong.iter().map(|w| w.trim().replace('\n', " ")).filter(|w| !w.is_empty()).collect::<Vec<_>>().join("\n")
}

fn quiz_of(question: String, answer: String, wrong: &str) -> Option<taki_core::trivia::FactQuiz> {
    let wrong: Vec<String> = wrong.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect();
    (!question.trim().is_empty() && !answer.trim().is_empty() && wrong.len() >= 3).then_some(taki_core::trivia::FactQuiz {
        question,
        answer,
        wrong,
    })
}

/// Lo que tiene una canción para la trivia.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongTrivia {
    pub questions: usize,
    pub facts: usize,
    /// Datos por revisar.
    pub pending: usize,
    pub emoji: bool,
    pub retold: bool,
}

/// La clave con que se guardan los datos de un artista.
pub fn artist_key(name: &str) -> String {
    format!("artist:{}", fold(name))
}

/// Cuántas canciones tienen ya cada cosa (para el admin).
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCoverage {
    pub songs: usize,
    pub artists: usize,
    pub artists_looked_up: usize,
    pub emojis: usize,
    pub retold: usize,
    pub looked_up: usize,
    pub with_facts: usize,
}

impl Library {
    /// Lo que la IA armó, por canción (sin los datos descartados).
    pub fn trivia_ai(&self) -> anyhow::Result<HashMap<String, SongAi>> {
        let c = self.c();
        let mut out: HashMap<String, SongAi> = HashMap::new();
        let mut st = c.prepare("SELECT song_id, kind, text, extra FROM trivia_ai WHERE text IS NOT NULL")?;
        let rows = st.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?))
        })?;
        for row in rows {
            let (song, kind, text, extra) = row?;
            let e = out.entry(song).or_default();
            match kind.as_str() {
                "emoji" => {
                    e.emojis = Some(text);
                    e.emoji_lookalikes =
                        extra.unwrap_or_default().lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect();
                }
                "retold" => e.retold = Some(Retold { line: extra.unwrap_or_default(), text }),
                _ => {}
            }
        }
        let mut st = c.prepare(
            "SELECT id, song_id, text, falso, status, question, answer, wrong FROM trivia_facts WHERE status != 'no' ORDER BY id",
        )?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(1)?,
                FactRef {
                    id: r.get(0)?,
                    text: r.get(2)?,
                    falso: r.get(3)?,
                    approved: r.get::<_, String>(4)? == "ok",
                    quiz: quiz_of(r.get(5)?, r.get(6)?, &r.get::<_, String>(7)?),
                },
            ))
        })?;
        for row in rows {
            let (song, f) = row?;
            out.entry(song).or_default().facts.push(f);
        }
        Ok(out)
    }

    /// Anota lo que armó la IA (o que ya se intentó, con `text` vacío).
    pub fn trivia_ai_set(
        &self,
        song_id: &str,
        kind: &str,
        text: Option<&str>,
        extra: Option<&str>,
        request_id: Option<i64>,
    ) -> anyhow::Result<()> {
        self.c().execute(
            "INSERT INTO trivia_ai (song_id,kind,text,extra,request_id,at) VALUES (?1,?2,?3,?4,?5,?6)
             ON CONFLICT(song_id,kind) DO UPDATE SET text=?3, extra=?4, request_id=?5, at=?6",
            params![song_id, kind, text, extra, request_id, now()],
        )?;
        Ok(())
    }

    /// Canciones a las que todavía no se les intentó `kind` (`emoji`, `retold`, `wiki`).
    /// Canciones a las que todavía les falta `kind`. Las que fallaron hace menos
    /// de una hora descansan, para no repetir la misma consulta en cada vuelta.
    pub fn trivia_ai_missing(&self, kind: &str) -> anyhow::Result<Vec<String>> {
        let task = if kind == "wiki" { "facts" } else { "trivia" };
        let since = (chrono::Local::now() - chrono::Duration::hours(1)).to_rfc3339();
        let c = self.c();
        let mut st = c.prepare(
            "SELECT id FROM songs WHERE id NOT IN (SELECT song_id FROM trivia_ai WHERE kind=?1)
               AND id NOT IN (SELECT song_id FROM ai_requests WHERE task=?2 AND ok=0 AND at > ?3 AND song_id IS NOT NULL)
             ORDER BY play_count DESC, added_at",
        )?;
        let ids = st.query_map(params![kind, task, since], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        Ok(ids)
    }

    pub fn trivia_ai_coverage(&self) -> anyhow::Result<AiCoverage> {
        // Antes de tomar la base: `artists_all` también la toma.
        let artists = self.artists_all()?.len();
        let c = self.c();
        let n = |sql: &str| -> rusqlite::Result<usize> { c.query_row(sql, [], |r| r.get::<_, i64>(0)).map(|v| v as usize) };
        Ok(AiCoverage {
            songs: n("SELECT COUNT(*) FROM songs")?,
            emojis: n("SELECT COUNT(*) FROM trivia_ai WHERE kind='emoji' AND text IS NOT NULL")?,
            retold: n("SELECT COUNT(*) FROM trivia_ai WHERE kind='retold' AND text IS NOT NULL")?,
            looked_up: n("SELECT COUNT(*) FROM trivia_ai WHERE kind='wiki' AND song_id NOT LIKE 'artist:%'")?,
            artists,
            artists_looked_up: n("SELECT COUNT(*) FROM trivia_ai WHERE kind='wiki' AND song_id LIKE 'artist:%'")?,
            with_facts: n("SELECT COUNT(DISTINCT song_id) FROM trivia_facts WHERE status != 'no' AND song_id NOT LIKE 'artist:%'")?,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn fact_add(
        &self,
        song_id: &str,
        artist: Option<&str>,
        text: &str,
        falso: &str,
        quiz: Option<&taki_core::trivia::FactQuiz>,
        quote: (&str, &str, &str),
        page: &str,
        url: &str,
        section: Option<&str>,
        request_id: Option<i64>,
        model: &str,
    ) -> anyhow::Result<i64> {
        let c = self.c();
        c.execute(
            "INSERT INTO trivia_facts (song_id,text,falso,quote_pre,quote_hit,quote_post,page,url,section,request_id,model,created_at,artist,
                                       question,answer,wrong)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)",
            params![
                song_id,
                text,
                falso,
                quote.0,
                quote.1,
                quote.2,
                page,
                url,
                section,
                request_id,
                model,
                now(),
                artist,
                quiz.map(|q| q.question.as_str()).unwrap_or(""),
                quiz.map(|q| q.answer.as_str()).unwrap_or(""),
                quiz.map(|q| wrong_lines(&q.wrong)).unwrap_or_default(),
            ],
        )?;
        Ok(c.last_insert_rowid())
    }

    /// Los datos de una pestaña (o solo uno, con `id`), por páginas. Con
    /// `song`, solo los de esa canción (o de ese artista: `artist:<nombre>`).
    #[allow(clippy::too_many_arguments)]
    pub fn facts_list(
        &self,
        status: &str,
        q: &str,
        id: Option<i64>,
        song: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> anyhow::Result<(Vec<FactItem>, usize, FactCounts)> {
        let c = self.c();
        let mut counts = FactCounts::default();
        let mut st = c.prepare("SELECT status, COUNT(*) FROM trivia_facts WHERE (?1 IS NULL OR song_id = ?1) GROUP BY status")?;
        for r in st.query_map([song], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as usize)))? {
            let (s, n) = r?;
            match s.as_str() {
                "ok" => counts.ok = n,
                "no" => counts.no = n,
                _ => counts.pending += n,
            }
        }
        let like = format!("%{}%", q.trim().to_lowercase());
        // Con `id`, solo ese (en la pestaña que esté).
        let w = |n: u8, m: u8| {
            format!(
                "((?{n} IS NULL AND f.status = ?1 AND (?{m} IS NULL OR f.song_id = ?{m})
                   AND (?2 = '%%' OR lower(COALESCE(s.title,'') || ' ' || COALESCE(s.artist, f.artist, '')) LIKE ?2)) OR f.id = ?{n})"
            )
        };
        let total: i64 = c.query_row(
            &format!("SELECT COUNT(*) FROM trivia_facts f LEFT JOIN songs s ON s.id=f.song_id WHERE {}", w(3, 4)),
            params![status, like, id, song],
            |r| r.get(0),
        )?;
        let mut st = c.prepare(&format!(
            "SELECT f.id,f.song_id,COALESCE(s.title,''),COALESCE(s.artist,f.artist,''),s.year,s.cover,f.text,f.falso,f.quote_pre,f.quote_hit,
                    f.quote_post,f.page,f.url,f.section,f.status,f.edited,f.request_id,f.model,r.cost,f.created_at,
                    f.question,f.answer,f.wrong
             FROM trivia_facts f LEFT JOIN songs s ON s.id=f.song_id LEFT JOIN ai_requests r ON r.id=f.request_id
             WHERE {} ORDER BY f.id DESC LIMIT ?3 OFFSET ?4",
            w(5, 6)
        ))?;
        let items = st
            .query_map(params![status, like, limit as i64, offset as i64, id, song], |r| {
                let song_id: String = r.get(1)?;
                Ok(FactItem {
                    id: r.get(0)?,
                    artist_fact: song_id.starts_with("artist:"),
                    song_id,
                    song: r.get(2)?,
                    artist: r.get(3)?,
                    year: r.get(4)?,
                    cover: r.get(5)?,
                    text: r.get(6)?,
                    falso: r.get(7)?,
                    question: r.get(20)?,
                    answer: r.get(21)?,
                    wrong: r.get::<_, String>(22)?.lines().map(String::from).collect(),
                    pre: r.get(8)?,
                    hit: r.get(9)?,
                    post: r.get(10)?,
                    page: r.get(11)?,
                    url: r.get(12)?,
                    section: r.get(13)?,
                    status: r.get(14)?,
                    edited: r.get(15)?,
                    request_id: r.get(16)?,
                    model: r.get(17)?,
                    cost: r.get(18)?,
                    created_at: r.get(19)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok((items, total as usize, counts))
    }

    /// Los artistas de la biblioteca: (clave `artist:<nombre>`, nombre, canciones).
    pub fn artists_all(&self) -> anyhow::Result<Vec<(String, String, usize)>> {
        let c = self.c();
        let mut st = c.prepare("SELECT artist, COUNT(*) FROM songs GROUP BY artist ORDER BY SUM(play_count) DESC, COUNT(*) DESC")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as usize)))?;
        let mut out: Vec<(String, String, usize)> = vec![];
        for r in rows {
            let (name, n) = r?;
            let key = artist_key(&name);
            if let Some(e) = out.iter_mut().find(|e| e.0 == key) {
                e.2 += n;
            } else {
                out.push((key, name, n));
            }
        }
        Ok(out)
    }

    /// Artistas sin buscar en Wikipedia todavía (los que fallaron hace poco descansan).
    pub fn artists_missing(&self) -> anyhow::Result<Vec<(String, String)>> {
        let since = (chrono::Local::now() - chrono::Duration::hours(1)).to_rfc3339();
        let c = self.c();
        let done: std::collections::HashSet<String> = c
            .prepare(
                "SELECT song_id FROM trivia_ai WHERE kind='wiki' AND song_id LIKE 'artist:%'
                 UNION SELECT song_id FROM ai_requests WHERE task='facts' AND ok=0 AND at > ?1 AND song_id LIKE 'artist:%'",
            )?
            .query_map([since], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        drop(c);
        Ok(self.artists_all()?.into_iter().filter(|a| !done.contains(&a.0)).map(|a| (a.0, a.1)).collect())
    }

    /// Lo que tiene cada canción para la trivia (para la lista del admin).
    pub fn trivia_per_song(&self) -> anyhow::Result<HashMap<String, SongTrivia>> {
        let c = self.c();
        let mut out: HashMap<String, SongTrivia> = HashMap::new();
        let mut st = c.prepare("SELECT song_id, COUNT(*) FROM trivia_questions WHERE disabled=0 GROUP BY song_id")?;
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
            let (id, n) = r?;
            out.entry(id).or_default().questions = n as usize;
        }
        let mut st = c.prepare(
            "SELECT song_id, SUM(status != 'no'), SUM(status = 'pending') FROM trivia_facts WHERE song_id NOT LIKE 'artist:%' GROUP BY song_id",
        )?;
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))? {
            let (id, n, p) = r?;
            let e = out.entry(id).or_default();
            e.facts = n as usize;
            e.pending = p as usize;
        }
        let mut st = c.prepare("SELECT song_id, kind FROM trivia_ai WHERE text IS NOT NULL AND kind IN ('emoji','retold')")?;
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (id, k) = r?;
            let e = out.entry(id).or_default();
            if k == "emoji" {
                e.emoji = true;
            } else {
                e.retold = true;
            }
        }
        Ok(out)
    }

    /// «Letra contada raro» de todas las canciones que ya se intentaron: la línea
    /// que se le pasó a la IA (`None`: no había una buena) y si la contó. Para
    /// saber si la letra nueva todavía tiene esa línea.
    pub fn trivia_ai_retold_lines(&self) -> anyhow::Result<HashMap<String, (Option<String>, bool)>> {
        let c = self.c();
        let mut st = c.prepare("SELECT song_id, extra, text IS NOT NULL FROM trivia_ai WHERE kind='retold'")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, Option<String>>(1)?, r.get::<_, bool>(2)?))))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Para rehacer: borra lo que la IA armó de `kind` para esa canción (los datos
    /// sin aprobar y su pregunta, o los emojis o la letra contada y su pregunta).
    pub fn trivia_ai_forget(&self, song_id: &str, kind: &str) -> anyhow::Result<()> {
        let c = self.c();
        if kind == "wiki" {
            let ids: Vec<i64> = c
                .prepare("SELECT id FROM trivia_facts WHERE song_id=?1 AND status='pending' AND edited=0")?
                .query_map([song_id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            for id in ids {
                c.execute("DELETE FROM trivia_questions WHERE id=?1 AND edited=0", [taki_core::trivia::fact_id(id)])?;
                c.execute("DELETE FROM trivia_facts WHERE id=?1", [id])?;
            }
        } else {
            c.execute("DELETE FROM trivia_questions WHERE id=?1 AND edited=0", [format!("{kind}:{song_id}")])?;
        }
        c.execute("DELETE FROM trivia_ai WHERE song_id=?1 AND kind=?2", params![song_id, kind])?;
        Ok(())
    }

    pub fn fact_set(&self, id: i64, p: &FactPatch) -> anyhow::Result<bool> {
        let c = self.c();
        let mut n = 0;
        if let Some(s) = p.status.as_deref().filter(|s| ["pending", "ok", "no"].contains(s)) {
            n += c.execute("UPDATE trivia_facts SET status=?2 WHERE id=?1", params![id, s])?;
        }
        if let Some(t) = p.text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            n += c.execute("UPDATE trivia_facts SET text=?2, edited=1 WHERE id=?1", params![id, t])?;
        }
        if let Some(t) = p.falso.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            n += c.execute("UPDATE trivia_facts SET falso=?2, edited=1 WHERE id=?1", params![id, t])?;
        }
        // La pregunta se puede vaciar (vuelve a «¿verdadero o falso?»): se guarda tal cual.
        let quiz_edit = p.question.is_some() || p.answer.is_some() || p.wrong.is_some();
        if let Some(t) = p.question.as_deref() {
            n += c.execute("UPDATE trivia_facts SET question=?2, edited=1 WHERE id=?1", params![id, t.trim()])?;
        }
        if let Some(t) = p.answer.as_deref() {
            n += c.execute("UPDATE trivia_facts SET answer=?2, edited=1 WHERE id=?1", params![id, t.trim()])?;
        }
        if let Some(w) = p.wrong.as_deref() {
            n += c.execute("UPDATE trivia_facts SET wrong=?2, edited=1 WHERE id=?1", params![id, wrong_lines(w)])?;
        }
        // La pregunta del dato se vuelve a armar con el texto nuevo.
        if p.text.is_some() || p.falso.is_some() || quiz_edit || p.status.as_deref() == Some("no") {
            c.execute("DELETE FROM trivia_questions WHERE id=?1 AND edited=0", [taki_core::trivia::fact_id(id)])?;
        }
        Ok(n > 0)
    }

    /// Aprueba, descarta o devuelve a «Por revisar» varios datos de una vez. Devuelve
    /// cuántos cambiaron.
    pub fn facts_set_status(&self, ids: &[i64], status: &str) -> anyhow::Result<usize> {
        anyhow::ensure!(["pending", "ok", "no"].contains(&status), "estado desconocido: {status}");
        let mut c = self.c();
        let tx = c.transaction()?;
        let mut n = 0;
        for id in ids {
            n += tx.execute("UPDATE trivia_facts SET status=?2 WHERE id=?1 AND status != ?2", params![id, status])?;
            if status == "no" {
                tx.execute("DELETE FROM trivia_questions WHERE id=?1 AND edited=0", [taki_core::trivia::fact_id(*id)])?;
            }
        }
        tx.commit()?;
        Ok(n)
    }

    /// La consulta con la que la IA armó `kind` para esa canción: (id, modelo, costo).
    pub fn trivia_ai_request(&self, song_id: &str, kind: &str) -> anyhow::Result<Option<(i64, String, f64)>> {
        Ok(self
            .c()
            .query_row(
                "SELECT r.id, r.model, r.cost FROM trivia_ai a JOIN ai_requests r ON r.id=a.request_id WHERE a.song_id=?1 AND a.kind=?2",
                params![song_id, kind],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?)
    }

    pub fn fact_song(&self, id: i64) -> anyhow::Result<Option<String>> {
        Ok(self.c().query_row("SELECT song_id FROM trivia_facts WHERE id=?1", [id], |r| r.get(0)).optional()?)
    }
}

// ---------- Wikipedia ----------

/// El texto de un artículo de Wikipedia en español.
#[derive(Debug, Clone)]
pub struct WikiPage {
    pub title: String,
    pub url: String,
    pub text: String,
}

fn wiki_base() -> String {
    std::env::var("TAKI_WIKI_URL").unwrap_or_else(|_| "https://es.wikipedia.org".into())
}

/// Lo que se manda a la IA como máximo.
/// Cuánto texto va para los datos de un artista (≈ 650 tokens).
const MAX_SOURCE: usize = 2600;

/// Lo curioso del artículo, sin IA: las oraciones con años, récords, premios…
/// (ver `taki_core::extract`). Gasta una fracción de los tokens del texto entero.
fn trim_source(text: &str, about: &[&str], max: usize) -> String {
    taki_core::extract::pick_sentences(text, about, max)
}

/// Cuánto texto va por canción en una tanda de datos (≈ 450 tokens).
const SONG_SOURCE: usize = 1800;

/// Una canción para la IA.
#[derive(Debug, Clone)]
pub struct SongInfo {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub year: Option<u16>,
    pub lyrics: Vec<LyricLine>,
}

fn fold(s: &str) -> String {
    taki_core::genre::fold(s)
}

impl Ai {
    fn http(&self) -> reqwest::Client {
        reqwest::Client::builder().user_agent("Taki/0.2 (karaoke en casa)").timeout(Duration::from_secs(15)).build().unwrap_or_default()
    }

    async fn wiki_search(&self, q: &str) -> anyhow::Result<Vec<String>> {
        #[derive(Deserialize)]
        struct R {
            query: Q,
        }
        #[derive(Deserialize)]
        struct Q {
            search: Vec<Hit>,
        }
        #[derive(Deserialize)]
        struct Hit {
            title: String,
        }
        let r: R = self
            .http()
            .get(format!("{}/w/api.php", wiki_base()))
            .query(&[("action", "query"), ("list", "search"), ("srsearch", q), ("srlimit", "6"), ("format", "json")])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(r.query.search.into_iter().map(|h| h.title).collect())
    }

    async fn wiki_text(&self, title: &str) -> anyhow::Result<Option<WikiPage>> {
        let v: serde_json::Value = self
            .http()
            .get(format!("{}/w/api.php", wiki_base()))
            .query(&[
                ("action", "query"),
                ("prop", "extracts"),
                ("explaintext", "1"),
                ("exsectionformat", "wiki"),
                ("redirects", "1"),
                ("titles", title),
                ("format", "json"),
            ])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let Some(page) = v["query"]["pages"].as_object().and_then(|p| p.values().next()) else { return Ok(None) };
        let Some(text) = page["extract"].as_str().filter(|t| t.len() > 200) else { return Ok(None) };
        let t = page["title"].as_str().unwrap_or(title).to_string();
        Ok(Some(WikiPage { url: format!("https://es.wikipedia.org/wiki/{}", t.replace(' ', "_")), title: t, text: text.to_string() }))
    }

    /// El artículo de la canción o, si no hay, el de su disco. Tiene que nombrar al artista.
    pub async fn wiki_for(&self, s: &SongInfo) -> anyhow::Result<Option<WikiPage>> {
        if self.is_fake() {
            return Ok(Some(fake_wiki(s)));
        }
        let artist = fold(&s.artist);
        let mentions = |p: &WikiPage| fold(&p.text).contains(&artist);
        let title = fold(&s.title);
        for t in self.wiki_search(&format!("{} {} canción", s.title, s.artist)).await? {
            if fold(&t).contains(&title) {
                if let Some(p) = self.wiki_text(&t).await?.filter(|p| mentions(p)) {
                    return Ok(Some(p));
                }
            }
        }
        if let Some(album) = s.album.as_deref().filter(|a| !taki_core::trivia::is_compilation(a)) {
            let a = fold(album);
            for t in self.wiki_search(&format!("{album} {} álbum", s.artist)).await? {
                if fold(&t).contains(&a) {
                    if let Some(p) = self.wiki_text(&t).await?.filter(|p| mentions(p)) {
                        return Ok(Some(p));
                    }
                }
            }
        }
        Ok(None)
    }

    /// Busca datos curiosos de la canción. Devuelve cuántos guardó. Si Groq pide
    /// esperar, devuelve ese error (`AiError` con `retry`) para que la cola espere.
    pub async fn gen_facts(&self, s: &SongInfo) -> anyhow::Result<usize> {
        self.gen_facts_batch(std::slice::from_ref(s)).await
    }

    /// Datos curiosos de varias canciones (hasta `FACTS_BATCH`) en una sola
    /// consulta. De cada artículo va solo lo curioso, elegido sin IA.
    pub async fn gen_facts_batch(&self, songs: &[SongInfo]) -> anyhow::Result<usize> {
        let mut ready: Vec<(&SongInfo, WikiPage, String)> = vec![];
        for s in songs {
            let page = match self.wiki_for(s).await {
                Ok(p) => p,
                // Las páginas ya bajadas no se marcan: vuelven en la próxima vuelta.
                Err(e) => return Err(self.hold_wiki(&e).into()),
            };
            let Some(page) = page else {
                self.library.trivia_ai_set(&s.id, "wiki", None, None, None)?;
                tracing::info!(song = %s.id, "Wikipedia no tiene la canción ni su disco");
                continue;
            };
            let about = [s.title.as_str(), s.artist.as_str(), s.album.as_deref().unwrap_or("")];
            let source = trim_source(&page.text, &about, SONG_SOURCE);
            ready.push((s, page, source));
        }
        if ready.is_empty() {
            return Ok(0);
        }
        let items: Vec<(&str, &str, &str)> = ready.iter().map(|(s, _, src)| (s.title.as_str(), s.artist.as_str(), src.as_str())).collect();
        let prompt = rules::facts_batch_prompt(&items);
        let owned: Vec<SongInfo> = ready.iter().map(|(s, _, _)| (*s).clone()).collect();
        let label = batch_label(&owned);
        let reply = match self.chat(AiTask::Facts, Some((&ready[0].0.id, &label)), &prompt).await {
            Ok(r) => r,
            Err(e) if e.retry => return Err(e.into()),
            Err(_) => return Ok(0),
        };
        let Some(all) = rules::parse_facts_batch(&reply.content, ready.len()) else {
            self.reject(
                reply.request_id,
                "La respuesta no era JSON",
                "El modelo no respondió en el formato pedido. No se guardó ningún dato.",
            );
            for (s, page, _) in &ready {
                self.library.trivia_ai_set(&s.id, "wiki", None, Some(&page.title), Some(reply.request_id))?;
            }
            return Ok(0);
        };
        let (mut saved, mut bad) = (0, 0);
        for ((s, page, source), raw) in ready.iter().zip(all) {
            let (ok, no) = self.save_facts(page, source, &raw, &s.id, None, &reply)?;
            saved += ok;
            bad += no;
            self.library.trivia_ai_set(&s.id, "wiki", Some(&page.title), Some(&page.url), Some(reply.request_id))?;
        }
        if saved == 0 && bad > 0 {
            self.reject(
                reply.request_id,
                "La cita no estaba en el texto",
                "La IA citó frases que no están en Wikipedia: no se guardó ningún dato.",
            );
        }
        tracing::info!(canciones = ready.len(), guardados = saved, sin_cita = bad, "IA: tanda de datos curiosos");
        Ok(saved)
    }

    /// Datos curiosos del artista, de su página de Wikipedia.
    pub async fn gen_artist_facts(&self, artist: &str) -> anyhow::Result<usize> {
        let key = artist_key(artist);
        let page = match self.wiki_artist(artist).await {
            Ok(p) => p,
            Err(e) => return Err(self.hold_wiki(&e).into()),
        };
        let Some(page) = page else {
            self.library.trivia_ai_set(&key, "wiki", None, None, None)?;
            tracing::info!(%artist, "Wikipedia no tiene al artista");
            return Ok(0);
        };
        let source = trim_source(&page.text, &[artist], MAX_SOURCE);
        let prompt = rules::artist_facts_prompt(artist, &source);
        self.facts_from(&page, &source, &prompt, &key, (&key, artist), Some(artist)).await
    }

    /// La página del artista: el título tiene que ser su nombre (con o sin aclaración).
    async fn wiki_artist(&self, artist: &str) -> anyhow::Result<Option<WikiPage>> {
        if self.is_fake() {
            return Ok(Some(fake_artist_wiki(artist)));
        }
        let a = fold(artist);
        for t in self.wiki_search(&format!("{artist} cantante OR banda OR grupo musical")).await? {
            let ft = fold(&t);
            if ft == a || ft.starts_with(&format!("{a} (")) {
                if let Some(p) = self.wiki_text(&t).await? {
                    return Ok(Some(p));
                }
            }
        }
        Ok(None)
    }

    /// Guarda los datos cuya cita está tal cual en el texto. Devuelve (guardados, sin cita).
    fn save_facts(
        &self,
        page: &WikiPage,
        source: &str,
        raw: &[rules::RawFact],
        key: &str,
        artist: Option<&str>,
        reply: &crate::ai::Reply,
    ) -> anyhow::Result<(usize, usize)> {
        let mut saved = 0;
        let mut bad = 0;
        for f in raw {
            let Some(range) = rules::find_quote(source, &f.cita) else {
                bad += 1;
                continue;
            };
            let (pre, hit, post) = rules::quote_context(source, range);
            let section = rules::section_at(source, range.0);
            let falso = if fold(&f.falso) == fold(&f.dato) { "" } else { f.falso.trim() };
            let quiz = rules::check_quiz(f);
            if quiz.is_none() && !f.pregunta.trim().is_empty() {
                tracing::info!(clave = %key, "la pregunta del dato no sirve (larga, sin opciones o regala la respuesta): queda sin pregunta");
            }
            self.library.fact_add(
                key,
                artist,
                f.dato.trim(),
                falso,
                quiz.as_ref(),
                (&pre, &hit, &post),
                &page.title,
                &page.url,
                section.as_deref(),
                Some(reply.request_id),
                &reply.model,
            )?;
            saved += 1;
        }
        Ok((saved, bad))
    }

    async fn facts_from(
        &self,
        page: &WikiPage,
        source: &str,
        prompt: &str,
        key: &str,
        who: (&str, &str),
        artist: Option<&str>,
    ) -> anyhow::Result<usize> {
        let reply = match self.chat(AiTask::Facts, Some(who), prompt).await {
            Ok(r) => r,
            Err(e) if e.retry => return Err(e.into()),
            Err(_) => return Ok(0),
        };
        let Some(raw) = rules::parse_facts(&reply.content) else {
            self.reject(
                reply.request_id,
                "La respuesta no era JSON",
                "El modelo no respondió en el formato pedido. No se guardó ningún dato.",
            );
            self.library.trivia_ai_set(key, "wiki", None, Some(&page.title), Some(reply.request_id))?;
            return Ok(0);
        };
        let (saved, bad) = self.save_facts(page, source, &raw, key, artist, &reply)?;
        if saved == 0 && bad > 0 {
            self.reject(
                reply.request_id,
                "La cita no estaba en el texto",
                "La IA citó frases que no están en Wikipedia: no se guardó ningún dato.",
            );
        }
        self.library.trivia_ai_set(key, "wiki", Some(&page.title), Some(&page.url), Some(reply.request_id))?;
        tracing::info!(clave = %key, guardados = saved, sin_cita = bad, "datos curiosos de Wikipedia");
        Ok(saved)
    }

    /// Títulos para que el modelo elija los parecidos: los de la tanda y otros
    /// de la biblioteca al azar (hasta 60).
    fn emoji_pool(&self, songs: &[SongInfo]) -> anyhow::Result<Vec<String>> {
        let others: Vec<String> = {
            let c = self.library.c();
            let mut st = c.prepare("SELECT title FROM songs ORDER BY random() LIMIT 80")?;
            let v = st.query_map([], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
            v
        };
        let mut seen = std::collections::HashSet::new();
        Ok(songs
            .iter()
            .map(|s| s.title.clone())
            .chain(others)
            .filter(|t| !t.trim().is_empty() && seen.insert(fold(t)))
            .take(60.max(songs.len()))
            .collect())
    }

    /// Emojis de unas canciones y letra contada de otras, en una sola consulta
    /// (Groq cuenta consultas por día). Una canción puede estar en las dos.
    /// Devuelve cuántas cosas quedaron. Si Groq pide esperar, ese error (con `retry`).
    pub async fn gen_trivia_batch(&self, emoji: &[SongInfo], retold: &[SongInfo]) -> anyhow::Result<usize> {
        // Las que no tienen una línea buena se marcan y no van a la IA.
        let mut lines: HashMap<&str, String> = HashMap::new();
        for s in retold {
            match retold_line(s) {
                Some(l) => {
                    lines.insert(&s.id, l);
                }
                None => self.library.trivia_ai_set(&s.id, "retold", None, None, None)?,
            }
        }
        // Una sola lista, sin repetir canciones, en el orden en que llegaron.
        let mut songs: Vec<&SongInfo> = vec![];
        for s in emoji.iter().chain(retold.iter().filter(|s| lines.contains_key(s.id.as_str()))) {
            if !songs.iter().any(|x| x.id == s.id) {
                songs.push(s);
            }
        }
        if songs.is_empty() {
            return Ok(0);
        }
        let wants_emoji = |s: &SongInfo| emoji.iter().any(|e| e.id == s.id);
        let list: Vec<rules::BatchSong> = songs
            .iter()
            .map(|s| rules::BatchSong {
                title: &s.title,
                artist: &s.artist,
                emojis: wants_emoji(s),
                line: lines.get(s.id.as_str()).map(String::as_str),
            })
            .collect();
        let pool = if emoji.is_empty() { vec![] } else { self.emoji_pool(emoji)? };
        let pool_ref: Vec<&str> = pool.iter().map(String::as_str).collect();
        let prompt = rules::trivia_batch_prompt(&list, &pool_ref);
        let owned: Vec<SongInfo> = songs.iter().map(|s| (*s).clone()).collect();
        let label = batch_label(&owned);
        let reply = match self.chat(AiTask::Trivia, Some((&songs[0].id, &label)), &prompt).await {
            Ok(r) => r,
            Err(e) if e.retry => return Err(e.into()),
            Err(_) => return Ok(0),
        };
        let titles: Vec<&str> = songs.iter().map(|s| s.title.as_str()).collect();
        let pairs: Vec<(&str, &str)> = list.iter().map(|b| (b.line.unwrap_or(""), b.title)).collect();
        let picks = rules::parse_emoji_batch(&reply.content, &titles, &pool_ref);
        let told = rules::parse_retold_batch(&reply.content, &pairs);
        if picks.is_none() && told.is_none() {
            self.reject(
                reply.request_id,
                "La respuesta no era la lista pedida",
                "El modelo no respondió en el formato pedido. Se descartó la tanda.",
            );
        }
        // Todo se marca como intentado: si no, la misma tanda saldría en cada vuelta.
        let picks = picks.unwrap_or_else(|| vec![None; songs.len()]);
        let told = told.unwrap_or_else(|| vec![None; songs.len()]);
        let (mut ok, mut asked) = (0, 0);
        for (i, s) in songs.iter().enumerate() {
            if list[i].emojis {
                asked += 1;
                match &picks[i] {
                    Some(p) => {
                        self.library.trivia_ai_set(
                            &s.id,
                            "emoji",
                            Some(&p.emojis),
                            Some(&p.lookalikes.join("\n")),
                            Some(reply.request_id),
                        )?;
                        ok += 1;
                    }
                    None => self.library.trivia_ai_set(&s.id, "emoji", None, None, Some(reply.request_id))?,
                }
            }
            if let Some(line) = list[i].line {
                asked += 1;
                let t = told[i].as_deref();
                if t.is_some() {
                    ok += 1;
                }
                self.library.trivia_ai_set(&s.id, "retold", t, Some(line), Some(reply.request_id))?;
            }
        }
        if ok == 0 {
            self.reject(reply.request_id, "Nada de la tanda sirvió", "Vinieron con letras, con palabras del título o en otro formato.");
        }
        tracing::info!(canciones = songs.len(), pedidas = asked, bien = ok, "IA: tanda de emojis y letra contada");
        Ok(ok)
    }

    /// El título en emojis de varias canciones en una sola consulta.
    pub async fn gen_emoji_batch(&self, songs: &[SongInfo]) -> anyhow::Result<usize> {
        self.gen_trivia_batch(songs, &[]).await
    }

    /// La letra contada raro de varias canciones en una sola consulta.
    pub async fn gen_retold_batch(&self, songs: &[SongInfo]) -> anyhow::Result<usize> {
        self.gen_trivia_batch(&[], songs).await
    }

    /// El título en emojis de una sola canción (una tanda de una).
    pub async fn gen_emoji(&self, s: &SongInfo) -> anyhow::Result<bool> {
        Ok(self.gen_emoji_batch(std::slice::from_ref(s)).await? > 0)
    }

    /// Una línea de la letra contada raro, de una sola canción (una tanda de una).
    pub async fn gen_retold(&self, s: &SongInfo) -> anyhow::Result<bool> {
        Ok(self.gen_retold_batch(std::slice::from_ref(s)).await? > 0)
    }
}

/// «Aquí y 19 más» (para la lista de consultas).
fn batch_label(songs: &[SongInfo]) -> String {
    match songs.len() {
        0 => String::new(),
        1 => songs[0].title.clone(),
        n => format!("{} y {} más", songs[0].title, n - 1),
    }
}

/// La línea para contar raro (la regla está en `taki_core::trivia::retold_line`).
pub fn retold_line(s: &SongInfo) -> Option<String> {
    taki_core::trivia::retold_line(&s.title, &s.lyrics)
}

fn fake_wiki(s: &SongInfo) -> WikiPage {
    let album = s
        .album
        .as_deref()
        .filter(|a| !taki_core::trivia::is_compilation(a))
        .map(|a| format!(", incluida en el álbum {a}"))
        .unwrap_or_default();
    let year = s.year.map(|y| format!(" y publicada en {y}")).unwrap_or_default();
    let text = format!(
        "«{t}» es una canción de {a}{album}{year}.\n\n== Historia ==\nLa canción fue escrita durante una gira y se convirtió en una de las más pedidas en los conciertos de {a}.\n\n== Recepción ==\nAlcanzó los primeros lugares de las listas en varios países de América Latina y sonó todo el verano en las radios.",
        t = s.title,
        a = s.artist
    );
    WikiPage { url: format!("https://es.wikipedia.org/wiki/{}", s.title.replace(' ', "_")), title: s.title.clone(), text }
}

fn fake_artist_wiki(artist: &str) -> WikiPage {
    let text = format!(
        "{a} es un artista latinoamericano conocido por sus canciones bailables.\n\n== Carrera ==\n{a} empezó a cantar en fiestas de barrio antes de cumplir quince años. Su primer concierto grande fue en un estadio lleno de familias que cantaron todas sus canciones.\n\n== Legado ==\nSus discos siguen sonando en las reuniones familiares de toda la región.",
        a = artist
    );
    WikiPage { url: format!("https://es.wikipedia.org/wiki/{}", artist.replace(' ', "_")), title: artist.to_string(), text }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lib() -> (tempfile::TempDir, std::sync::Arc<Library>) {
        let dir = tempfile::tempdir().unwrap();
        let l = std::sync::Arc::new(Library::open(&dir.path().join("t.db")).unwrap());
        (dir, l)
    }

    #[test]
    fn retold_line_skips_the_title_and_marks() {
        let line = |t: &str| LyricLine { t_ms: 0, text: t.into() };
        let s = SongInfo {
            id: "x".into(),
            title: "Me Rehúso".into(),
            artist: "Danny Ocean".into(),
            album: None,
            year: None,
            lyrics: vec![
                line("Me rehúso a darte un último beso"),
                line("♪ ♪ ♪"),
                line("Así que no te vayas de mi lado amor"),
                line("Así que no te vayas de mi lado amor"),
                line("Corto"),
            ],
        };
        assert_eq!(retold_line(&s).as_deref(), Some("Así que no te vayas de mi lado amor"));
    }

    #[tokio::test]
    async fn fake_ai_saves_facts_with_real_quotes_and_logs_cost() {
        std::env::set_var("TAKI_FAKE_AI", "1");
        let (_d, l) = lib();
        let ai = Ai::new(l.clone(), reqwest::Client::new());
        let s = SongInfo {
            id: "s1".into(),
            title: "Caminito".into(),
            artist: "Swing Original Monks".into(),
            album: Some("Vol. 1".into()),
            year: Some(2012),
            lyrics: vec![],
        };
        // Necesita la canción en la biblioteca para listar.
        l.c()
            .execute(
                "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,lyrics_json,synced,added_at)
             VALUES ('s1','Caminito','Swing Original Monks','caminito',200,'/x.m4a','[]',0,'2026-01-01')",
                [],
            )
            .unwrap();
        let n = ai.gen_facts(&s).await.unwrap();
        assert!(n > 0);
        let (items, total, counts) = l.facts_list("pending", "", None, None, 10, 0).unwrap();
        assert_eq!((total, counts.pending), (n, n));
        let f = &items[0];
        assert!(f.url.starts_with("https://es.wikipedia.org/wiki/"));
        assert!(!f.hit.is_empty() && f.cost.unwrap_or(0.0) > 0.0);
        // Cada dato llega con su pregunta corta y tres opciones falsas.
        assert!(f.question.ends_with('?') && !f.answer.is_empty() && f.wrong.len() == 3, "{f:?}");
        // Aprobar y ver que sale como dato aprobado.
        assert!(l.fact_set(f.id, &FactPatch { status: Some("ok".into()), ..Default::default() }).unwrap());
        let a = l.trivia_ai().unwrap();
        assert!(a["s1"].facts.iter().any(|x| x.id == f.id && x.approved && x.quiz.as_ref().is_some_and(|q| q.answer == f.answer)));
        // Corregir la pregunta a mano; vaciarla la vuelve «¿verdadero o falso?».
        let fix = FactPatch {
            question: Some("¿Qué toca la banda?".into()),
            answer: Some("Swing".into()),
            wrong: Some(vec!["Salsa".into(), " ".into(), "Rock".into(), "Cumbia".into()]),
            ..Default::default()
        };
        assert!(l.fact_set(f.id, &fix).unwrap());
        let q = l.trivia_ai().unwrap()["s1"].facts.iter().find(|x| x.id == f.id).unwrap().quiz.clone().unwrap();
        assert_eq!((q.question.as_str(), q.answer.as_str(), q.wrong.len()), ("¿Qué toca la banda?", "Swing", 3));
        l.fact_set(f.id, &FactPatch { question: Some(String::new()), ..Default::default() }).unwrap();
        assert!(l.trivia_ai().unwrap()["s1"].facts.iter().find(|x| x.id == f.id).unwrap().quiz.is_none());
        let (rows, _, totals) = ai.requests(&crate::ai::RequestFilter { limit: 10, ..Default::default() }).unwrap();
        assert_eq!(rows[0].task, "facts");
        assert!(totals.cost > 0.0);
        // Ya se buscó: no se vuelve a buscar.
        assert!(!l.trivia_ai_missing("wiki").unwrap().contains(&"s1".to_string()));
    }

    #[test]
    fn songs_whose_answer_was_not_read_are_searched_again() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        {
            let l = Library::open(&path).unwrap();
            let c = l.c();
            for (id, title) in [(1, "La respuesta no era JSON"), (2, "Se demoró demasiado")] {
                c.execute(
                    "INSERT INTO ai_requests (id,at,task,model,ok,err_title,prompt) VALUES (?1,'2026-12-01','facts','m',0,?2,'p')",
                    params![id, title],
                )
                .unwrap();
            }
            for (song, req) in [("s1", 1), ("s2", 2)] {
                c.execute("INSERT INTO trivia_ai (song_id,kind,text,request_id,at) VALUES (?1,'wiki',NULL,?2,'x')", params![song, req])
                    .unwrap();
            }
            c.pragma_update(None, "user_version", 14).unwrap();
        }
        let l = Library::open(&path).unwrap();
        let left: Vec<String> =
            l.c().prepare("SELECT song_id FROM trivia_ai").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        // Solo se olvida la que falló por el JSON; la otra no se toca.
        assert_eq!(left, ["s2"]);
    }

    #[test]
    fn several_facts_are_approved_or_dropped_at_once() {
        let (_d, l) = lib();
        let ids: Vec<i64> = (0..4)
            .map(|i| {
                l.fact_add("s1", None, &format!("Dato {i}"), "", None, ("", "cita", ""), "Página", "https://x", None, None, "m").unwrap()
            })
            .collect();
        assert_eq!(l.facts_set_status(&ids[..3], "ok").unwrap(), 3);
        // Los que ya estaban así no cuentan.
        assert_eq!(l.facts_set_status(&ids[..2], "ok").unwrap(), 0);
        assert_eq!(l.facts_set_status(&[ids[0], ids[3]], "no").unwrap(), 2);
        let (_, _, c) = l.facts_list("pending", "", None, None, 10, 0).unwrap();
        assert_eq!((c.pending, c.ok, c.no), (0, 2, 2));
        assert!(l.facts_set_status(&ids, "borrado").is_err());
    }

    #[tokio::test]
    async fn artist_facts_and_redo() {
        std::env::set_var("TAKI_FAKE_AI", "1");
        let (_d, l) = lib();
        let ai = Ai::new(l.clone(), reqwest::Client::new());
        l.c()
            .execute(
                "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,lyrics_json,synced,added_at)
             VALUES ('s1','Caminito','Majo Ríos','caminito',200,'/x.m4a','[]',0,'2026-01-01')",
                [],
            )
            .unwrap();
        let key = artist_key("Majo Rios");
        assert_eq!(l.artists_missing().unwrap(), vec![(key.clone(), "Majo Ríos".to_string())], "sin tilde es el mismo artista");
        let n = ai.gen_artist_facts("Majo Ríos").await.unwrap();
        assert!(n > 0);
        assert!(l.artists_missing().unwrap().is_empty(), "ya se buscó");
        // Salen en su pestaña, marcados como del artista, y no cuentan como de una canción.
        let (items, total, _) = l.facts_list("pending", "", None, Some(&key), 10, 0).unwrap();
        assert_eq!(total, n);
        assert!(items.iter().all(|f| f.artist_fact && f.song.is_empty() && f.artist == "Majo Ríos"));
        let (_, total, _) = l.facts_list("pending", "majo", None, None, 10, 0).unwrap();
        assert_eq!(total, n, "la búsqueda encuentra al artista");
        assert_eq!(l.trivia_ai().unwrap()[&key].facts.len(), n);
        assert_eq!(l.trivia_per_song().unwrap().get("s1").map(|t| t.facts).unwrap_or(0), 0);
        assert_eq!(l.trivia_ai_coverage().unwrap().artists_looked_up, 1);
        // Rehacer: se borran los que no están aprobados y se puede volver a buscar.
        let keep = items[0].id;
        l.fact_set(keep, &FactPatch { status: Some("ok".into()), ..Default::default() }).unwrap();
        l.trivia_ai_forget(&key, "wiki").unwrap();
        let (left, _, _) = l.facts_list("ok", "", None, Some(&key), 10, 0).unwrap();
        assert_eq!(left.iter().map(|f| f.id).collect::<Vec<_>>(), vec![keep], "el aprobado se queda");
        assert_eq!(l.facts_list("pending", "", None, Some(&key), 10, 0).unwrap().1, 0);
        assert_eq!(l.artists_missing().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_batch_of_emojis_is_one_request_with_lookalike_options() {
        std::env::set_var("TAKI_FAKE_AI", "1");
        let (_d, l) = lib();
        let ai = Ai::new(l.clone(), reqwest::Client::new());
        let titles = ["Aquí", "Luna de Neón", "Ella y Yo", "Corazón Partío", "Bidi Bidi Bom Bom"];
        for (i, t) in titles.iter().enumerate() {
            l.c()
                .execute(
                    "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,lyrics_json,synced,added_at)
                     VALUES (?1,?2,'Artista','x',200,'/x.m4a','[]',0,'2026-01-01')",
                    params![format!("s{i}"), t],
                )
                .unwrap();
        }
        let songs: Vec<SongInfo> = titles[..3]
            .iter()
            .enumerate()
            .map(|(i, t)| SongInfo {
                id: format!("s{i}"),
                title: t.to_string(),
                artist: "Artista".into(),
                album: None,
                year: None,
                lyrics: vec![],
            })
            .collect();
        assert_eq!(ai.gen_emoji_batch(&songs).await.unwrap(), 3);
        // Una sola consulta para las tres.
        let (rows, n, _) = ai.requests(&crate::ai::RequestFilter { limit: 10, ..Default::default() }).unwrap();
        assert_eq!(n, 1);
        assert_eq!(rows[0].task, "trivia");
        let saved = l.trivia_ai().unwrap();
        for (i, t) in titles[..3].iter().enumerate() {
            let a = &saved[&format!("s{i}")];
            assert!(a.emojis.is_some());
            // Parecidas: de la biblioteca, nunca la suya.
            assert!(!a.emoji_lookalikes.is_empty() && a.emoji_lookalikes.len() <= 3, "{:?}", a.emoji_lookalikes);
            assert!(a.emoji_lookalikes.iter().all(|x| x != t && titles.contains(&x.as_str())));
        }
        // Ya no faltan: no vuelven a la tanda.
        let missing = l.trivia_ai_missing("emoji").unwrap();
        assert!(!missing.contains(&"s0".to_string()) && missing.contains(&"s4".to_string()));
    }

    #[tokio::test]
    async fn emojis_retold_and_facts_share_requests() {
        std::env::set_var("TAKI_FAKE_AI", "1");
        let (_d, l) = lib();
        let ai = Ai::new(l.clone(), reqwest::Client::new());
        let line = |t: &str| LyricLine { t_ms: 0, text: t.into() };
        let songs: Vec<SongInfo> = ["Aquí", "Luna de Neón", "Ella y Yo"]
            .iter()
            .enumerate()
            .map(|(i, t)| {
                l.c()
                    .execute(
                        "INSERT INTO songs (id,title,artist,search,duration_s,audio_path,lyrics_json,synced,added_at)
                         VALUES (?1,?2,'Artista','x',200,'/x.m4a','[]',0,'2026-01-01')",
                        params![format!("s{i}"), t],
                    )
                    .unwrap();
                SongInfo {
                    id: format!("s{i}"),
                    title: t.to_string(),
                    artist: "Artista".into(),
                    album: Some("Disco".into()),
                    year: None,
                    lyrics: vec![line("Camino solo bajo la lluvia gris")],
                }
            })
            .collect();
        // Emojis de las tres y letra contada de dos: una sola consulta.
        assert_eq!(ai.gen_trivia_batch(&songs, &songs[1..]).await.unwrap(), 5);
        let saved = l.trivia_ai().unwrap();
        assert!(saved["s0"].emojis.is_some() && saved["s0"].retold.is_none());
        assert!(saved["s1"].emojis.is_some() && saved["s1"].retold.is_some());
        // Datos de las tres: otra consulta, cada uno con su cita de su propio texto.
        assert!(ai.gen_facts_batch(&songs).await.unwrap() >= 3);
        let (rows, n, _) = ai.requests(&crate::ai::RequestFilter { limit: 10, ..Default::default() }).unwrap();
        assert_eq!(n, 2, "{:?}", rows.iter().map(|r| &r.task).collect::<Vec<_>>());
        let (facts, _, _) = l.facts_list("pending", "", None, None, 20, 0).unwrap();
        for i in 0..3 {
            assert!(facts.iter().any(|f| f.song_id == format!("s{i}")), "faltan datos de s{i}");
        }
    }

    #[tokio::test]
    async fn when_wikipedia_fails_the_whole_queue_waits() {
        let (_d, l) = lib();
        let ai = Ai::new(l, reqwest::Client::new());
        assert!(ai.waiting().is_none());
        let e = ai.hold_wiki(&anyhow::anyhow!("sin internet"));
        assert!(e.retry, "la cola deja el trabajo donde estaba");
        let (until, daily) = ai.waiting().expect("espera");
        assert!(!daily);
        let secs = (until - chrono::Local::now()).num_seconds();
        assert!((110..=120).contains(&secs), "sin internet espera 2 min: {secs}");
        let r = ai.rate();
        assert!(r.wiki && r.wait_until.is_some(), "el admin ve que fue Wikipedia");
    }

    #[tokio::test]
    async fn the_cap_stops_the_ai() {
        std::env::set_var("TAKI_FAKE_AI", "1");
        let (_d, l) = lib();
        let ai = Ai::new(l, reqwest::Client::new());
        let mut s = ai.settings();
        s.cap = 0.0;
        ai.save_settings(&s).unwrap();
        assert!(ai.ready(AiTask::Trivia).is_err());
        let e = ai.chat(AiTask::Trivia, None, "hola").await.unwrap_err();
        assert_eq!(e.title, "No se llamó a la IA");
        // No se anota nada: no se gastó.
        let (_, n, _) = ai.requests(&crate::ai::RequestFilter { limit: 10, ..Default::default() }).unwrap();
        assert_eq!(n, 0);
    }
}
