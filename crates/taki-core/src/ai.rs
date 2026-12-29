//! Lo que Taki le pide a la IA (Groq) para la trivia, sin red: los textos que
//! se mandan, cómo se revisa lo que vuelve, la tabla de precios y el costo.
//!
//! La IA nunca inventa una respuesta: transforma algo cuya respuesta ya sabemos
//! (el título en emojis, una línea contada raro) o resume un texto de la fuente
//! con la frase exacta que lo respalda, y Taki revisa que esa frase esté.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Para qué se le pidió algo a la IA.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum AiTask {
    /// Preguntas (emojis, letra contada raro).
    Trivia,
    /// Resumir datos curiosos de Wikipedia.
    Facts,
    /// Sacar la letra del audio.
    Lyrics,
}

impl AiTask {
    pub const ALL: [AiTask; 3] = [Self::Trivia, Self::Facts, Self::Lyrics];
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Trivia => "trivia",
            Self::Facts => "facts",
            Self::Lyrics => "lyrics",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.as_str() == s)
    }
}

/// Modelos por defecto (los recomendados).
pub const DEFAULT_TEXT_MODEL: &str = "openai/gpt-oss-20b";
pub const DEFAULT_AUDIO_MODEL: &str = "whisper-large-v3-turbo";
/// Tope de gasto al mes si nadie lo cambió (US$).
pub const DEFAULT_CAP_USD: f64 = 2.0;

// ---------- costo y tope ----------

/// Costo de una consulta de texto (precios en US$ por millón de tokens).
pub fn text_cost(price_in: f64, price_out: f64, tokens_in: u64, tokens_out: u64) -> f64 {
    (tokens_in as f64 * price_in + tokens_out as f64 * price_out) / 1e6
}

/// Groq cobra el audio por hora, con un mínimo de 10 s por consulta.
pub fn audio_cost(per_hour: f64, secs: f64) -> f64 {
    secs.max(10.0) / 3600.0 * per_hour
}

/// ¿Se puede gastar otra consulta? Con tope 0 (o menos) la IA está apagada.
pub fn can_spend(spent: f64, cap: f64) -> bool {
    cap > 0.0 && spent < cap
}

// ---------- modelos y precios ----------

/// Qué hace un modelo. Groq no lo dice: se sabe por el nombre.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ModelKind {
    Text,
    Audio,
    /// Voz (orpheus) o moderación (prompt-guard, safeguard): no sirven para la trivia.
    Other,
}

pub fn kind_of(id: &str) -> ModelKind {
    let id = id.to_lowercase();
    if id.contains("whisper") {
        ModelKind::Audio
    } else if ["orpheus", "guard", "safeguard", "tts", "playai"].iter().any(|k| id.contains(k)) {
        ModelKind::Other
    } else {
        ModelKind::Text
    }
}

/// Nota de calidad de Taki (1–5), por el tamaño del modelo. No es de Groq.
pub fn quality_of(id: &str) -> u8 {
    let id = id.to_lowercase();
    if kind_of(&id) == ModelKind::Audio {
        return if id.contains("turbo") { 3 } else { 4 };
    }
    // El tamaño en miles de millones (el número antes de la «b»: 20b, 120b, 27b).
    let size = id
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '.')
        .filter_map(|p| p.strip_suffix('b').and_then(|n| n.parse::<f64>().ok()))
        .fold(0.0f64, f64::max);
    match size {
        s if s >= 100.0 => 4,
        s if s >= 60.0 => 4,
        s if s >= 25.0 => 4,
        s if s >= 15.0 => 3,
        s if s > 0.0 => 2,
        // Sin tamaño en el nombre (modelos nuevos grandes): 4.
        _ => 4,
    }
}

/// Una fila de la tabla de modelos de Groq (`console.groq.com/docs/models.md`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PriceRow {
    pub id: String,
    pub name: String,
    /// Tokens por segundo, si lo dice.
    pub tps: Option<u32>,
    /// US$ por millón de tokens.
    pub price_in: Option<f64>,
    pub price_out: Option<f64>,
    /// US$ por hora de audio.
    pub per_hour: Option<f64>,
    /// En la tabla de «vista previa».
    pub preview: bool,
}

