//! La IA en el servidor: rutas del admin («Trivia e IA», «Consultas a la IA»,
//! «Datos curiosos») y la generación en segundo plano (solo con la compu libre:
//! nunca mientras alguien canta, y nunca pasando el tope de gasto).

use crate::ai_queue::songs;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;
use taki_core::ai::{AiTask, ModelKind};
use taki_media::ai::{AiSettings, RequestFilter};
use taki_media::trivia_ai::FactPatch;

type St = State<Arc<AppState>>;

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

fn fail(e: anyhow::Error, what: &str) -> Response {
    tracing::error!(error = %format!("{e:#}"), "{what}");
    err(StatusCode::INTERNAL_SERVER_ERROR, what)
}

/// Un costo para leer: «US$ 0,00004», «US$ 0,012», «US$ 1,25».
pub fn usd(v: f64) -> String {
    let s = if v == 0.0 {
        "0".to_string()
    } else if v < 0.001 {
        format!("{v:.5}")
    } else if v < 1.0 {
        format!("{v:.3}")
    } else {
        format!("{v:.2}")
    };
    format!("US$ {}", s.replace('.', ","))
}

// ---------- rutas ----------

fn task_view(st: &AppState, task: AiTask) -> Value {
    let m = st.ai.model_for(task);
    json!({
        "task": task.as_str(),
        "model": m,
        "ready": st.ai.ready(task).err(),
    })
}

/// `GET /api/admin/ai`: todo lo de «Trivia e IA».
pub async fn status(State(st): St) -> Response {
    let res = (|| -> anyhow::Result<Value> {
        let key = st.ai.key();
        let tail = key.as_deref().map(|k| k.chars().rev().take(4).collect::<String>().chars().rev().collect::<String>());
        let (month, days) = st.ai.month()?;
        let s = st.ai.settings();
        Ok(json!({
            "key": { "configured": key.is_some(), "tail": tail, "fake": st.ai.is_fake() },
            "settings": s,
            "tasks": [task_view(&st, AiTask::Trivia), task_view(&st, AiTask::Facts), task_view(&st, AiTask::Lyrics)],
            "modelsAt": st.library.setting("ai.models_at")?,
            "modelsNote": st.library.setting("ai.models_note")?,
            "month": month,
            "days": days,
            "spent": st.ai.month_spent(),
            "coverage": st.library.trivia_ai_coverage()?,
            "running": crate::ai_queue::busy(),
        }))
    })();
    match res {
        Ok(v) => Json(v).into_response(),
        Err(e) => fail(e, "No se pudo leer la configuración de la IA"),
    }
}

/// `PUT /api/admin/ai/settings`: se guarda solo lo que viene.
pub async fn settings_put(State(st): St, Json(patch): Json<Value>) -> Response {
    let mut cur = serde_json::to_value(st.ai.settings()).unwrap_or_default();
    if let (Some(c), Some(p)) = (cur.as_object_mut(), patch.as_object()) {
        for (k, v) in p {
            c.insert(k.clone(), v.clone());
        }
    }
    let Ok(mut s) = serde_json::from_value::<AiSettings>(cur) else { return err(StatusCode::BAD_REQUEST, "Ese ajuste no vale") };
    s.cap = (s.cap * 100.0).round() / 100.0;
    if !(0.0..=1000.0).contains(&s.cap) {
        return err(StatusCode::BAD_REQUEST, "El tope va de 0 a 1000 dólares");
    }
    if !(1..=taki_core::ai::MAX_PER_HOUR).contains(&s.per_hour) {
        return err(StatusCode::BAD_REQUEST, "Las consultas por hora van de 1 a 600");
    }
    if !["local", "groq"].contains(&s.lyrics_at.as_str()) {
        return err(StatusCode::BAD_REQUEST, "Ese lugar para la letra no vale");
    }
    // El modelo tiene que servir para su tarea.
    for (id, kind) in [(&s.trivia_model, ModelKind::Text), (&s.facts_model, ModelKind::Text), (&s.lyrics_model, ModelKind::Audio)] {
        if !st.ai.model(id).is_some_and(|m| m.usable() && m.kind == kind) {
            return err(StatusCode::BAD_REQUEST, "Ese modelo no sirve para eso");
        }
    }
    let old = st.ai.settings();
    if let Err(e) = st.ai.save_settings(&s) {
        return fail(e, "No se pudo guardar");
    }
    // Groq pone el límite a cada modelo: con otro, la espera del anterior no cuenta.
    if old.trivia_model != s.trivia_model || old.facts_model != s.facts_model {
        st.ai.forget_rate();
        crate::ai_queue::wake();
    }
    if old.background_on != s.background_on || old.per_hour != s.per_hour {
        crate::ai_queue::wake();
    }
    tracing::info!(cap = s.cap, per_hour = s.per_hour, trivia = %s.trivia_model, datos = %s.facts_model, letra = %s.lyrics_at, "IA: ajustes guardados");
    Json(json!({ "settings": s })).into_response()
}

