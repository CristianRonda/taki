//! La IA de Taki (Groq): cada consulta queda anotada con sus tokens, costo,
//! duración y, si falló, por qué. Antes de cada una se revisa el tope de gasto
//! del mes. Las reglas (textos, costo, revisión de respuestas) están en
//! `taki_core::ai`.
//!
//! Para probar sin internet ni clave: `TAKI_FAKE_AI=1` responde como Groq, con
//! respuestas armadas a partir de lo que se pidió.

use crate::library::Library;
use crate::lyrics::Lyrics;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use taki_core::ai::{self as rules, AiTask, ModelKind, PriceRow};

pub(crate) const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS ai_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        task TEXT NOT NULL,
        song_id TEXT,
        song TEXT,
        model TEXT NOT NULL,
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        audio_s REAL NOT NULL DEFAULT 0,
        cost REAL NOT NULL DEFAULT 0,
        ms INTEGER NOT NULL DEFAULT 0,
        ok INTEGER NOT NULL,
        err_title TEXT,
        err_text TEXT,
        err_raw TEXT,
        prompt TEXT NOT NULL,
        answer TEXT,
        price_in REAL,
        price_out REAL
     );
     CREATE INDEX IF NOT EXISTS ai_requests_at ON ai_requests(at);
     CREATE TABLE IF NOT EXISTS ai_models (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL,
        price_in REAL,
        price_out REAL,
        per_hour REAL,
        tps INTEGER,
        preview INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT ''
     );
     CREATE TABLE IF NOT EXISTS trivia_facts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        song_id TEXT NOT NULL,
        text TEXT NOT NULL,
        falso TEXT NOT NULL DEFAULT '',
        quote_pre TEXT NOT NULL,
        quote_hit TEXT NOT NULL,
        quote_post TEXT NOT NULL,
        page TEXT NOT NULL,
        url TEXT NOT NULL,
        section TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        edited INTEGER NOT NULL DEFAULT 0,
        request_id INTEGER,
        model TEXT,
        created_at TEXT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS trivia_facts_song ON trivia_facts(song_id);
     CREATE TABLE IF NOT EXISTS trivia_ai (
        song_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        text TEXT,
        extra TEXT,
        request_id INTEGER,
        at TEXT NOT NULL,
        PRIMARY KEY (song_id, kind)
     );";

fn now() -> String {
    chrono::Local::now().to_rfc3339()
}

fn groq_base() -> String {
    std::env::var("TAKI_GROQ_URL").unwrap_or_else(|_| "https://api.groq.com".into())
}

/// Modelos y precios que trae Taki (de `console.groq.com/docs/models.md`, 23 dic
/// 2026). «Actualizar modelos» los pone al día.
/// (id, nombre, dueño, entrada, salida, por hora, tokens/s, vista previa)
type Builtin = (&'static str, &'static str, &'static str, Option<f64>, Option<f64>, Option<f64>, Option<u32>, bool);
const BUILTIN: &[Builtin] = &[
    ("openai/gpt-oss-20b", "GPT-OSS · 20B", "OpenAI", Some(0.17), Some(0.36), None, Some(1000), false),
    ("openai/gpt-oss-120b", "GPT-OSS · 120B", "OpenAI", Some(0.33), Some(0.71), None, Some(500), false),
    ("qwen/qwen3.8-27b", "Qwen 3.8 · 27B", "Alibaba", Some(0.80), Some(4.00), None, Some(450), true),
    ("minimaxai/minimax-m2.7", "MiniMax M2.7", "MiniMax", None, None, None, Some(260), true),
    ("meta-models/muse-spark-open", "Muse Spark", "Meta", None, None, None, Some(350), true),
    ("llama-3.1-8b-instant", "Llama 3.1 · 8B", "Meta", None, None, None, Some(560), false),
    ("llama-3.3-70b-versatile", "Llama 3.3 · 70B", "Meta", None, None, None, Some(280), false),
    ("whisper-large-v3-turbo", "Whisper Large v3 Turbo", "OpenAI", None, None, Some(0.04), None, false),
    ("whisper-large-v3", "Whisper Large v3", "OpenAI", None, None, Some(0.111), None, false),
];

/// Lo que el administrador eligió.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    pub trivia_model: String,
    pub facts_model: String,
    pub lyrics_model: String,
    /// `local` (whisper.cpp, por defecto) o `groq`.
    pub lyrics_at: String,
    /// Tope de gasto al mes en US$ (0 apaga la IA).
    pub cap: f64,
    /// Buscar datos curiosos.
    pub facts_on: bool,
    /// Emojis y letra contada raro.
    pub trivia_on: bool,
    /// Generar en segundo plano (solo con la compu libre).
    pub background_on: bool,
    /// Consultas por hora de lo de segundo plano.
    #[serde(default = "default_per_hour")]
    pub per_hour: u32,
}

fn default_per_hour() -> u32 {
    rules::DEFAULT_PER_HOUR
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            trivia_model: rules::DEFAULT_TEXT_MODEL.into(),
            facts_model: rules::DEFAULT_TEXT_MODEL.into(),
            lyrics_model: rules::DEFAULT_AUDIO_MODEL.into(),
            lyrics_at: "local".into(),
            cap: rules::DEFAULT_CAP_USD,
            facts_on: true,
            trivia_on: true,
            background_on: true,
            per_hour: rules::DEFAULT_PER_HOUR,
        }
    }
}

/// Un modelo con su precio, como lo ve el admin.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelRow {
    pub id: String,
    pub name: String,
    pub owner: String,
    pub kind: ModelKind,
    pub price_in: Option<f64>,
    pub price_out: Option<f64>,
    pub per_hour: Option<f64>,
    pub tps: Option<u32>,
    pub quality: u8,
    pub preview: bool,
    pub active: bool,
    /// `''`, `new`, `price` (cambió de precio), `gone` (Groq lo apagó).
    pub status: String,
    pub note: String,
}