fn money_after(s: &str, at: usize) -> Option<f64> {
    let rest = &s[at..];
    let end = rest.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',')).unwrap_or(rest.len());
    rest[..end].replace(',', "").parse().ok()
}

/// Lee las tablas de modelos de Groq. Tolera cambios chicos: busca las filas con
/// un link a `/docs/model/<id>` y saca de la celda de precio lo que haya.
pub fn parse_price_table(md: &str) -> Vec<PriceRow> {
    let mut out: Vec<PriceRow> = vec![];
    let mut preview = false;
    for line in md.lines() {
        let low = line.to_lowercase();
        if line.trim_start().starts_with('#') {
            if low.contains("preview") {
                preview = true;
            } else if low.contains("production") {
                preview = false;
            } else if low.contains("deprecat") {
                // Lo que sigue ya no se usa.
                preview = false;
            }
            continue;
        }
        if !line.trim_start().starts_with('|') {
            continue;
        }
        let cells: Vec<&str> = line.split('|').map(str::trim).collect();
        // Celda 1: el modelo.
        let Some(model) = cells.get(1) else { continue };
        let Some(at) = model.find("/docs/model/") else { continue };
        let tail = &model[at + "/docs/model/".len()..];
        let link_id = tail.split(')').next().unwrap_or("").trim();
        if link_id.is_empty() {
            continue;
        }
        // El id va pegado al final de la celda (después del link y una etiqueta
        // como «Enterprise»). Si el link no trae el dueño («openai/»), se toma de ahí.
        let after = tail.split_once(')').map(|(_, r)| r.trim()).unwrap_or("");
        let id = match after.strip_suffix(link_id).and_then(|h| h.strip_suffix('/')) {
            Some(head) => {
                let owner: String =
                    head.chars().rev().take_while(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-_.".contains(*c)).collect();
                let owner: String = owner.chars().rev().collect();
                if owner.is_empty() {
                    link_id.to_string()
                } else {
                    format!("{owner}/{link_id}")
                }
            }
            None => link_id.to_string(),
        };
        // «[![Dueño](imagen)Nombre](/docs/model/…)»: el nombre va entre «)» y «](».
        let name =
            model[..model.find("](/docs/model/").unwrap_or(0)].rsplit(')').next().unwrap_or("").trim_start_matches('[').trim().to_string();
        let tps = cells.get(2).and_then(|c| c.replace(',', "").trim().parse::<u32>().ok());
        let price = cells.get(3).copied().unwrap_or("");
        let pl = price.to_lowercase();
        let mut row = PriceRow { id, name, tps, price_in: None, price_out: None, per_hour: None, preview };
        if pl.contains("per hour") {
            row.per_hour = price.find('$').and_then(|i| money_after(price, i + 1));
        } else if pl.contains("input") {
            let dollars: Vec<usize> = price.match_indices('$').map(|(i, _)| i + 1).collect();
            row.price_in = dollars.first().and_then(|&i| money_after(price, i));
            row.price_out = dollars.get(1).and_then(|&i| money_after(price, i));
        }
        if !out.iter().any(|r| r.id == row.id) {
            out.push(row);
        }
    }
    out
}

// ---------- lo que se le pide ----------

pub const SYSTEM: &str =
    "Eres el ayudante de Taki, un karaoke en casa. Respondes SOLO con un objeto JSON válido, sin texto antes ni después.";

pub fn emoji_prompt(title: &str, artist: &str) -> String {
    format!(
        "Convierte el título de la canción «{title}» ({artist}) en 2 a 5 emojis que lo cuenten, para adivinarlo en una trivia. \
         No uses letras, números ni banderas que deletreen palabras. Responde solo JSON: {{\"emojis\": \"...\"}}"
    )
}

/// Cuántas canciones van en una tanda de emojis o letra contada. Groq cuenta
/// consultas por día: una tanda de 20 gasta una, no veinte.
pub const BATCH: usize = 20;

/// Lo que dice que un pedido es una tanda (para reservar más salida).
pub const BATCH_MARK: &str = "\"items\"";

/// Cuántas opciones falsas se piden para cada pregunta de emojis.
pub const LOOKALIKES: usize = 3;

/// Una canción de una tanda: lo que le falta (emojis, una línea contada o las dos).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BatchSong<'a> {
    pub title: &'a str,
    pub artist: &'a str,
    pub emojis: bool,
    /// La línea de la letra que hay que contar raro, si le falta.
    pub line: Option<&'a str>,
}