pub async fn models(State(st): St) -> Response {
    match st.ai.models() {
        Ok(m) => Json(json!({ "models": m, "at": st.library.setting("ai.models_at").ok().flatten() })).into_response(),
        Err(e) => fail(e, "No se pudo leer la lista de modelos"),
    }
}

/// `POST /api/admin/ai/models/refresh`: «Actualizar modelos».
pub async fn models_refresh(State(st): St) -> Response {
    match st.ai.refresh_models().await {
        Ok(note) => Json(json!({ "note": note })).into_response(),
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), "no pude actualizar los modelos de Groq");
            err(StatusCode::BAD_GATEWAY, "No pude traer la lista de Groq. Revisa la clave y el internet, y prueba otra vez.")
        }
    }
}

#[derive(Deserialize)]
pub struct TestBody {
    model: String,
}

/// `POST /api/admin/ai/test`: 10 preguntas de emojis con ese modelo, para ver
/// cuántas respuestas sirven (y cuánto costaron).
pub async fn test_model(State(st): St, Json(b): Json<TestBody>) -> Response {
    let all = match songs(&st) {
        Ok(s) => s,
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let (mut ok, mut done, mut cost) = (0, 0, 0.0);
    for s in all.iter().take(10) {
        let prompt = taki_core::ai::emoji_prompt(&s.title, &s.artist);
        match st.ai.chat_with(AiTask::Trivia, Some((&s.id, &s.title)), &prompt, &b.model).await {
            Ok(r) => {
                done += 1;
                if taki_core::ai::parse_emojis(&r.content).is_some() {
                    ok += 1;
                } else {
                    st.ai.reject(r.request_id, "Prueba: la respuesta no sirvió", "Vino en otro formato o con letras.");
                }
                if let Ok(Some(row)) = st.ai.request(r.request_id) {
                    cost += row.cost;
                }
            }
            Err(e) if e.title == "No se llamó a la IA" || e.title == "Ese modelo no sirve" => {
                return err(StatusCode::BAD_REQUEST, &e.text);
            }
            Err(_) => done += 1,
        }
    }
    tracing::info!(model = %b.model, ok, de = done, "IA: prueba del modelo");
    Json(json!({ "ok": ok, "total": done, "cost": cost })).into_response()
}

#[derive(Deserialize)]
pub struct ReqQ {
    #[serde(default)]
    from: String,
    #[serde(default)]
    to: String,
    #[serde(default)]
    task: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    page: usize,
}

const PER_PAGE: usize = 12;

/// `GET /api/admin/ai/requests`: la tabla de consultas.
pub async fn requests(State(st): St, Query(q): Query<ReqQ>) -> Response {
    let f = RequestFilter {
        from: Some(q.from),
        to: Some(q.to),
        task: Some(q.task),
        status: Some(q.status),
        limit: PER_PAGE,
        offset: q.page * PER_PAGE,
    };
    match st.ai.requests(&f) {
        Ok((rows, total, totals)) => Json(json!({ "items": rows, "total": total, "totals": totals, "perPage": PER_PAGE })).into_response(),
        Err(e) => fail(e, "No se pudieron leer las consultas"),
    }
}

pub async fn request(State(st): St, Path(id): Path<i64>) -> Response {
    match st.ai.request(id) {
        Ok(Some(r)) => Json(r).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Esa consulta ya no está"),
        Err(e) => fail(e, "No se pudo leer la consulta"),
    }
}

/// `POST /api/admin/ai/requests/{id}/retry`: lo vuelve a pedir.
pub async fn retry(State(st): St, Path(id): Path<i64>) -> Response {
    let r = match st.ai.request(id) {
        Ok(Some(r)) => r,
        Ok(None) => return err(StatusCode::NOT_FOUND, "Esa consulta ya no está"),
        Err(e) => return fail(e, "No se pudo leer la consulta"),
    };
    let Some(song) = r.song_id.as_deref().and_then(|sid| songs(&st).ok()?.into_iter().find(|s| s.id == sid)) else {
        return err(StatusCode::BAD_REQUEST, "Esa canción ya no está en la biblioteca");
    };
    if let Some(why) = st.ai.ready(AiTask::parse(&r.task).unwrap_or(AiTask::Trivia)).err() {
        return err(StatusCode::BAD_REQUEST, &why);
    }
    let prompt = r.prompt.unwrap_or_default();
    let done = match r.task.as_str() {
        "facts" => st.ai.gen_facts(&song).await.map(|n| n > 0),
        "trivia" if prompt.contains("\"contada\"") => st.ai.gen_retold(&song).await,
        "trivia" => st.ai.gen_emoji(&song).await,
        _ => return err(StatusCode::BAD_REQUEST, "La letra se vuelve a sacar desde la canción, en «Canciones»."),
    };
    match done {
        Ok(ok) => {
            let st2 = st.clone();
            let _ = tokio::task::spawn_blocking(move || crate::trivia::refresh_bank(&st2)).await;
            Json(json!({ "ok": ok })).into_response()
        }
        Err(e) if e.downcast_ref::<taki_media::ai::AiError>().is_some_and(|x| x.retry) => {
            err(StatusCode::TOO_MANY_REQUESTS, "Groq pidió esperar. Prueba en un rato (la cola sigue sola).")
        }
        Err(e) => fail(e, "No se pudo reintentar"),
    }
}

#[derive(Deserialize)]
pub struct GenBody {
    #[serde(default = "ten")]
    n: usize,
}
fn ten() -> usize {
    10
}

/// `POST /api/admin/ai/generate`: «Generar ahora»: lo próximo que falta pasa
/// al frente de la cola.
pub async fn generate(State(st): St, body: Option<Json<GenBody>>) -> Response {
    let n = body.map(|b| b.n).unwrap_or(10).clamp(1, 50);
    if let Some(why) = st.ai.ready(AiTask::Trivia).err() {
        return err(StatusCode::BAD_REQUEST, &why);
    }
    match crate::ai_queue::take_background(&st, n) {
        Ok(added) => Json(json!({ "started": added > 0, "added": added })).into_response(),
        Err(e) => fail(e, "No se pudo poner en la cola"),
    }
}

/// `POST /api/admin/ai/key/test`: «Probar» la clave guardada.
pub async fn key_test(State(st): St) -> Response {
    if st.ai.is_fake() {
        return Json(json!({ "ok": true })).into_response();
    }
    let Some(key) = st.ai.key() else { return err(StatusCode::BAD_REQUEST, "No hay clave guardada") };
    match taki_media::transcribe::check_groq_key(&st.http, &key).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), "la clave de Groq no funcionó");
            err(StatusCode::BAD_REQUEST, "Groq no aceptó la clave o no hay internet")
        }
    }
}