impl ModelRow {
    /// Se puede usar: Groq lo tiene y sabemos cuánto cobra.
    pub fn usable(&self) -> bool {
        self.active && (self.price_in.is_some() || self.per_hour.is_some())
    }
}

/// Una consulta a la IA, para la tabla del admin.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestRow {
    pub id: i64,
    pub at: String,
    pub task: String,
    pub song_id: Option<String>,
    pub song: Option<String>,
    pub model: String,
    pub tokens_in: u64,
    pub tokens_out: u64,
    pub audio_s: f64,
    pub cost: f64,
    pub ms: u64,
    pub ok: bool,
    pub err_title: Option<String>,
    pub err_text: Option<String>,
    pub err_raw: Option<String>,
    pub price_in: Option<f64>,
    pub price_out: Option<f64>,
    /// Solo en el detalle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<String>,
    /// El dato curioso que salió de esta consulta (si hay).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fact_id: Option<i64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct RequestFilter {
    /// `YYYY-MM-DD`, incluidos.
    pub from: Option<String>,
    pub to: Option<String>,
    pub task: Option<String>,
    /// `ok` o `failed`.
    pub status: Option<String>,
    pub limit: usize,
    pub offset: usize,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub cost: f64,
    pub n: u64,
    pub failed: u64,
    pub tokens_in: u64,
    pub tokens_out: u64,
}

/// Costo de un día, por tarea.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayCost {
    pub day: String,
    pub trivia: f64,
    pub facts: f64,
    pub lyrics: f64,
}

/// Por qué no se pudo usar la IA (para el log y la tabla de consultas).
#[derive(Debug, Clone)]
pub struct AiError {
    pub title: String,
    pub text: String,
    pub raw: String,
    /// Groq pidió esperar (o todavía no se puede): la cola vuelve a intentar sola.
    pub retry: bool,
}

impl std::fmt::Display for AiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.title, self.raw)
    }
}
impl std::error::Error for AiError {}

fn err(title: &str, text: &str, raw: impl Into<String>) -> AiError {
    AiError { title: title.into(), text: text.into(), raw: raw.into(), retry: false }
}

/// Lo que se sabe de los límites de Groq, con la hora en que se supo.
#[derive(Debug, Default)]
struct RateState {
    info: rules::RateInfo,
    seen: Option<Instant>,
    /// Groq pidió esperar hasta esa hora.
    wait_until: Option<chrono::DateTime<chrono::Local>>,
    daily: bool,
    /// Quien pidió esperar fue Wikipedia, no Groq.
    wiki: bool,
    /// IA de mentira: tokens de cada consulta del último minuto.
    fake_used: std::collections::VecDeque<(Instant, u64)>,
}

/// Los límites como los ve el admin, con las esperas ya descontadas.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RateView {
    #[serde(flatten)]
    pub info: rules::RateInfo,
    pub wait_until: Option<String>,
    pub daily: bool,
    /// La espera es por Wikipedia (no por Groq).
    pub wiki: bool,
}

/// Tokens que puede gastar una consulta: lo que se manda y lo máximo que vuelve.
fn tokens_needed(prompt: &str) -> u64 {
    ((rules::SYSTEM.len() + prompt.len()) / 4) as u64 + max_out(prompt) / 2
}

/// Lo máximo que puede volver: una tanda trae una respuesta por canción.
fn max_out(prompt: &str) -> u64 {
    if prompt.contains(rules::BATCH_MARK) {
        4000
    } else {
        1200
    }
}

fn header_info(h: &reqwest::header::HeaderMap) -> rules::RateInfo {
    let num = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u64>().ok());
    let secs = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).and_then(rules::parse_reset);
    rules::RateInfo {
        req_limit: num("x-ratelimit-limit-requests"),
        req_left: num("x-ratelimit-remaining-requests"),
        req_reset_s: secs("x-ratelimit-reset-requests"),
        tok_limit: num("x-ratelimit-limit-tokens"),
        tok_left: num("x-ratelimit-remaining-tokens"),
        tok_reset_s: secs("x-ratelimit-reset-tokens"),
    }
}

/// Lo que respondió la IA (ya anotado en la tabla con su id).
#[derive(Debug, Clone)]
pub struct Reply {
    pub request_id: i64,
    pub content: String,
    pub model: String,
}

pub struct Ai {
    pub library: Arc<Library>,
    http: reqwest::Client,
    fake: bool,
    rate: std::sync::Mutex<RateState>,
}

impl Ai {
    pub fn new(library: Arc<Library>, http: reqwest::Client) -> Self {
        let fake = std::env::var("TAKI_FAKE_AI").is_ok_and(|v| v == "1");
        if fake {
            tracing::info!("IA de mentira (TAKI_FAKE_AI): nada sale a internet");
        }
        Self { library, http, fake, rate: Default::default() }
    }

    pub fn is_fake(&self) -> bool {
        self.fake
    }

    pub fn key(&self) -> Option<String> {
        if self.fake {
            return Some("gsk_fake_demo0000".into());
        }
        crate::transcribe::groq_key()
    }

    // ---------- ajustes ----------

    pub fn settings(&self) -> AiSettings {
        self.library.setting("ai.settings").ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
    }

    pub fn save_settings(&self, s: &AiSettings) -> anyhow::Result<()> {
        self.library.set_setting("ai.settings", &serde_json::to_string(s)?)
    }

    // ---------- modelos ----------

