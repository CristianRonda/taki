//! Lo que acompaña a cada canción en un paquete `.taki`, además de sus
//! archivos: las preguntas de la trivia, los datos curiosos, lo que ya
//! escribió la IA (emojis, letra contada, Wikipedia) y la revisión de la letra.
//!
//! Al importar todo se **mezcla** sin duplicar:
//! - Preguntas: por id (`tipo:canción…`). Si ya está, queda la tuya, salvo que
//!   la del paquete esté editada a mano y la tuya no.
//! - Datos curiosos: por texto (sin importar mayúsculas, tildes ni espacios).
//! - Textos de la IA: uno por canción y tipo; si ya lo tienes, queda el tuyo.
//! - Revisión de la letra: entra si no tienes una, o si la letra vino del paquete.
//!
//! Las estadísticas de juego (cuántas veces salió, cuántos acertaron) son de
//! cada casa y no viajan.

use crate::library::Library;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongExtras {
    #[serde(default)]
    pub questions: Vec<PackedQuestion>,
    #[serde(default)]
    pub facts: Vec<PackedFact>,
    #[serde(default)]
    pub ai: Vec<PackedAi>,
    #[serde(default)]
    pub review: Option<PackedReview>,
}

impl SongExtras {
    pub fn is_empty(&self) -> bool {
        self.questions.is_empty() && self.facts.is_empty() && self.ai.is_empty() && self.review.is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackedQuestion {
    pub id: String,
    pub kind: String,
    pub body_json: String,
    pub source: String,
    pub variant: i64,
    pub edited: bool,
    pub disabled: bool,
    /// Preguntas de un dato curioso (`fact:<n>`): el texto del dato, porque
    /// `<n>` es el número del dato en cada compu y al importar cambia.
    #[serde(default)]
    pub fact: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackedFact {
    pub text: String,
    pub falso: String,
    pub quote_pre: String,
    pub quote_hit: String,
    pub quote_post: String,
    pub page: String,
    pub url: String,
    pub section: Option<String>,
    pub status: String,
    pub edited: bool,
    pub model: Option<String>,
    pub artist: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackedAi {
    pub kind: String,
    pub text: Option<String>,
    pub extra: Option<String>,
    pub at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackedReview {
    pub fp: String,
    pub verdict: String,
    pub matched: f64,
    pub shift_ms: Option<i64>,
    pub on_time: Option<f64>,
    pub first_bad_ms: Option<i64>,
    pub by: String,
    pub at: String,
}

/// Cuánto entró de verdad al mezclar (lo repetido no cuenta).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtrasCount {
    pub questions: usize,
    pub facts: usize,
    pub ai: usize,
    pub reviews: usize,
}

impl std::ops::AddAssign for ExtrasCount {
    fn add_assign(&mut self, o: Self) {
        self.questions += o.questions;
        self.facts += o.facts;
        self.ai += o.ai;
        self.reviews += o.reviews;
    }
}

/// Para comparar datos curiosos: minúsculas, sin tildes ni signos, espacios simples.
fn fact_key(s: &str) -> String {
    let plain: String = s
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' => 'a',
            'é' | 'è' | 'ë' => 'e',
            'í' | 'ì' | 'ï' => 'i',
            'ó' | 'ò' | 'ö' => 'o',
            'ú' | 'ù' | 'ü' => 'u',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    plain.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl Library {
    /// Todo lo de la trivia y la revisión de una canción, para el paquete.
    pub fn song_extras(&self, id: &str) -> anyhow::Result<SongExtras> {
        let c = self.c();
        let questions = c
            .prepare(
                "SELECT q.id,q.kind,q.body_json,q.source,q.variant,q.edited,q.disabled,f.text FROM trivia_questions q
                 LEFT JOIN trivia_facts f ON q.id = 'fact:' || f.id
                 WHERE q.song_id=?1 ORDER BY q.id",
            )?
            .query_map([id], |r| {
                Ok(PackedQuestion {
                    id: r.get(0)?,
                    kind: r.get(1)?,
                    body_json: r.get(2)?,
                    source: r.get(3)?,
                    variant: r.get(4)?,
                    edited: r.get::<_, i64>(5)? != 0,
                    disabled: r.get::<_, i64>(6)? != 0,
                    fact: r.get(7)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        let facts = c
            .prepare(
                "SELECT text,falso,quote_pre,quote_hit,quote_post,page,url,section,status,edited,model,artist,created_at
                 FROM trivia_facts WHERE song_id=?1 AND status<>'rejected' ORDER BY id",
            )?
            .query_map([id], |r| {
                Ok(PackedFact {
                    text: r.get(0)?,
                    falso: r.get(1)?,
                    quote_pre: r.get(2)?,
                    quote_hit: r.get(3)?,
                    quote_post: r.get(4)?,
                    page: r.get(5)?,
                    url: r.get(6)?,
                    section: r.get(7)?,
                    status: r.get(8)?,
                    edited: r.get::<_, i64>(9)? != 0,
                    model: r.get(10)?,
                    artist: r.get(11)?,
                    created_at: r.get(12)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        let ai = c
            .prepare("SELECT kind,text,extra,at FROM trivia_ai WHERE song_id=?1 ORDER BY kind")?
            .query_map([id], |r| Ok(PackedAi { kind: r.get(0)?, text: r.get(1)?, extra: r.get(2)?, at: r.get(3)? }))?
            .collect::<Result<_, _>>()?;
        let review = c
            .query_row("SELECT fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at FROM lyrics_reviews WHERE id=?1", [id], |r| {
                Ok(PackedReview {
                    fp: r.get(0)?,
                    verdict: r.get(1)?,
                    matched: r.get(2)?,
                    shift_ms: r.get(3)?,
                    on_time: r.get(4)?,
                    first_bad_ms: r.get(5)?,
                    by: r.get(6)?,
                    at: r.get(7)?,
                })
            })
            .optional()?;
        Ok(SongExtras { questions, facts, ai, review })
    }

    /// Mezcla lo que trae el paquete con lo que ya hay, sin duplicar.
    /// `lyrics_from_package`: la letra de la canción vino del paquete (su
    /// revisión manda).
    pub fn merge_song_extras(&self, id: &str, x: &SongExtras, lyrics_from_package: bool) -> anyhow::Result<ExtrasCount> {
        let mut c = self.c();
        let tx = c.transaction()?;
        let mut n = ExtrasCount::default();
        let now = chrono::Local::now().to_rfc3339();

        let have: Vec<String> = tx
            .prepare("SELECT text FROM trivia_facts WHERE song_id=?1")?
            .query_map([id], |r| r.get::<_, String>(0))?
            .collect::<Result<_, _>>()?;
        let mut seen: std::collections::HashSet<String> = have.iter().map(|t| fact_key(t)).collect();
        for f in &x.facts {
            if f.text.trim().is_empty() || !seen.insert(fact_key(&f.text)) {
                continue;
            }
            tx.execute(
                "INSERT INTO trivia_facts (song_id,text,falso,quote_pre,quote_hit,quote_post,page,url,section,status,edited,model,artist,created_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
                params![
                    id,
                    f.text,
                    f.falso,
                    f.quote_pre,
                    f.quote_hit,
                    f.quote_post,
                    f.page,
                    f.url,
                    f.section,
                    f.status,
                    f.edited as i64,
                    f.model,
                    f.artist,
                    f.created_at
                ],
            )?;
            n.facts += 1;
        }

        // Los datos de esta canción ya mezclados: texto → su número en esta compu.
        let local_facts: std::collections::HashMap<String, i64> = tx
            .prepare("SELECT id,text FROM trivia_facts WHERE song_id=?1")?
            .query_map([id], |r| Ok((fact_key(&r.get::<_, String>(1)?), r.get::<_, i64>(0)?)))?
            .collect::<Result<_, _>>()?;
        for q in &x.questions {
            let mut q = q.clone();
            if q.id.starts_with("fact:") {
                // Las de datos se arman solas; solo viajan las editadas a mano.
                let Some(n) = q.fact.as_deref().and_then(|t| local_facts.get(&fact_key(t))) else { continue };
                if !q.edited {
                    continue;
                }
                q.id = format!("fact:{n}");
                let mut body: serde_json::Value = serde_json::from_str(&q.body_json)?;
                body["id"] = serde_json::Value::String(q.id.clone());
                q.body_json = body.to_string();
            } else if !q.id.contains(id) {
                // Una pregunta de otra canción no entra (el id siempre lleva la suya).
                continue;
            }
            let mine: Option<bool> =
                tx.query_row("SELECT edited FROM trivia_questions WHERE id=?1", [&q.id], |r| Ok(r.get::<_, i64>(0)? != 0)).optional()?;
            match mine {
                None => {
                    tx.execute(
                        "INSERT INTO trivia_questions (id,song_id,kind,body_json,source,variant,edited,disabled,created_at)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                        params![q.id, id, q.kind, q.body_json, q.source, q.variant, q.edited as i64, q.disabled as i64, now],
                    )?;
                    n.questions += 1;
                }
                Some(false) if q.edited => {
                    tx.execute(
                        "UPDATE trivia_questions SET body_json=?2, edited=1, disabled=?3 WHERE id=?1",
                        params![q.id, q.body_json, q.disabled as i64],
                    )?;
                    n.questions += 1;
                }
                _ => {}
            }
        }

        for a in &x.ai {
            n.ai += tx.execute(
                "INSERT OR IGNORE INTO trivia_ai (song_id,kind,text,extra,at) VALUES (?1,?2,?3,?4,?5)",
                params![id, a.kind, a.text, a.extra, a.at],
            )?;
        }

        if let Some(r) = &x.review {
            let sql = if lyrics_from_package {
                "INSERT OR REPLACE INTO lyrics_reviews (id,fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)"
            } else {
                "INSERT OR IGNORE INTO lyrics_reviews (id,fp,verdict,matched,shift_ms,on_time,first_bad_ms,by,at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)"
            };
            n.reviews += tx.execute(sql, params![id, r.fp, r.verdict, r.matched, r.shift_ms, r.on_time, r.first_bad_ms, r.by, r.at])?;
        }

        tx.commit()?;
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_fact_with_other_accents_or_case() {
        assert_eq!(fact_key("La canción  ganó un Grammy."), fact_key("la cancion gano un grammy"));
        assert_ne!(fact_key("Ganó un Grammy"), fact_key("Ganó dos Grammy"));
    }
}