// ---------- datos curiosos ----------

#[derive(Deserialize)]
pub struct FactsQ {
    #[serde(default)]
    status: String,
    #[serde(default)]
    q: String,
    #[serde(default)]
    page: usize,
    /// Solo ese dato (desde «Ver el dato curioso»).
    id: Option<i64>,
    /// Solo los de esa canción (o `artist:<nombre>`).
    song: Option<String>,
}

const FACTS_PER_PAGE: usize = 6;

pub async fn facts(State(st): St, Query(q): Query<FactsQ>) -> Response {
    let status = if q.status.is_empty() { "pending" } else { &q.status };
    match st.library.facts_list(status, &q.q, q.id, q.song.as_deref().filter(|s| !s.is_empty()), FACTS_PER_PAGE, q.page * FACTS_PER_PAGE) {
        Ok((items, total, counts)) => {
            let cov = st.library.trivia_ai_coverage().unwrap_or_default();
            Json(json!({ "items": items, "total": total, "counts": counts, "perPage": FACTS_PER_PAGE, "coverage": cov, "running": crate::ai_queue::busy() }))
                .into_response()
        }
        Err(e) => fail(e, "No se pudieron leer los datos curiosos"),
    }
}

/// `PATCH /api/admin/trivia/facts/{id}`: aprobar, descartar, deshacer o corregir.
/// El banco se rearma después: con una biblioteca grande tarda, y la pantalla
/// tiene que responder al toque.
fn refresh_bank_later(st: &Arc<AppState>) {
    let st2 = st.clone();
    tokio::task::spawn_blocking(move || {
        if let Err(e) = crate::trivia::refresh_bank(&st2) {
            tracing::error!(error = %format!("{e:#}"), "no pude rearmar el banco tras cambiar un dato");
        }
    });
}

pub async fn fact_edit(State(st): St, Path(id): Path<i64>, Json(p): Json<FactPatch>) -> Response {
    match st.library.fact_set(id, &p) {
        Ok(true) => {
            tracing::info!(id, estado = ?p.status, corregido = p.text.is_some() || p.question.is_some(), "dato curioso actualizado");
            refresh_bank_later(&st);
            Json(json!({ "ok": true })).into_response()
        }
        Ok(false) => err(StatusCode::BAD_REQUEST, "No hay nada que cambiar"),
        Err(e) => fail(e, "No se pudo guardar el dato"),
    }
}

/// Varios datos a la vez (los que se marcaron en el admin).
#[derive(Debug, serde::Deserialize)]
pub struct FactsBulk {
    ids: Vec<i64>,
    status: String,
}

/// Cuántos datos se pueden cambiar en un pedido (una página llena varias veces).
const BULK_MAX: usize = 500;

pub async fn facts_bulk(State(st): St, Json(b): Json<FactsBulk>) -> Response {
    if b.ids.is_empty() || b.ids.len() > BULK_MAX {
        return err(StatusCode::BAD_REQUEST, "Elige de 1 a 500 datos");
    }
    if !["pending", "ok", "no"].contains(&b.status.as_str()) {
        return err(StatusCode::BAD_REQUEST, "No sé qué hacer con esos datos");
    }
    match st.library.facts_set_status(&b.ids, &b.status) {
        Ok(n) => {
            tracing::info!(datos = n, estado = %b.status, "datos curiosos cambiados de una vez");
            if n > 0 {
                refresh_bank_later(&st);
            }
            Json(json!({ "ok": true, "changed": n })).into_response()
        }
        Err(e) => fail(e, "No se pudieron guardar los datos"),
    }
}