    pub fn models(&self) -> anyhow::Result<Vec<ModelRow>> {
        let c = self.library.c();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM ai_models", [], |r| r.get(0))?;
        if n == 0 {
            for (id, name, owner, pin, pout, ph, tps, prev) in BUILTIN {
                c.execute(
                    "INSERT OR IGNORE INTO ai_models (id,name,owner,kind,price_in,price_out,per_hour,tps,preview) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                    params![id, name, owner, kind_str(rules::kind_of(id)), pin, pout, ph, tps, prev],
                )?;
            }
        }
        let mut st =
            c.prepare("SELECT id,name,owner,price_in,price_out,per_hour,tps,preview,active,status,note FROM ai_models ORDER BY id")?;
        let rows = st.query_map([], |r| {
            let id: String = r.get(0)?;
            Ok(ModelRow {
                kind: rules::kind_of(&id),
                quality: rules::quality_of(&id),
                name: r.get(1)?,
                owner: r.get(2)?,
                price_in: r.get(3)?,
                price_out: r.get(4)?,
                per_hour: r.get(5)?,
                tps: r.get(6)?,
                preview: r.get(7)?,
                active: r.get(8)?,
                status: r.get(9)?,
                note: r.get(10)?,
                id,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn model(&self, id: &str) -> Option<ModelRow> {
        self.models().ok()?.into_iter().find(|m| m.id == id)
    }

    /// El modelo de una tarea, o el recomendado si el elegido ya no sirve.
    pub fn model_for(&self, task: AiTask) -> Option<ModelRow> {
        let s = self.settings();
        let (want, rec) = match task {
            AiTask::Trivia => (s.trivia_model, rules::DEFAULT_TEXT_MODEL),
            AiTask::Facts => (s.facts_model, rules::DEFAULT_TEXT_MODEL),
            AiTask::Lyrics => (s.lyrics_model, rules::DEFAULT_AUDIO_MODEL),
        };
        match self.model(&want).filter(ModelRow::usable) {
            Some(m) => Some(m),
            None => {
                if want != rec {
                    tracing::warn!(task = task.as_str(), model = %want, "el modelo elegido ya no sirve; uso el recomendado");
                }
                self.model(rec).filter(ModelRow::usable)
            }
        }
    }

    /// «Actualizar modelos»: la lista de Groq (cuáles están) y su tabla de precios.
    /// Devuelve un resumen para el admin.
    pub async fn refresh_models(&self) -> anyhow::Result<String> {
        let (ids, table) = if self.fake {
            (BUILTIN.iter().filter(|m| !m.0.starts_with("llama")).map(|m| m.0.to_string()).collect::<Vec<_>>(), fake_price_table())
        } else {
            let key = self.key().ok_or_else(|| anyhow::anyhow!("sin clave de Groq"))?;
            #[derive(Deserialize)]
            struct List {
                data: Vec<Item>,
            }
            #[derive(Deserialize)]
            struct Item {
                id: String,
                #[serde(default = "yes")]
                active: bool,
            }
            fn yes() -> bool {
                true
            }
            let list: List = self
                .http
                .get(format!("{}/openai/v1/models", groq_base()))
                .bearer_auth(key)
                .timeout(Duration::from_secs(20))
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            let md = self
                .http
                .get(std::env::var("TAKI_GROQ_PRICES_URL").unwrap_or_else(|_| "https://console.groq.com/docs/models.md".into()))
                .timeout(Duration::from_secs(20))
                .send()
                .await?
                .error_for_status()?
                .text()
                .await?;
            (list.data.into_iter().filter(|m| m.active).map(|m| m.id).collect(), rules::parse_price_table(&md))
        };
        if table.is_empty() {
            anyhow::bail!("no pude leer la tabla de precios de Groq (¿cambió de formato?)");
        }
        let before = self.models()?;
        let (mut new, mut changed, mut gone) = (vec![], 0, vec![]);
        {
            let c = self.library.c();
            c.execute("UPDATE ai_models SET status='' WHERE status IN ('new','price')", [])?;
            for row in &table {
                if rules::kind_of(&row.id) == ModelKind::Other {
                    continue;
                }
                let old = before.iter().find(|m| m.id == row.id);
                let active = ids.contains(&row.id);
                let status = match old {
                    None => {
                        new.push(row.name.clone());
                        "new".to_string()
                    }
                    Some(o) if o.price_out != row.price_out || o.price_in != row.price_in || o.per_hour != row.per_hour => {
                        changed += 1;
                        "price".to_string()
                    }
                    Some(_) => String::new(),
                };
                let note = match old {
                    Some(o) if status == "price" => format!(
                        "Antes {}.",
                        match (o.price_in, o.price_out, o.per_hour) {
                            (Some(i), Some(out), _) => format!("US$ {i} de entrada y US$ {out} de salida por millón"),
                            (_, _, Some(h)) => format!("US$ {h} por hora"),
                            _ => "sin precio".into(),
                        }
                    ),
                    _ => String::new(),
                };
                c.execute(
                    "INSERT INTO ai_models (id,name,owner,kind,price_in,price_out,per_hour,tps,preview,active,status,note)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
                     ON CONFLICT(id) DO UPDATE SET name=?2,price_in=?5,price_out=?6,per_hour=?7,tps=?8,preview=?9,active=?10,status=?11,note=?12",
                    params![
                        row.id,
                        if row.name.is_empty() { &row.id } else { &row.name },
                        row.id.split('/').next().filter(|_| row.id.contains('/')).unwrap_or(""),
                        kind_str(rules::kind_of(&row.id)),
                        row.price_in,
                        row.price_out,
                        row.per_hour,
                        row.tps,
                        row.preview,
                        active,
                        status,
                        note
                    ],
                )?;
            }
            // Los que Groq ya no tiene.
            for m in &before {
                let listed = table.iter().any(|r| r.id == m.id) && ids.contains(&m.id);
                if !listed && m.active {
                    gone.push(m.name.clone());
                    c.execute("UPDATE ai_models SET active=0, status='gone', note='Groq ya no lo ofrece.' WHERE id=?1", [&m.id])?;
                }
            }
        }
        let s = self.settings();
        let used: Vec<&str> = vec![&s.trivia_model, &s.facts_model, &s.lyrics_model].into_iter().map(String::as_str).collect();
        let mut msg = format!(
            "Encontré {} nuevo{}, {} cambi{} de precio y {} ya no está{}",
            new.len(),
            if new.len() == 1 { "" } else { "s" },
            changed,
            if changed == 1 { "ó" } else { "aron" },
            gone.len(),
            if gone.len() == 1 { "" } else { "n" }
        );
        if !gone.is_empty() {
            let mine = self.models()?.into_iter().any(|m| !m.active && used.contains(&m.id.as_str()));
            msg.push_str(&format!(
                ". Groq apagó {}. {}",
                gone.iter().map(|g| format!("«{g}»")).collect::<Vec<_>>().join(" y "),
                if mine { "Usabas uno: Taki pasó solo al recomendado." } else { "No los usas, así que no pasa nada." }
            ));
        }
        self.library.set_setting("ai.models_at", &now())?;
        self.library.set_setting("ai.models_note", &msg)?;
        tracing::info!(nuevos = new.len(), cambiaron = changed, apagados = gone.len(), "modelos de Groq al día");
        Ok(msg)
    }

    // ---------- gasto ----------

    pub fn month_spent(&self) -> f64 {
        let month = chrono::Local::now().format("%Y-%m").to_string();
        self.library
            .c()
            .query_row("SELECT COALESCE(SUM(cost),0) FROM ai_requests WHERE substr(at,1,7)=?1", [month], |r| r.get(0))
            .unwrap_or(0.0)
    }

    /// Si se puede usar la IA para esto ahora. `Err` dice por qué no (en español).
    pub fn ready(&self, task: AiTask) -> Result<ModelRow, String> {
        if self.key().is_none() {
            return Err("No hay clave de Groq.".into());
        }
        let s = self.settings();
        if !rules::can_spend(self.month_spent(), s.cap) {
            return Err(if s.cap <= 0.0 {
                "La IA está apagada (tope en 0).".into()
            } else {
                "Se llegó al tope de gasto del mes.".into()
            });
        }
        self.model_for(task).ok_or_else(|| "No hay un modelo con precio para esto.".into())
    }

    // ---------- consultas ----------

    #[allow(clippy::too_many_arguments)]
    fn log(
        &self,
        task: AiTask,
        song: Option<(&str, &str)>,
        m: &ModelRow,
        tok: (u64, u64),
        audio_s: f64,
        ms: u64,
        prompt: &str,
        answer: Option<&str>,
        e: Option<&AiError>,
    ) -> i64 {
        let cost = match m.kind {
            ModelKind::Audio if e.is_none() => rules::audio_cost(m.per_hour.unwrap_or(0.0), audio_s),
            ModelKind::Audio => 0.0,
            _ => rules::text_cost(m.price_in.unwrap_or(0.0), m.price_out.unwrap_or(0.0), tok.0, tok.1),
        };
        let c = self.library.c();
        let r = c.execute(
            "INSERT INTO ai_requests (at,task,song_id,song,model,tokens_in,tokens_out,audio_s,cost,ms,ok,err_title,err_text,err_raw,prompt,answer,price_in,price_out)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)",
            params![
                now(),
                task.as_str(),
                song.map(|s| s.0),
                song.map(|s| s.1),
                m.id,
                tok.0,
                tok.1,
                audio_s,
                cost,
                ms,
                e.is_none(),
                e.map(|e| &e.title),
                e.map(|e| &e.text),
                e.map(|e| &e.raw),
                prompt,
                answer,
                if m.kind == ModelKind::Audio { m.per_hour } else { m.price_in },
                m.price_out
            ],
        );
        match r {
            Ok(_) => c.last_insert_rowid(),
            Err(err) => {
                tracing::error!(error = %format!("{err:#}"), "no pude anotar la consulta a la IA");
                0
            }
        }
    }

    /// Marca una consulta como fallida porque la respuesta no sirvió.
    pub fn reject(&self, request_id: i64, title: &str, text: &str) {
        if let Err(e) =
            self.library.c().execute("UPDATE ai_requests SET ok=0, err_title=?2, err_text=?3 WHERE id=?1", params![request_id, title, text])
        {
            tracing::error!(error = %format!("{e:#}"), "no pude marcar la consulta como fallida");
        }
    }

    /// Le pide algo a la IA de texto. Queda anotado aunque falle.
    pub async fn chat(&self, task: AiTask, song: Option<(&str, &str)>, prompt: &str) -> Result<Reply, AiError> {
        let m = self.ready(task).map_err(|why| err("No se llamó a la IA", &why, why.clone()))?;
        self.chat_model(task, song, prompt, m).await
    }

    /// Como `chat`, con un modelo dado (para «Probar con 10 preguntas»). Respeta el tope.
    pub async fn chat_with(&self, task: AiTask, song: Option<(&str, &str)>, prompt: &str, model: &str) -> Result<Reply, AiError> {
        self.ready(task).map_err(|why| err("No se llamó a la IA", &why, why.clone()))?;
        let m = self
            .model(model)
            .filter(ModelRow::usable)
            .ok_or_else(|| err("Ese modelo no sirve", "Groq no lo tiene o no publica su precio.", model))?;
        self.chat_model(task, song, prompt, m).await
    }

    // ---------- límites de Groq ----------

    /// ¿Groq pidió esperar? Hasta cuándo y si es por el límite del día.
    pub fn waiting(&self) -> Option<(chrono::DateTime<chrono::Local>, bool)> {
        let mut r = self.rate.lock().unwrap();
        match r.wait_until {
            Some(t) if t > chrono::Local::now() => Some((t, r.daily)),
            Some(_) => {
                r.wait_until = None;
                r.daily = false;
                r.wiki = false;
                None
            }
            None => None,
        }
    }

    /// Los límites con lo que ya pasó desde que Groq los dijo.
    pub fn rate(&self) -> RateView {
        let waiting = self.waiting();
        let r = self.rate.lock().unwrap();
        let mut info = r.info.clone();
        if let Some(seen) = r.seen {
            let gone = seen.elapsed().as_secs_f64();
            let left = |s: Option<f64>| s.map(|s| (s - gone).max(0.0));
            info.tok_reset_s = left(info.tok_reset_s);
            info.req_reset_s = left(info.req_reset_s);
            // Pasado el minuto, los tokens ya se renovaron.
            if info.tok_reset_s == Some(0.0) {
                info.tok_left = info.tok_limit;
            }
        }
        RateView {
            info,
            wait_until: waiting.map(|(t, _)| t.to_rfc3339()),
            daily: waiting.is_some_and(|w| w.1),
            wiki: waiting.is_some() && r.wiki,
        }
    }

    fn note_rate(&self, info: rules::RateInfo) {
        let mut r = self.rate.lock().unwrap();
        if info != rules::RateInfo::default() {
            r.info = info;
            r.seen = Some(Instant::now());
        }
    }

    fn hold(&self, secs: f64, daily: bool) {
        let mut r = self.rate.lock().unwrap();
        r.wait_until = Some(chrono::Local::now() + chrono::Duration::milliseconds((secs.max(1.0) * 1000.0) as i64));
        r.daily = daily;
        r.wiki = false;
        tracing::warn!(segundos = secs.round(), del_dia = daily, "IA: Groq pidió esperar; la cola se detiene");
    }

    /// Quita la espera y lo que se sabía de los límites: «Intentar ahora», o se
    /// cambió de modelo (Groq pone el límite a cada modelo).
    pub fn clear_wait(&self) {
        let mut r = self.rate.lock().unwrap();
        r.wait_until = None;
        r.daily = false;
        r.wiki = false;
    }

    /// Lo mismo, y además se olvida lo que Groq dijo de los límites (eran de otro modelo).
    pub fn forget_rate(&self) {
        self.clear_wait();
        let mut r = self.rate.lock().unwrap();
        r.info = rules::RateInfo::default();
        r.seen = None;
    }

    /// Wikipedia no respondió (o pidió esperar): toda la cola espera, como con
    /// Groq, en vez de volver a preguntarle enseguida. Devuelve el error para
    /// que la cola deje el trabajo donde estaba.
    pub(crate) fn hold_wiki(&self, e: &anyhow::Error) -> AiError {
        let limited = e.downcast_ref::<reqwest::Error>().and_then(|e| e.status()).is_some_and(|s| s.as_u16() == 429);
        let secs: i64 = if limited { 60 } else { 120 };
        {
            let mut r = self.rate.lock().unwrap();
            r.wait_until = Some(chrono::Local::now() + chrono::Duration::seconds(secs));
            r.daily = false;
            r.wiki = true;
        }
        tracing::warn!(segundos = secs, limite = limited, error = %format!("{e:#}"), "Wikipedia no respondió; la cola se detiene");
        AiError {
            title: "Wikipedia pidió esperar".into(),
            text: "La cola sigue sola en un rato.".into(),
            raw: format!("{e:#}"),
            retry: true,
        }
    }

    /// Lo que la IA de mentira diría en los encabezados.
    fn fake_rate(&self, tokens: u64) -> rules::RateInfo {
        let mut r = self.rate.lock().unwrap();
        let now = Instant::now();
        r.fake_used.retain(|(t, _)| now.duration_since(*t).as_secs() < 60);
        r.fake_used.push_back((now, tokens));
        let used: u64 = r.fake_used.iter().map(|(_, n)| n).sum();
        let oldest = r.fake_used.front().map(|(t, _)| 60.0 - now.duration_since(*t).as_secs_f64()).unwrap_or(60.0);
        let today = self.month().ok().map(|(t, _)| t.n).unwrap_or(0) % 1000;
        rules::RateInfo {
            req_limit: Some(1000),
            req_left: Some(1000 - today.min(999) - 1),
            req_reset_s: Some(6.0 * 3600.0),
            tok_limit: Some(8000),
            tok_left: Some(8000u64.saturating_sub(used)),
            tok_reset_s: Some(oldest.max(1.0)),
        }
    }

    async fn chat_model(&self, task: AiTask, song: Option<(&str, &str)>, prompt: &str, m: ModelRow) -> Result<Reply, AiError> {
        if let Some((until, daily)) = self.waiting() {
            let mut e = err(
                if daily { "Se acabó lo del día en Groq" } else { "Groq pidió esperar" },
                "La cola sigue sola cuando Groq deje.",
                format!("espera hasta {}", until.format("%H:%M:%S")),
            );
            e.retry = true;
            return Err(e);
        }
        // Si los tokens de este minuto no alcanzan, se espera a que se renueven
        // (si es poco) en vez de chocar con Groq.
        let need = tokens_needed(prompt);
        if let Some(w) = rules::wait_for_tokens(&self.rate().info, need) {
            if w > 65.0 {
                self.hold(w, false);
                let mut e =
                    err("Groq pidió esperar", "No alcanzan los tokens de este minuto.", format!("faltan tokens: se renuevan en {w:.0} s"));
                e.retry = true;
                return Err(e);
            }
            tracing::info!(segundos = w.round(), tokens = need, "IA: espero a que se renueven los tokens de Groq");
            tokio::time::sleep(Duration::from_secs_f64(w)).await;
        }
        let key = self.key().unwrap_or_default();
        let t = Instant::now();
        let (res, info) = if self.fake {
            let r = fake_chat(prompt);
            let tok = match &r {
                Ok((_, a, b)) => a + b,
                Err(_) => 0,
            };
            let info = self.fake_rate(tok);
            (r, info)
        } else {
            self.chat_once(&key, &m.id, prompt).await
        };
        let ms = t.elapsed().as_millis() as u64;
        self.note_rate(info.clone());
        match res {
            Ok((content, tin, tout)) => {
                let id = self.log(task, song, &m, (tin, tout), 0.0, ms, prompt, Some(&content), None);
                Ok(Reply { request_id: id, content, model: m.id.clone() })
            }
            Err((mut e, wait, tok)) => {
                if let Some(w) = wait {
                    let daily = rules::is_daily(&info, w as f64);
                    if daily {
                        e.title = "Se acabó lo del día en Groq".into();
                        e.text = "El plan tiene un límite por día. La cola sigue sola cuando se renueve.".into();
                    }
                    self.hold(w as f64, daily);
                    e.retry = true;
                }
                let id = self.log(task, song, &m, tok, 0.0, ms, prompt, None, Some(&e));
                tracing::warn!(task = task.as_str(), request = id, error = %e, "la IA no respondió");
                Err(e)
            }
        }
    }

    #[allow(clippy::type_complexity)]
    async fn chat_once(
        &self,
        key: &str,
        model: &str,
        prompt: &str,
    ) -> (Result<(String, u64, u64), (AiError, Option<u64>, (u64, u64))>, rules::RateInfo) {
        let mut info = rules::RateInfo::default();
        let res = self.chat_send(key, model, prompt, &mut info).await;
        (res, info)
    }

    #[allow(clippy::type_complexity)]
    async fn chat_send(
        &self,
        key: &str,
        model: &str,
        prompt: &str,
        info: &mut rules::RateInfo,
    ) -> Result<(String, u64, u64), (AiError, Option<u64>, (u64, u64))> {
        let mut body = serde_json::json!({
            "model": model,
            "messages": [{"role": "system", "content": rules::SYSTEM}, {"role": "user", "content": prompt}],
            "response_format": {"type": "json_object"},
            "temperature": 0.7,
            "max_completion_tokens": max_out(prompt),
        });
        if model.contains("gpt-oss") {
            body["reasoning_effort"] = "low".into();
        }
        let r = self
            .http
            .post(format!("{}/openai/v1/chat/completions", groq_base()))
            .bearer_auth(key)
            .json(&body)
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    (err("Se demoró demasiado", "Groq no respondió en 30 s. Taki sigue con plantillas.", format!("{e:#}")), None, (0, 0))
                } else {
                    (err("No hay conexión con Groq", "No se pudo llegar a Groq. ¿Hay internet?", format!("{e:#}")), None, (0, 0))
                }
            })?;
        let status = r.status();
        *info = header_info(r.headers());
        let wait =
            r.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<f64>().ok()).map(|s| s.ceil() as u64);
        let text = r.text().await.unwrap_or_default();
        if status.as_u16() == 429 {
            return Err((
                err(
                    "Límite por minuto de Groq",
                    "Groq pidió esperar. La cola espera y sigue sola.",
                    format!("HTTP 429 · {}", short(&text)),
                ),
                Some(wait.or(info.tok_reset_s.map(|s| s.ceil() as u64)).unwrap_or(20)),
                (0, 0),
            ));
        }
        if status.as_u16() == 401 {
            return Err((
                err("Groq no aceptó la clave", "Revisa la clave en «Trivia e IA».", format!("HTTP 401 · {}", short(&text))),
                None,
                (0, 0),
            ));
        }
        if !status.is_success() {
            return Err((
                err("Groq respondió con un error", "Se reintenta más tarde.", format!("HTTP {} · {}", status.as_u16(), short(&text))),
                None,
                (0, 0),
            ));
        }
        #[derive(Deserialize)]
        struct Out {
            choices: Vec<Choice>,
            #[serde(default)]
            usage: Usage,
        }
        #[derive(Deserialize)]
        struct Choice {
            message: Msg,
        }
        #[derive(Deserialize)]
        struct Msg {
            #[serde(default)]
            content: Option<String>,
        }
        #[derive(Deserialize, Default)]
        struct Usage {
            #[serde(default)]
            prompt_tokens: u64,
            #[serde(default)]
            completion_tokens: u64,
        }
        let out: Out = serde_json::from_str(&text).map_err(|e| {
            (err("Respuesta rara de Groq", "No se entendió lo que respondió Groq.", format!("{e:#} · {}", short(&text))), None, (0, 0))
        })?;
        let tok = (out.usage.prompt_tokens, out.usage.completion_tokens);
        let content = out.choices.into_iter().next().and_then(|c| c.message.content).unwrap_or_default();
        if content.trim().is_empty() {
            return Err((err("La respuesta vino vacía", "El modelo no escribió nada.", "content vacío"), None, tok));
        }
        Ok((content, tok.0, tok.1))
    }

    /// Letra con Groq (Whisper). Queda anotada con los segundos de audio.
    pub async fn transcribe(&self, song: (&str, &str), audio: &Path, secs: f64) -> anyhow::Result<Option<Lyrics>> {
        let m = self.ready(AiTask::Lyrics).map_err(|w| anyhow::anyhow!(w))?;
        let key = self.key().unwrap_or_default();
        let t = Instant::now();
        let prompt = format!("[audio: {secs:.0} s · {}]", audio.file_name().unwrap_or_default().to_string_lossy());
        let res = crate::transcribe::groq(&self.http, &key, &m.id, audio).await;
        let ms = t.elapsed().as_millis() as u64;
        match &res {
            Ok(l) => {
                let lines = l.as_ref().map(|l| l.lines.len()).unwrap_or(0);
                self.log(AiTask::Lyrics, Some(song), &m, (0, 0), secs, ms, &prompt, Some(&format!("[{lines} líneas con tiempos]")), None);
            }
            Err(e) => {
                let raw = format!("{e:#}");
                let (title, text) = if raw.contains("429") {
                    ("Límite de audio de Groq", "Se acabó el audio por hora o por día. Taki siguió en esta compu.")
                } else {
                    ("Groq no pudo sacar la letra", "Taki siguió en esta compu.")
                };
                self.log(AiTask::Lyrics, Some(song), &m, (0, 0), secs, ms, &prompt, None, Some(&err(title, text, raw)));
            }
        }
        res
    }

    // ---------- la tabla de consultas ----------

    fn where_of(f: &RequestFilter) -> (String, Vec<String>) {
        let mut w = vec!["1=1".to_string()];
        let mut p = vec![];
        if let Some(v) = f.from.as_ref().filter(|v| !v.is_empty()) {
            p.push(v.clone());
            w.push(format!("substr(at,1,10) >= ?{}", p.len()));
        }
        if let Some(v) = f.to.as_ref().filter(|v| !v.is_empty()) {
            p.push(v.clone());
            w.push(format!("substr(at,1,10) <= ?{}", p.len()));
        }
        if let Some(v) = f.task.as_ref().filter(|v| AiTask::parse(v).is_some()) {
            p.push(v.clone());
            w.push(format!("task = ?{}", p.len()));
        }
        match f.status.as_deref() {
            Some("ok") => w.push("ok = 1".into()),
            Some("failed") => w.push("ok = 0".into()),
            _ => {}
        }
        (w.join(" AND "), p)
    }

    pub fn requests(&self, f: &RequestFilter) -> anyhow::Result<(Vec<RequestRow>, usize, Totals)> {
        let (w, p) = Self::where_of(f);
        let c = self.library.c();
        let totals = c.query_row(
            &format!("SELECT COALESCE(SUM(cost),0), COUNT(*), COALESCE(SUM(ok=0),0), COALESCE(SUM(tokens_in),0), COALESCE(SUM(tokens_out),0) FROM ai_requests WHERE {w}"),
            rusqlite::params_from_iter(p.iter()),
            |r| Ok(Totals { cost: r.get(0)?, n: r.get(1)?, failed: r.get(2)?, tokens_in: r.get(3)?, tokens_out: r.get(4)? }),
        )?;
        let mut st = c.prepare(&format!(
            "SELECT {COLS} FROM ai_requests WHERE {w} ORDER BY id DESC LIMIT {} OFFSET {}",
            f.limit.clamp(1, 200),
            f.offset
        ))?;
        let rows = st.query_map(rusqlite::params_from_iter(p.iter()), |r| row_request(r, false))?.collect::<Result<Vec<_>, _>>()?;
        Ok((rows, totals.n as usize, totals))
    }

    pub fn request(&self, id: i64) -> anyhow::Result<Option<RequestRow>> {
        let c = self.library.c();
        let mut r =
            c.query_row(&format!("SELECT {COLS},prompt,answer FROM ai_requests WHERE id=?1"), [id], |r| row_request(r, true)).optional()?;
        if let Some(r) = r.as_mut() {
            r.fact_id = c.query_row("SELECT id FROM trivia_facts WHERE request_id=?1 LIMIT 1", [id], |x| x.get(0)).optional()?;
        }
        Ok(r)
    }

    /// Lo de este mes, y el costo por día.
    pub fn month(&self) -> anyhow::Result<(Totals, Vec<DayCost>)> {
        let month = chrono::Local::now().format("%Y-%m").to_string();
        let f = RequestFilter { from: Some(format!("{month}-01")), to: Some(format!("{month}-31")), limit: 1, ..Default::default() };
        let (_, _, totals) = self.requests(&f)?;
        let c = self.library.c();
        let mut st = c.prepare(
            "SELECT substr(at,1,10) d, SUM(CASE WHEN task='trivia' THEN cost ELSE 0 END), SUM(CASE WHEN task='facts' THEN cost ELSE 0 END),
                    SUM(CASE WHEN task='lyrics' THEN cost ELSE 0 END)
             FROM ai_requests WHERE substr(at,1,7)=?1 GROUP BY d ORDER BY d",
        )?;
        let days = st
            .query_map([month], |r| Ok(DayCost { day: r.get(0)?, trivia: r.get(1)?, facts: r.get(2)?, lyrics: r.get(3)? }))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok((totals, days))
    }
}

const COLS: &str = "id,at,task,song_id,song,model,tokens_in,tokens_out,audio_s,cost,ms,ok,err_title,err_text,err_raw,price_in,price_out";

fn row_request(r: &rusqlite::Row, full: bool) -> rusqlite::Result<RequestRow> {
    Ok(RequestRow {
        id: r.get(0)?,
        at: r.get(1)?,
        task: r.get(2)?,
        song_id: r.get(3)?,
        song: r.get(4)?,
        model: r.get(5)?,
        tokens_in: r.get(6)?,
        tokens_out: r.get(7)?,
        audio_s: r.get(8)?,
        cost: r.get(9)?,
        ms: r.get(10)?,
        ok: r.get(11)?,
        err_title: r.get(12)?,
        err_text: r.get(13)?,
        err_raw: r.get(14)?,
        price_in: r.get(15)?,
        price_out: r.get(16)?,
        prompt: if full { r.get(17)? } else { None },
        answer: if full { r.get(18)? } else { None },
        fact_id: None,
    })
}

fn kind_str(k: ModelKind) -> &'static str {
    match k {
        ModelKind::Text => "text",
        ModelKind::Audio => "audio",
        ModelKind::Other => "other",
    }
}

