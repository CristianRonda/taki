//! Buscar canciones en YouTube por nombre y escuchar un pedazo antes de
//! elegirla. Lo usan el celular («Agregar») y el admin («Agregar canciones»).
//!
//! - `GET /api/youtube/search?q=` → `{results, error?}`: las de YouTube ya
//!   ordenadas (solo música) y, en cada una, `inLibrary` si ya la tienes (por
//!   el id del video o por artista y título): así no se vuelve a bajar.
//! - `GET /api/youtube/preview/{id}` → el audio del video, pasando por esta
//!   compu (la dirección de YouTube vence y está atada a nuestra IP), con
//!   `Range` para que el celular salte al pedazo que quiere oír.

use crate::state::AppState;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use taki_core::protocol::LibraryMatch;
use taki_media::ytsearch::Found;

/// Lo que ya se buscó (10 min) y las direcciones de audio (5 h; vencen a las 6).
const SEARCH_TTL: Duration = Duration::from_secs(600);
const AUDIO_TTL: Duration = Duration::from_secs(5 * 3600);
/// Más que esto y se muestra solo la biblioteca con un aviso.
const SEARCH_TIMEOUT: Duration = Duration::from_secs(8);
/// YouTube pidió confirmar que no somos un robot: un respiro antes de volver.
const BACK_OFF: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct YoutubeCache {
    searches: Mutex<HashMap<String, (Instant, Vec<Found>)>>,
    audio: Mutex<HashMap<String, (Instant, String)>>,
    paused_until: Mutex<Option<Instant>>,
}

#[derive(Deserialize)]
pub struct SearchQ {
    q: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Result_ {
    #[serde(flatten)]
    found: Found,
    in_library: Option<LibraryMatch>,
}

fn key(q: &str) -> String {
    taki_media::library::fold(q).split_whitespace().collect::<Vec<_>>().join(" ")
}

pub async fn search(State(st): State<Arc<AppState>>, Query(SearchQ { q }): Query<SearchQ>) -> Response {
    let k = key(&q);
    if k.chars().count() < 3 {
        return Json(json!({ "results": [] })).into_response();
    }
    let cached = {
        let mut m = st.youtube.searches.lock().unwrap();
        m.retain(|_, (at, _)| at.elapsed() < SEARCH_TTL);
        m.get(&k).map(|(_, r)| r.clone())
    };
    let found = match cached {
        Some(r) => r,
        None => {
            if st.youtube.paused_until.lock().unwrap().is_some_and(|t| Instant::now() < t) {
                return Json(json!({ "results": [], "error": "YouTube no está respondiendo. Intenta en un minuto." })).into_response();
            }
            match tokio::time::timeout(SEARCH_TIMEOUT, st.pipeline.search(&q)).await {
                Ok(Ok(r)) => {
                    let mut m = st.youtube.searches.lock().unwrap();
                    if m.len() > 200 {
                        m.clear();
                    }
                    m.insert(k, (Instant::now(), r.clone()));
                    r
                }
                Ok(Err(e)) => {
                    let detail = format!("{e:#}");
                    tracing::error!(q, error = %detail, "no se pudo buscar en YouTube");
                    let msg = if detail.contains("No encuentro yt-dlp") {
                        "Para buscar en YouTube hace falta yt-dlp: ábrelo en el Doctor y toca «Instalar»."
                    } else if detail.contains("not a bot") || detail.contains("429") {
                        *st.youtube.paused_until.lock().unwrap() = Some(Instant::now() + BACK_OFF);
                        "YouTube no está respondiendo. Intenta en un minuto."
                    } else {
                        "No pude buscar en YouTube. Revisa la conexión a internet."
                    };
                    return Json(json!({ "results": [], "error": msg })).into_response();
                }
                Err(_) => {
                    tracing::warn!(q, "la búsqueda en YouTube tardó demasiado");
                    return Json(json!({ "results": [], "error": "YouTube está lento. Intenta otra vez." })).into_response();
                }
            }
        }
    };
    // Lo que ya tienes se marca (siempre al día: la biblioteca cambia).
    let results: Vec<Result_> = found
        .into_iter()
        .map(|f| {
            let in_library = st.library.already_have(&f.id, &f.artist, &f.title).unwrap_or_else(|e| {
                tracing::warn!(error = %format!("{e:#}"), "no se pudo revisar la biblioteca");
                None
            });
            Result_ { found: f, in_library }
        })
        .collect();
    Json(json!({ "results": results })).into_response()
}

fn valid_id(id: &str) -> bool {
    id.len() == 11 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub async fn preview(State(st): State<Arc<AppState>>, Path(id): Path<String>, headers: HeaderMap) -> Response {
    let nope = |code: StatusCode, msg: &str| (code, Json(json!({ "error": msg }))).into_response();
    if !valid_id(&id) {
        return nope(StatusCode::BAD_REQUEST, "Ese video no existe");
    }
    let cached = {
        let mut m = st.youtube.audio.lock().unwrap();
        m.retain(|_, (at, _)| at.elapsed() < AUDIO_TTL);
        m.get(&id).map(|(_, u)| u.clone())
    };
    let url = match cached {
        Some(u) => u,
        None => match st.pipeline.audio_url(&id).await {
            Ok(Some(u)) => {
                st.youtube.audio.lock().unwrap().insert(id.clone(), (Instant::now(), u.clone()));
                u
            }
            Ok(None) => return nope(StatusCode::NOT_FOUND, "Aquí no se puede escuchar antes"),
            Err(e) => {
                tracing::error!(id, error = %format!("{e:#}"), "no se pudo preparar el pedazo para escuchar");
                return nope(StatusCode::BAD_GATEWAY, "No se pudo escuchar este video");
            }
        },
    };
    let mut req = st.http.get(&url);
    if let Some(r) = headers.get(header::RANGE) {
        req = req.header(header::RANGE, r.clone());
    }
    let res = match req.send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            // Venció antes de tiempo: la próxima vez se pide otra.
            st.youtube.audio.lock().unwrap().remove(&id);
            tracing::warn!(id, status = %r.status(), "YouTube no dio el audio");
            return nope(StatusCode::BAD_GATEWAY, "No se pudo escuchar este video");
        }
        Err(e) => {
            tracing::error!(id, error = %format!("{e:#}"), "no se pudo traer el audio de YouTube");
            return nope(StatusCode::BAD_GATEWAY, "No se pudo escuchar este video");
        }
    };
    let mut out = Response::builder().status(res.status().as_u16());
    for h in [header::CONTENT_TYPE, header::CONTENT_LENGTH, header::CONTENT_RANGE, header::ACCEPT_RANGES] {
        if let Some(v) = res.headers().get(h.as_str()) {
            out = out.header(h, v.as_bytes());
        }
    }
    out.header(header::CACHE_CONTROL, "no-store")
        .body(Body::from_stream(res.bytes_stream()))
        .unwrap_or_else(|_| nope(StatusCode::INTERNAL_SERVER_ERROR, "No se pudo escuchar este video"))
}