/// Emojis y letra contada de varias canciones en una sola consulta. Para que la
/// pregunta de emojis no sea obvia, el modelo también elige de `pool` (títulos
/// de la biblioteca) los que alguien podría confundir: esas son las opciones falsas.
pub fn trivia_batch_prompt(songs: &[BatchSong], pool: &[&str]) -> String {
    let list: String = songs
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let mut l = format!("{}. «{}» ({})", i + 1, s.title, s.artist);
            if s.emojis {
                l.push_str(" · Pide: emojis");
            }
            if let Some(line) = s.line {
                l.push_str(&format!(" · Línea: «{line}»"));
            }
            l + "\n"
        })
        .collect();
    let any_emoji = songs.iter().any(|s| s.emojis);
    let any_line = songs.iter().any(|s| s.line.is_some());
    let mut rules = String::new();
    if any_emoji {
        rules.push_str(&format!(
            "- Si dice «Pide: emojis»: convierte su título en 2 a 5 emojis que lo cuenten, para adivinarlo en una trivia \
             (en «emojis»). No uses letras, números ni banderas que deletreen palabras. Además, elige de «Opciones» \
             {LOOKALIKES} títulos que alguien podría confundir con esos mismos emojis (que también encajen un poco), para que \
             la respuesta no sea obvia (en «parecidas»). Cópialos tal cual y nunca pongas el título de la misma canción.\n"
        ));
    }
    if any_line {
        rules.push_str(
            "- Si trae «Línea»: cuéntala con otras palabras, en español, de forma literal y graciosa (como si la explicara \
             alguien muy serio), en máximo 18 palabras (en «contada»). No uses ninguna palabra del título de su canción ni \
             palabras de la línea original de más de 3 letras.\n",
        );
    }
    let opts: String =
        if any_emoji { format!("\nOpciones:\n{}", pool.iter().map(|t| format!("- {t}\n")).collect::<String>()) } else { String::new() };
    let mut shape = vec!["\"n\": 1".to_string()];
    if any_emoji {
        shape.push("\"emojis\": \"...\", \"parecidas\": [\"...\", \"...\", \"...\"]".into());
    }
    if any_line {
        shape.push("\"contada\": \"...\"".into());
    }
    format!(
        "Para cada canción de la lista haz solo lo que pide:\n{rules}\nLista:\n{list}{opts}\n\
         Responde solo JSON, un elemento por canción con su número: {{{BATCH_MARK}: [{{{}}}]}}",
        shape.join(", ")
    )
}

/// Cuántas canciones van en una tanda de datos curiosos: cada una lleva su texto.
pub const FACTS_BATCH: usize = 3;

/// Cómo se pide cada dato: la pregunta corta con cuatro opciones (como en un
/// concurso de la tele), el dato para contarlo al revelar y la cita que lo
/// respalda. Antes era la oración de Wikipedia con un detalle cambiado y
/// «¿verdadero o falso?»: salía larga y se notaba copiada.
const QUIZ_RULES: &str = "Para cada dato escribe:\n\
- «pregunta»: una pregunta corta (máximo 14 palabras) como en un concurso de trivia en una fiesta, en español \
de Ecuador, con tuteo, que termine en «?». Que suene natural y divertida, no copiada de una enciclopedia. \
Ejemplos del tono: «¿En qué país se grabó el video de esta canción?», «¿Cuántas semanas fue número uno?», \
«¿Con quién la cantó a dúo?», «¿Qué instrumento tocaba de niña?». No pongas la respuesta en la pregunta.\n\
- «respuesta»: la respuesta correcta, de 1 a 5 palabras, sacada del texto.\n\
- «otras»: 3 respuestas falsas pero creíbles, del mismo tipo y largo que la correcta (si es un año, otros años \
cercanos; si es un país, otros países), distintas entre sí.\n\
- «dato»: el dato en una oración corta (máximo 22 palabras), para contarlo después de responder.\n\
- «cita»: la frase EXACTA del texto que lo respalda (tal cual, de 5 a 30 palabras).\n\
Usa SOLO lo que dice el texto: si no lo dice, no lo pongas.";