fn short(s: &str) -> String {
    s.chars().take(300).collect()
}

// ---------- IA de mentira (TAKI_FAKE_AI) ----------

fn fake_price_table() -> Vec<PriceRow> {
    BUILTIN
        .iter()
        .map(|(id, name, _, pin, pout, ph, tps, prev)| PriceRow {
            id: id.to_string(),
            name: name.to_string(),
            tps: *tps,
            price_in: *pin,
            price_out: *pout,
            per_hour: *ph,
            preview: *prev,
        })
        .collect()
}

/// Responde como Groq a partir de lo que se pidió. Una de cada 9 falla con
/// «límite por minuto», para ver cómo se ven los errores.
#[allow(clippy::type_complexity)]
fn fake_chat(prompt: &str) -> Result<(String, u64, u64), (AiError, Option<u64>, (u64, u64))> {
    // Las fallas van por turno, no por pregunta: así un reintento puede salir bien.
    static TURN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let turn = TURN.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let h = prompt.bytes().fold(7u64, |a, b| a.wrapping_mul(31).wrapping_add(b as u64));
    let tin = (rules::SYSTEM.len() + prompt.len()) as u64 / 4;
    if !cfg!(test) && turn.is_multiple_of(9) {
        return Err((
            err(
                "Límite por minuto de Groq",
                "Groq pidió esperar. La cola espera y sigue sola.",
                "HTTP 429 · rate_limit_exceeded (de mentira)",
            ),
            Some(15),
            (0, 0),
        ));
    }
    // Las tandas: un elemento por cada línea numerada de la «Lista».
    let listed = || -> Vec<&str> {
        let list = prompt.split("Lista:\n").nth(1).unwrap_or("");
        list.lines().take_while(|l| !l.trim().is_empty()).filter_map(|l| l.split_once(". ").map(|x| x.1)).collect()
    };
    let content = if prompt.contains(rules::BATCH_MARK) && prompt.contains("\"datos\"") {
        // Una tanda de datos: cada texto va tras «### N. …».
        let items: Vec<serde_json::Value> = prompt
            .split("### ")
            .skip(1)
            .enumerate()
            .map(|(i, part)| {
                let text = part.split_once('\n').map(|x| x.1).unwrap_or("").split("Responde solo JSON").next().unwrap_or("");
                serde_json::json!({"n": i + 1, "datos": fake_facts(text, false)})
            })
            .collect();
        serde_json::json!({ "items": items }).to_string()
    } else if prompt.contains(rules::BATCH_MARK) {
        const SETS: [&str; 6] = ["🎤🔥💃", "💔🌧️🎸", "🌙✨🚗", "🐶⚫🌃", "🌊☀️🍹", "👑💸🎶"];
        const LINES: [&str; 4] = [
            "Una persona muy formal explica sus sentimientos con calma y corbata",
            "Señor serio anuncia en voz baja que extraña a alguien desde hace rato",
            "Comunicado oficial: alguien baila y nadie puede detenerlo",
            "Informe técnico sobre un corazón que hace ruidos raros",
        ];
        let opts: Vec<&str> =
            prompt.split("Opciones:\n").nth(1).unwrap_or("").lines().take_while(|l| l.starts_with("- ")).map(|l| &l[2..]).collect();
        let items: Vec<serde_json::Value> = listed()
            .iter()
            .enumerate()
            .map(|(i, l)| {
                let own = l.trim_start_matches('«').split('»').next().unwrap_or("");
                let near: Vec<&str> = opts.iter().copied().filter(|o| *o != own).skip(i % 3).take(3).collect();
                let mut it = serde_json::json!({"n": i + 1});
                if l.contains("Pide: emojis") {
                    it["emojis"] = SETS[(h as usize + i) % 6].into();
                    it["parecidas"] = near.into();
                }
                if l.contains("Línea: «") {
                    it["contada"] = LINES[(h as usize + i) % 4].into();
                }
                it
            })
            .collect();
        serde_json::json!({ "items": items }).to_string()
    } else if prompt.contains("\"emojis\"") {
        const SETS: [&str; 6] = ["🎤🔥💃", "💔🌧️🎸", "🌙✨🚗", "🐶⚫🌃", "🌊☀️🍹", "👑💸🎶"];
        format!("{{\"emojis\": \"{}\"}}", SETS[(h % 6) as usize])
    } else if prompt.contains("\"contada\"") {
        const LINES: [&str; 4] = [
            "Una persona muy formal explica sus sentimientos con calma y corbata",
            "Señor serio anuncia en voz baja que extraña a alguien desde hace rato",
            "Comunicado oficial: alguien baila y nadie puede detenerlo",
            "Informe técnico sobre un corazón que hace ruidos raros",
        ];
        format!("{{\"contada\": \"{}\"}}", LINES[(h % 4) as usize])
    } else if let Some(text) = prompt.split("Texto:\n").nth(1) {
        let datos = fake_facts(text, true);
        serde_json::json!({ "datos": datos }).to_string()
    } else {
        "{}".into()
    };
    let tout = content.len() as u64 / 4 + 40;
    Ok((content, tin, tout))
}

