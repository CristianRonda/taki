//! La música bajita de las pantallas de espera: la pista sin voz de una canción
//! de la biblioteca. Primero las que sugiere la TV (las de la fila, la que se
//! acaba de cantar…); si ninguna sirve, una al azar.

use crate::state::AppState;
use axum::extract::{Query, State};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use std::sync::Arc;

#[derive(serde::Deserialize, Default)]
pub struct WaitQ {
    /// Ids sugeridos, separados por coma, en orden.
    #[serde(default)]
    prefer: String,
    /// Ids que no (la que se está preparando, la que sonó en la espera anterior).
    #[serde(default)]
    not: String,
    /// Empezar desde el coro (si no, desde el comienzo).
    #[serde(default)]
    chorus: bool,
}

fn ids(s: &str) -> Vec<&str> {
    s.split(',').map(str::trim).filter(|x| !x.is_empty()).collect()
}

pub async fn music(State(st): State<Arc<AppState>>, Query(q): Query<WaitQ>) -> Response {
    let not = ids(&q.not);
    let mut pick = None;
    for id in ids(&q.prefer).into_iter().filter(|id| !not.contains(id)) {
        if let Ok(Some(s)) = st.library.song(id) {
            if s.instrumental.as_ref().is_some_and(|p| p.is_file()) {
                pick = Some(s);
                break;
            }
        }
    }
    if pick.is_none() {
        let all = match st.library.all_songs() {
            Ok(a) => a,
            Err(e) => {
                tracing::error!(error = %format!("{e:#}"), "espera: no pude leer la biblioteca");
                return Json(json!(null)).into_response();
            }
        };
        let mut with: Vec<_> = all.into_iter().filter(|s| s.song.has_instrumental && !not.contains(&s.song.id.as_str())).collect();
        // Al azar sin más dependencias: se empieza en un lugar distinto cada vez.
        if !with.is_empty() {
            let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
            let k = nanos as usize % with.len();
            with.rotate_left(k);
        }
        for s in with.into_iter().take(5) {
            if let Ok(Some(s)) = st.library.song(&s.song.id) {
                if s.instrumental.as_ref().is_some_and(|p| p.is_file()) {
                    pick = Some(s);
                    break;
                }
            }
        }
    }
    let Some(s) = pick else { return Json(json!(null)).into_response() };
    let start = if q.chorus { taki_core::trivia::chorus_ms(&s.lyrics).saturating_sub(2_000) } else { 0 };
    let file = s.instrumental.as_ref().and_then(|p| p.file_name()).map(|f| f.to_string_lossy().to_string()).unwrap_or_default();
    Json(json!({
        "id": s.song.id,
        "title": s.song.title,
        "artist": s.song.artist,
        "url": format!("/media/{file}"),
        "startMs": start,
    }))
    .into_response()
}

/// Datos de la biblioteca para mostrar mientras se espera (sin IA): la más vieja,
/// la más cantada, cuántas hay por década y por artista.
pub async fn facts(State(st): State<Arc<AppState>>) -> Response {
    let all = match st.library.all_songs() {
        Ok(a) => a,
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "espera: no pude leer la biblioteca");
            return Json(json!({ "facts": [] })).into_response();
        }
    };
    Json(json!({ "facts": library_facts(&all) })).into_response()
}

fn library_facts(all: &[taki_media::library::ListedSong]) -> Vec<String> {
    let mut out = Vec::new();
    if all.len() >= 3 {
        out.push(format!("En tu biblioteca hay {} canciones para cantar.", all.len()));
    }
    if let Some(old) = all.iter().filter(|s| s.song.year.is_some()).min_by_key(|s| s.song.year) {
        out.push(format!("La más vieja de tu biblioteca es «{}», de {}.", old.song.title, old.song.year.unwrap_or_default()));
    }
    if let Some(top) = all.iter().filter(|s| s.plays > 1).max_by_key(|s| s.plays) {
        out.push(format!("La más cantada en esta casa: «{}», {} veces.", top.song.title, top.plays));
    }
    let mut decades: std::collections::BTreeMap<u16, usize> = Default::default();
    for s in all {
        if let Some(y) = s.song.year {
            *decades.entry(y / 10 * 10).or_default() += 1;
        }
    }
    if let Some((d, n)) = decades.iter().max_by_key(|(_, n)| **n).filter(|(_, n)| **n >= 2) {
        let label = if *d >= 2000 { format!("{d}") } else { format!("los {}", d % 100) };
        out.push(format!("Hay {n} canciones de {label} para elegir."));
    }
    let mut artists: std::collections::HashMap<&str, usize> = Default::default();
    for s in all {
        *artists.entry(s.song.artist.as_str()).or_default() += 1;
    }
    if let Some((a, n)) = artists.iter().max_by_key(|(_, n)| **n).filter(|(_, n)| **n >= 2) {
        out.push(format!("{a} es quien más suena aquí: {n} canciones."));
    }
    if let Some(best) = all.iter().filter_map(|s| s.best_score.map(|b| (s, b))).max_by_key(|(_, b)| *b) {
        if let Some(by) = &best.0.best_by {
            out.push(format!("El récord de «{}» es de {}.", best.0.song.title, by));
        }
    }
    out
}