/// Lo que devuelve cada dato (dentro de `"datos"`).
const QUIZ_SHAPE: &str =
    "{\"pregunta\": \"...?\", \"respuesta\": \"...\", \"otras\": [\"...\", \"...\", \"...\"], \"dato\": \"...\", \"cita\": \"...\"}";

/// Datos curiosos de varias canciones en una consulta: (título, artista, texto).
/// Los textos ya vienen recortados a lo curioso (`extract::pick_sentences`).
pub fn facts_batch_prompt(items: &[(&str, &str, &str)]) -> String {
    let texts: String = items.iter().enumerate().map(|(i, (t, a, src))| format!("### {}. «{t}» de {a}\n{src}\n\n", i + 1)).collect();
    format!(
        "Estos son trozos de Wikipedia, uno por canción. Para cada canción saca de 1 a 3 datos curiosos sobre ella (o su \
         disco) que sirvan para una trivia, cada uno de SU texto. {QUIZ_RULES}\n\
         Si su texto no habla de la canción ni de su disco, pon \"datos\": [].\n\n{texts}\
         Responde solo JSON, un elemento por canción con su número: \
         {{{BATCH_MARK}: [{{\"n\": 1, \"datos\": [{QUIZ_SHAPE}]}}]}}"
    )
}

/// Los datos de cada canción de la tanda, en orden (vacío si no vinieron).
pub fn parse_facts_batch(content: &str, n: usize) -> Option<Vec<Vec<RawFact>>> {
    let items = batch_of(content)?;
    let mut out: Vec<Option<Vec<RawFact>>> = vec![None; n];
    for (i, it) in placed(&items, n) {
        if out[i].is_some() {
            continue;
        }
        if let Some(d) = it.get("datos") {
            out[i] = Some(facts_in(d));
        }
    }
    Some(out.into_iter().map(Option::unwrap_or_default).collect())
}

pub fn retold_prompt(line: &str, title: &str) -> String {
    format!(
        "Esta es una línea de una canción: «{line}». Cuéntala con otras palabras, en español, de forma literal y graciosa \
         (como si la explicara alguien muy serio), en máximo 18 palabras. No uses ninguna palabra del título «{title}» ni \
         palabras de la línea original de más de 3 letras. Responde solo JSON: {{\"contada\": \"...\"}}"
    )
}

pub fn facts_prompt(title: &str, artist: &str, source: &str) -> String {
    format!(
        "Este es un texto de Wikipedia. Saca de 1 a 3 datos curiosos sobre la canción «{title}» de {artist} (o su disco) \
         que sirvan para una trivia. {QUIZ_RULES}\n\
         Si el texto no habla de la canción ni de su disco, responde {{\"datos\": []}}. \
         Responde solo JSON: {{\"datos\": [{QUIZ_SHAPE}]}}\n\nTexto:\n{source}"
    )
}

/// Datos curiosos del artista (no de una canción), desde su página.
pub fn artist_facts_prompt(artist: &str, source: &str) -> String {
    format!(
        "Este es un texto de Wikipedia sobre {artist}. Saca de 1 a 3 datos curiosos sobre {artist} (su vida, su carrera, \
         sus récords) que sirvan para una trivia en una fiesta. {QUIZ_RULES}\n\
         Si el texto no habla de {artist} como músico, responde {{\"datos\": []}}. \
         Responde solo JSON: {{\"datos\": [{QUIZ_SHAPE}]}}\n\nTexto:\n{source}"
    )
}