/// Dos oraciones del texto, tal cual, como «cita» (la IA de mentira).
/// `skip_first`: la primera suele ser «X es una canción de Y» (poco curiosa).
fn fake_facts(text: &str, skip_first: bool) -> Vec<serde_json::Value> {
    // Oraciones: terminan en «. » seguido de mayúscula o «, o en un salto de línea.
    let mut sentences: Vec<&str> = vec![];
    for para in text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with("==")) {
        let mut start = 0;
        for (i, _) in para.match_indices(". ") {
            let next = para[i + 2..].chars().next().unwrap_or(' ');
            if next.is_uppercase() || next == '«' {
                sentences.push(para[start..i].trim());
                start = i + 2;
            }
        }
        sentences.push(para[start..].trim().trim_end_matches('.'));
    }
    sentences
        .into_iter()
        .filter(|s| s.split_whitespace().count() >= 6)
        .skip(usize::from(skip_first))
        .take(2)
        .map(|s| {
            // La pregunta de mentira: qué palabra larga sale en la frase.
            let word = s.split_whitespace().map(|w| w.trim_matches(|c: char| !c.is_alphanumeric())).max_by_key(|w| w.chars().count());
            serde_json::json!({
                "pregunta": "¿Qué palabra sale en este dato?",
                "respuesta": word.unwrap_or("canción"),
                "otras": ["guitarra", "verano", "corazón"],
                "dato": format!("{}.", s),
                "cita": s,
            })
        })
        .collect()
}