// ---------- límites de Groq ----------

/// Lo que Groq dice en cada respuesta (`x-ratelimit-*`): las consultas son por
/// día y los tokens por minuto.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RateInfo {
    pub req_limit: Option<u64>,
    pub req_left: Option<u64>,
    /// Segundos hasta que se renuevan las consultas del día.
    pub req_reset_s: Option<f64>,
    pub tok_limit: Option<u64>,
    pub tok_left: Option<u64>,
    /// Segundos hasta que se renuevan los tokens del minuto.
    pub tok_reset_s: Option<f64>,
}

/// «2m59.56s», «7.66s», «1h2m», «320ms» → segundos.
pub fn parse_reset(s: &str) -> Option<f64> {
    let s = s.trim();
    if let Ok(v) = s.parse::<f64>() {
        return Some(v);
    }
    let (mut total, mut num, mut any) = (0.0, String::new(), false);
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() || c == '.' {
            num.push(c);
            continue;
        }
        let v: f64 = num.parse().ok()?;
        num.clear();
        let unit = match c {
            'h' => 3600.0,
            'm' if chars.peek() == Some(&'s') => {
                chars.next();
                0.001
            }
            'm' => 60.0,
            's' => 1.0,
            _ => return None,
        };
        total += v * unit;
        any = true;
    }
    (any && num.is_empty()).then_some(total)
}

/// ¿Cuánto esperar antes de mandar una consulta de `need` tokens? Nada si
/// alcanza o si Groq no dijo cuánto queda.
pub fn wait_for_tokens(info: &RateInfo, need: u64) -> Option<f64> {
    let left = info.tok_left?;
    (left < need).then(|| info.tok_reset_s.unwrap_or(60.0).max(1.0))
}

/// Parte de las consultas del día que se guarda para lo que pide el administrador.
pub const RESERVE: f64 = 0.2;

/// Consultas por hora de lo de segundo plano si no se configuró otra cosa: 720
/// al día, que en el plan gratis (1.000) deja margen para lo que pides tú.
pub const DEFAULT_PER_HOUR: u32 = 30;
/// Tope del ajuste: más rápido choca con el límite por minuto de Groq.
pub const MAX_PER_HOUR: u32 = 600;

/// Por qué lo de segundo plano espera antes de la próxima consulta.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Pace {
    /// Va al ritmo configurado (consultas por hora): parejo, sin ráfagas.
    Drip(f64),
    /// Solo queda la reserva: lo de segundo plano para hasta que se renueven.
    Reserve(f64),
}

/// Antes de una consulta de segundo plano: `None` si puede ir ya. Va parejo,
/// una cada `3600 / per_hour` s (así no hay ráfagas que terminan en «429» ni
/// goteos lentos), y la reserva del día queda para el administrador.
/// `since_last_s`: segundos desde la última consulta de segundo plano.
pub fn background_pace(info: &RateInfo, since_last_s: f64, per_hour: u32) -> Option<Pace> {
    let every = 3600.0 / per_hour.clamp(1, MAX_PER_HOUR) as f64;
    if let (Some(limit), Some(left)) = (info.req_limit, info.req_left) {
        let reserve = ((limit as f64 * RESERVE).ceil() as u64).max(1);
        if limit > 0 && left <= reserve {
            return Some(Pace::Reserve((86_400.0 / limit as f64).max(60.0)));
        }
    }
    (since_last_s < every).then_some(Pace::Drip(every - since_last_s))
}

/// ¿Esa espera es por el límite del día (y no del minuto)?
pub fn is_daily(info: &RateInfo, retry_after_s: f64) -> bool {
    info.req_left == Some(0) || retry_after_s > 120.0
}

// ---------- lo que vuelve ----------

/// El JSON de una respuesta (sin bloques de código ni texto alrededor).
pub fn extract_json(content: &str) -> Option<serde_json::Value> {
    crate::ai_json::parse(content)
}

/// Emojis válidos: sin letras ni números, y no muchos.
pub fn parse_emojis(content: &str) -> Option<String> {
    check_emojis(crate::ai_json::field(&extract_json(content)?, "emojis")?)
}

fn check_emojis(e: &str) -> Option<String> {
    let e = e.trim().to_string();
    let n = e.chars().filter(|c| !c.is_whitespace() && *c != '\u{fe0f}' && *c != '\u{200d}').count();
    if e.is_empty() || n > 16 || e.chars().any(|c| c.is_alphanumeric()) {
        return None;
    }
    Some(e)
}

fn words(s: &str) -> Vec<String> {
    crate::genre::fold(s).split(|c: char| !c.is_alphanumeric()).filter(|w| w.chars().count() > 3).map(String::from).collect()
}

/// La línea contada raro: que no regale el título ni copie la línea.
pub fn parse_retold(content: &str, title: &str, line: &str) -> Option<String> {
    check_retold(crate::ai_json::field(&extract_json(content)?, "contada")?, title, line)
}

/// Las respuestas de una tanda, en el orden de la lista: `None` en la que no
/// vino o no sirvió. `None` del todo si la respuesta no era la lista pedida.
fn batch_items<'a>(
    content: &str,
    n: usize,
    field: &str,
    check: impl Fn(usize, &str) -> Option<String> + 'a,
) -> Option<Vec<Option<String>>> {
    let items = batch_of(content)?;
    let mut out = vec![None; n];
    for (i, it) in placed(&items, n) {
        if out[i].is_some() {
            continue;
        }
        if let Some(text) = it.get(field).and_then(|x| x.as_str()) {
            out[i] = check(i, text);
        }
    }
    Some(out)
}

/// Los elementos de una tanda, aunque vengan revueltos (ver `ai_json`). `None`
/// si no hay ninguno: la respuesta no era una tanda.
fn batch_of(content: &str) -> Option<Vec<serde_json::Map<String, serde_json::Value>>> {
    let items = crate::ai_json::items(&extract_json(content)?);
    (!items.is_empty()).then_some(items)
}

/// Cada elemento con el lugar que le toca (0 a `n`-1): por su número y, si no lo
/// trae (o es de otra canción), por su lugar en la lista.
fn placed(items: &[serde_json::Map<String, serde_json::Value>], n: usize) -> Vec<(usize, &serde_json::Map<String, serde_json::Value>)> {
    items
        .iter()
        .enumerate()
        .filter_map(|(pos, it)| {
            let i = crate::ai_json::item_number(it).filter(|x| (1..=n).contains(x)).map(|x| x - 1).unwrap_or(pos);
            (i < n).then_some((i, it))
        })
        .collect()
}

/// Emojis de una canción y las opciones falsas que eligió el modelo.
#[derive(Debug, Clone, PartialEq)]
pub struct EmojiPick {
    pub emojis: String,
    /// Títulos de `pool`, tal como están en la biblioteca (pueden ser menos de 3).
    pub lookalikes: Vec<String>,
}

/// `titles`: los de la tanda, en orden; `pool`: los que podía elegir como parecidos.
pub fn parse_emoji_batch(content: &str, titles: &[&str], pool: &[&str]) -> Option<Vec<Option<EmojiPick>>> {
    let emojis = batch_items(content, titles.len(), "emojis", |_, t| check_emojis(t))?;
    let items = batch_of(content)?;
    let key = crate::genre::fold;
    Some(
        emojis
            .into_iter()
            .enumerate()
            .map(|(i, e)| {
                let emojis = e?;
                // Sus parecidos: los del elemento con su número (o en su lugar).
                let it = items
                    .iter()
                    .find(|it| crate::ai_json::item_number(it) == Some(i + 1))
                    .or_else(|| items.get(i).filter(|it| it.get("n").is_none()));
                let mut lookalikes: Vec<String> = vec![];
                for t in it.and_then(|it| it.get("parecidas")).and_then(|x| x.as_array()).into_iter().flatten() {
                    let Some(t) = t.as_str() else { continue };
                    // Solo títulos que de verdad están en la lista, y nunca el suyo.
                    let Some(real) = pool.iter().find(|p| key(p) == key(t)) else { continue };
                    if key(real) != key(titles[i]) && !lookalikes.iter().any(|l| key(l) == key(real)) && lookalikes.len() < LOOKALIKES {
                        lookalikes.push(real.to_string());
                    }
                }
                Some(EmojiPick { emojis, lookalikes })
            })
            .collect(),
    )
}

/// `items`: (línea, título) en el orden en que se pidieron.
pub fn parse_retold_batch(content: &str, items: &[(&str, &str)]) -> Option<Vec<Option<String>>> {
    batch_items(content, items.len(), "contada", |i, t| check_retold(t, items[i].1, items[i].0))
}

fn check_retold(t: &str, title: &str, line: &str) -> Option<String> {
    let t = t.trim().trim_matches(['«', '»', '"']).trim().to_string();
    if t.is_empty() || t.split_whitespace().count() > 30 {
        return None;
    }
    let got = words(&t);
    let banned: Vec<String> = words(title).into_iter().chain(words(line)).collect();
    if got.iter().any(|w| banned.contains(w)) {
        return None;
    }
    Some(t)
}

/// Un dato curioso tal como lo devolvió la IA.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct RawFact {
    pub dato: String,
    pub cita: String,
    /// La versión falsa de `dato` (los datos de antes: «¿verdadero o falso?»).
    #[serde(default)]
    pub falso: String,
    #[serde(default)]
    pub pregunta: String,
    #[serde(default)]
    pub respuesta: String,
    #[serde(default)]
    pub otras: Vec<String>,
}

/// Cuántas palabras puede tener la pregunta (un poco más de lo que se pide).
pub const QUIZ_MAX_WORDS: usize = 18;
/// Cuántas palabras puede tener una opción.
pub const QUIZ_MAX_OPTION_WORDS: usize = 7;

/// La pregunta de un dato si sirve para jugar: corta, que termine en «?», sin la
/// respuesta adentro y con tres opciones falsas distintas de la correcta. Si no
/// sirve, el dato se guarda igual (se puede corregir en el admin), sin pregunta.
pub fn check_quiz(f: &RawFact) -> Option<crate::trivia::FactQuiz> {
    let clean = |t: &str| {
        t.trim().trim_end_matches('.').trim_matches(|c| c == '«' || c == '»' || c == '"').trim().trim_end_matches('.').to_string()
    };
    let mut question = f.pregunta.trim().to_string();
    if question.is_empty() || question.split_whitespace().count() > QUIZ_MAX_WORDS {
        return None;
    }
    if !question.ends_with('?') {
        return None;
    }
    if !question.starts_with('¿') {
        question.insert(0, '¿');
    }
    let answer = clean(&f.respuesta);
    let fits = |t: &str| !t.is_empty() && t.split_whitespace().count() <= QUIZ_MAX_OPTION_WORDS;
    if !fits(&answer) {
        return None;
    }
    // Para comparar: sin tildes ni mayúsculas, solo letras y números.
    let key = |t: &str| crate::genre::fold(t).split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    // La respuesta no puede estar en la pregunta (sería regalarla).
    if key(&answer).is_empty() || format!(" {} ", key(&question)).contains(&format!(" {} ", key(&answer))) {
        return None;
    }
    let mut wrong: Vec<String> = vec![];
    for o in f.otras.iter().map(|o| clean(o)) {
        if fits(&o) && !key(&o).is_empty() && key(&o) != key(&answer) && !wrong.iter().any(|w| key(w) == key(&o)) {
            wrong.push(o);
        }
    }
    if wrong.len() < 3 {
        return None;
    }
    wrong.truncate(3);
    Some(crate::trivia::FactQuiz { question, answer, wrong })
}

pub fn parse_facts(content: &str) -> Option<Vec<RawFact>> {
    let v = extract_json(content)?;
    // `{"datos": […]}`, o eso mismo dentro de una lista o de `items`.
    let d = match v.get("datos") {
        Some(d) => d.clone(),
        None => crate::ai_json::items(&v).into_iter().find_map(|mut it| it.remove("datos"))?,
    };
    Some(facts_in(&d))
}

/// Los datos de una lista, uno por uno: uno vacío o mal armado se salta sin
/// perder los demás (antes, uno solo tumbaba la respuesta entera).
fn facts_in(d: &serde_json::Value) -> Vec<RawFact> {
    d.as_array()
        .into_iter()
        .flatten()
        .filter_map(|f| serde_json::from_value::<RawFact>(f.clone()).ok())
        .filter(|f| !f.dato.trim().is_empty() && !f.cita.trim().is_empty())
        .take(3)
        .collect()
}

/// Normaliza para comparar citas: minúsculas, sin tildes, comillas iguales y un
/// solo espacio. Devuelve el texto y, por cada carácter, dónde estaba (bytes).
fn norm_map(s: &str) -> (Vec<char>, Vec<usize>) {
    let mut out = vec![];
    let mut at = vec![];
    let mut space = true;
    for (i, c) in s.char_indices() {
        let c = match c {
            '«' | '»' | '“' | '”' | '„' | '"' | '\'' | '‘' | '’' => continue,
            c if c.is_whitespace() => ' ',
            c => c,
        };
        if c == ' ' {
            if space {
                continue;
            }
            space = true;
        } else {
            space = false;
        }
        for f in crate::genre::fold(&c.to_string()).chars() {
            out.push(f);
            at.push(i);
        }
    }
    while out.last() == Some(&' ') {
        out.pop();
        at.pop();
    }
    (out, at)
}

/// Dónde está la cita en el texto (rango en bytes), sin importar mayúsculas,
/// tildes, comillas ni espacios. `None` si la IA no la copió de verdad.
pub fn find_quote(source: &str, quote: &str) -> Option<(usize, usize)> {
    let (q, _) = norm_map(quote.trim().trim_end_matches(['.', '…']));
    if q.len() < 12 {
        return None;
    }
    let (s, at) = norm_map(source);
    let pos = s.windows(q.len()).position(|w| w == q.as_slice())?;
    let start = at[pos];
    let last = at[pos + q.len() - 1];
    let end = last + source[last..].chars().next().map(char::len_utf8).unwrap_or(1);
    Some((start, end))
}

/// La cita en su contexto: (antes, la cita, después), con unas palabras de cada lado.
pub fn quote_context(source: &str, range: (usize, usize)) -> (String, String, String) {
    let (a, b) = range;
    let before = &source[..a];
    let after = &source[b..];
    // Unas palabras antes (hasta ~100 bytes, sin cruzar un salto de línea).
    let mut from = before.len().saturating_sub(100);
    while !before.is_char_boundary(from) {
        from += 1;
    }
    if from > 0 {
        from = before[from..].find(' ').map(|i| from + i + 1).unwrap_or(from);
    }
    if let Some(nl) = before[from..].rfind('\n') {
        from += nl + 1;
    }
    let to = after.find(['.', '\n']).map(|i| i + 1).unwrap_or(after.len()).min(160);
    let to = (0..=to).rev().find(|&i| after.is_char_boundary(i)).unwrap_or(0);
    let pre = &before[from..];
    let cut = from > 0 && !before[..from].ends_with('\n');
    let pre = if cut && !pre.is_empty() { format!("…{pre}") } else { pre.to_string() };
    (pre, source[a..b].to_string(), after[..to].trim_end().to_string())
}

/// La sección de Wikipedia donde está `at` (por los títulos «== Ventas ==»).
pub fn section_at(source: &str, at: usize) -> Option<String> {
    source[..at]
        .lines()
        .rev()
        .find(|l| l.trim_start().starts_with("==") && l.trim_end().ends_with("=="))
        .map(|l| l.trim().trim_matches('=').trim().to_string())
}

#[cfg(test)]
#[path = "ai_tests.rs"]
mod tests;
