//! `/api/admin`: la pantalla de la biblioteca (`/admin`). Revisar, corregir,
//! volver a analizar y borrar canciones. Solo desde la compu donde corre Taki:
//! los celulares de la sala no pueden borrar canciones.

use crate::state::AppState;
use axum::extract::{ConnectInfo, Path, Query, Request, State};
use axum::http::StatusCode;
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::sync::Arc;
use taki_core::genre::{genre_id, GenreDef, THEMES};
use taki_media::browse::{self, BrowseQuery};
use taki_media::library::{issues, AdminRow, Issue, SongEdit};
use taki_media::separate;

type St = State<Arc<AppState>>;

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/songs", get(list))
        .route("/songs/{id}", get(one).patch(edit).delete(remove))
        .route("/songs/{id}/reanalyze", post(reanalyze))
        .route("/songs/{id}/voices", get(get_voices).put(put_voices))
        .route("/songs/{id}/voices/detect", post(detect_voices))
        .route("/groups", get(groups))
        .route("/genres", get(genres).post(create_genre))
        .route("/genres/apply", post(apply_genres))
        .route("/genres/{id}", axum::routing::put(edit_genre).delete(delete_genre))
        .layer(middleware::from_fn(local_only))
}

async fn local_only(ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request, next: Next) -> Response {
    if !addr.ip().is_loopback() {
        tracing::warn!(%addr, path = %req.uri().path(), "pidieron la biblioteca desde otro equipo");
        return err(StatusCode::FORBIDDEN, "La biblioteca solo se maneja desde la compu donde corre Taki");
    }
    next.run(req).await
}

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

fn fail(e: anyhow::Error, what: &str) -> Response {
    tracing::error!(error = %format!("{e:#}"), "{what}");
    err(StatusCode::INTERNAL_SERVER_ERROR, what)
}

/// Las filas con sus problemas (la separación con IA se mira en disco).
fn rows_with_issues(st: &AppState) -> anyhow::Result<Vec<(AdminRow, Vec<Issue>)>> {
    Ok(st
        .library
        .admin_list()?
        .into_iter()
        .map(|r| {
            let ai = separate::vocals_path(&r.audio).is_file();
            let i = issues(&r.song, r.lyric_lines, ai);
            (r, i)
        })
        .collect())
}

/// Una canción con todo lo que muestra la pantalla.
fn row_json(r: &AdminRow, queued: &[String]) -> Value {
    let ai = separate::vocals_path(&r.audio).is_file();
    let mut v = serde_json::to_value(&r.song).unwrap_or_default();
    let extra = json!({
        "plays": r.plays,
        "bestScore": r.best_score,
        "bestBy": r.best_by,
        "addedAt": r.added_at,
        "lyricLines": r.lyric_lines,
        "lyricsPreview": r.lyrics_preview,
        "lyricsOffsetMs": r.lyrics_offset_ms,
        "aiSeparated": ai,
        "audioMissing": !r.audio.is_file(),
        "inQueue": queued.contains(&r.song.id),
        "hasParts": r.has_parts,
        "issues": issues(&r.song, r.lyric_lines, ai),
    });
    if let (Value::Object(a), Value::Object(b)) = (&mut v, extra) {
        a.extend(b);
    }
    v
}

fn queued(st: &AppState) -> Vec<String> {
    st.room().queue().iter().map(|i| i.song.id.clone()).collect()
}

async fn list(State(st): St, Query(q): Query<BrowseQuery>) -> Response {
    let rows = match rows_with_issues(&st) {
        Ok(r) => r,
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let all = rows.len();
    let serious = rows.iter().filter(|(_, i)| i.iter().any(browse::serious)).count();
    let (page, info) = browse::browse(rows, &q);
    let qd = queued(&st);
    Json(json!({
        "songs": page.iter().map(|(r, _)| row_json(r, &qd)).collect::<Vec<_>>(),
        "page": info,
        "counts": { "all": all, "serious": serious },
    }))
    .into_response()
}

/// `by` va aparte: `#[serde(flatten)]` con números en la URL no funciona.
#[derive(serde::Deserialize)]
struct GroupBy {
    by: String,
}

async fn groups(State(st): St, Query(by): Query<GroupBy>, Query(q): Query<BrowseQuery>) -> Response {
    let rows = match rows_with_issues(&st) {
        Ok(r) => r,
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let defs = st.library.genre_defs().unwrap_or_default();
    let (groups, info) = browse::groups(rows, &by.by, &defs, &q);
    Json(json!({ "groups": groups, "page": info })).into_response()
}

// ---------- géneros ----------

async fn genres(State(st): St) -> Response {
    let defs = match st.library.genre_defs() {
        Ok(d) => d,
        Err(e) => return fail(e, "No se pudieron leer los géneros"),
    };
    let rows = st.library.admin_list().unwrap_or_default();
    let list: Vec<Value> = defs
        .iter()
        .map(|d| {
            let n = rows.iter().filter(|r| r.song.style.as_deref() == Some(d.id.as_str())).count();
            let mut v = serde_json::to_value(d).unwrap_or_default();
            if let Value::Object(o) = &mut v {
                o.insert("songs".into(), json!(n));
            }
            v
        })
        .collect();
    Json(json!({ "genres": list, "themes": THEMES })).into_response()
}

#[derive(serde::Deserialize)]
struct GenreBody {
    name: String,
    theme: String,
    keywords: Vec<String>,
}

fn clean_genre(id: String, b: GenreBody, builtin: bool) -> Result<GenreDef, Response> {
    let name = b.name.trim().to_string();
    if name.is_empty() || id.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "Ponle un nombre al género"));
    }
    if !THEMES.contains(&b.theme.as_str()) {
        return Err(err(StatusCode::BAD_REQUEST, "Ese tema visual no existe"));
    }
    let mut keywords: Vec<String> = b.keywords.iter().map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()).collect();
    if keywords.is_empty() {
        // Sin palabras clave, al menos su propio nombre.
        keywords.push(name.to_lowercase());
    }
    keywords.dedup();
    Ok(GenreDef { id, name, theme: b.theme, keywords, builtin })
}

/// Después de crear o editar un género, las canciones sin género que calcen lo toman.
fn reclassify(st: &AppState) -> usize {
    match st.pipeline.classify_library() {
        Ok(n) => n,
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo clasificar la biblioteca");
            0
        }
    }
}

async fn create_genre(State(st): St, Json(b): Json<GenreBody>) -> Response {
    let id = genre_id(&b.name);
    if st.library.genre(&id).ok().flatten().is_some() {
        return err(StatusCode::CONFLICT, "Ya hay un género con ese nombre");
    }
    let g = match clean_genre(id, b, false) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if let Err(e) = st.library.save_genre(&g) {
        return fail(e, "No se pudo guardar el género");
    }
    tracing::info!(id = %g.id, name = %g.name, keywords = ?g.keywords, "género nuevo");
    let n = reclassify(&st);
    Json(json!({ "genre": g, "classified": n })).into_response()
}

async fn edit_genre(State(st): St, Path(id): Path<String>, Json(b): Json<GenreBody>) -> Response {
    let Some(old) = st.library.genre(&id).ok().flatten() else { return err(StatusCode::NOT_FOUND, "Ese género ya no existe") };
    let g = match clean_genre(id, b, old.builtin) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if let Err(e) = st.library.save_genre(&g) {
        return fail(e, "No se pudo guardar el género");
    }
    tracing::info!(id = %g.id, name = %g.name, theme = %g.theme, "género editado");
    let n = reclassify(&st);
    Json(json!({ "genre": g, "classified": n })).into_response()
}

async fn delete_genre(State(st): St, Path(id): Path<String>) -> Response {
    match st.library.delete_genre(&id) {
        Ok(true) => {
            tracing::info!(id, "género borrado");
            Json(json!({ "deleted": id })).into_response()
        }
        Ok(false) => err(StatusCode::BAD_REQUEST, "Los géneros que vienen con Taki se pueden editar, pero no borrar"),
        Err(e) => fail(e, "No se pudo borrar el género"),
    }
}

async fn apply_genres(State(st): St) -> Response {
    let n = reclassify(&st);
    Json(json!({ "classified": n })).into_response()
}

/// Una sola canción, como en la lista.
fn admin_song(st: &AppState, id: &str) -> anyhow::Result<Option<Value>> {
    let rows = st.library.admin_list()?;
    let q = queued(st);
    Ok(rows.iter().find(|r| r.song.id == id).map(|r| row_json(r, &q)))
}

async fn one(State(st): St, Path(id): Path<String>) -> Response {
    match admin_song(&st, &id) {
        Ok(Some(v)) => Json(v).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca"),
        Err(e) => fail(e, "No se pudo leer la biblioteca"),
    }
}

/// La canción cambió en la biblioteca: si está en la cola, la sala la ve igual.
fn refresh_room(st: &AppState, id: &str) {
    if let Ok(Some(s)) = st.library.song(id) {
        st.room().update_song(&s.song);
        st.broadcast_room();
    }
}

async fn edit(State(st): St, Path(id): Path<String>, Json(e): Json<SongEdit>) -> Response {
    if e.title.trim().is_empty() || e.artist.trim().is_empty() {
        return err(StatusCode::BAD_REQUEST, "El título y el artista no pueden quedar vacíos");
    }
    if e.genre.as_deref().is_some_and(|g| !THEMES.contains(&g)) {
        return err(StatusCode::BAD_REQUEST, "Ese tema visual no existe");
    }
    if e.style.as_deref().is_some_and(|g| st.library.genre(g).ok().flatten().is_none()) {
        return err(StatusCode::BAD_REQUEST, "Ese género no existe");
    }
    match st.library.update_meta(&id, &e) {
        Ok(true) => {
            tracing::info!(id, title = %e.title, artist = %e.artist, album = ?e.album, year = ?e.year, genre = ?e.style, "canción corregida a mano");
            refresh_room(&st, &id);
            one(State(st), Path(id)).await
        }
        Ok(false) => err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca"),
        Err(e) => fail(e, "No se pudo guardar el cambio"),
    }
}

async fn remove(State(st): St, Path(id): Path<String>) -> Response {
    if queued(&st).contains(&id) {
        return err(StatusCode::CONFLICT, "Está en la cola de esta noche: quítala de la cola primero");
    }
    let audio = match st.library.delete(&id) {
        Ok(Some(a)) => a,
        Ok(None) => return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca"),
        Err(e) => return fail(e, "No se pudo borrar la canción"),
    };
    // Sus archivos: audio, pistas, voz, melodías y portada se llaman `<id>.…`.
    let mut removed = 0;
    if let Some(dir) = audio.parent() {
        let prefix = format!("{id}.");
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.file_name().to_string_lossy().starts_with(&prefix) && std::fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    tracing::info!(id, files = removed, "canción borrada de la biblioteca");
    Json(json!({ "deleted": id })).into_response()
}

async fn reanalyze(State(st): St, Path(id): Path<String>) -> Response {
    let r = match st.pipeline.reanalyze(&id).await {
        Ok(r) => r,
        Err(e) => return fail(e, "No se pudo volver a analizar la canción"),
    };
    if r.lyrics_changed {
        // Letra nueva: el desfase se vuelve a calcular.
        let _ = st.library.reset_lyrics_offset(&id);
    }
    // Si le falta la voz separada con IA, entra a la fila de la IA.
    st.spawn_separate_library();
    refresh_room(&st, &id);
    let mut notes = r.notes;
    if notes.is_empty() {
        notes.push("Todo estaba en orden: no había nada que corregir".into());
    }
    let song = admin_song(&st, &id).ok().flatten();
    Json(json!({ "song": song, "notes": notes })).into_response()
}

// ---------- voces (quién canta cada línea) ----------

async fn get_voices(State(st): St, Path(id): Path<String>) -> Response {
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let lines = st.lyrics_for(&s).await;
    let parts = st.library.parts(&id).unwrap_or_default();
    Json(json!({
        "voices": s.song.voices,
        "parts": parts,
        "lines": lines,
        "canDetect": taki_media::voices::VoiceDetector::find(&st.cfg.paths.bin()).is_some() && st.pipeline.has_vocals(&s),
    }))
    .into_response()
}

#[derive(serde::Deserialize)]
struct VoicesBody {
    voices: Vec<String>,
    parts: Vec<i8>,
}

/// Lo que se corrigió a mano en el editor.
async fn put_voices(State(st): St, Path(id): Path<String>, Json(b): Json<VoicesBody>) -> Response {
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let voices: Vec<String> = b.voices.iter().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).collect();
    if voices.len() > taki_media::voices::MAX_VOICES {
        return err(StatusCode::BAD_REQUEST, "Hasta 4 voces por canción");
    }
    if b.parts.iter().any(|p| *p < -1 || *p >= voices.len() as i8) {
        return err(StatusCode::BAD_REQUEST, "Hay líneas con una voz que no existe");
    }
    if !b.parts.is_empty() && b.parts.len() != s.lyrics.len() {
        return err(StatusCode::BAD_REQUEST, "La letra cambió: vuelve a abrir el editor");
    }
    if let Err(e) = st.library.set_voices(&id, &voices, if voices.len() >= 2 { &b.parts } else { &[] }) {
        return fail(e, "No se pudieron guardar las voces");
    }
    tracing::info!(id, voices = ?voices, "voces corregidas a mano");
    refresh_room(&st, &id);
    get_voices(State(st), Path(id)).await
}

#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct DetectBody {
    /// Nombres de las voces (definen cuántas hay). Vacío: las que ya tiene.
    voices: Vec<String>,
}

/// «Reconocer las voces»: la IA vuelve a decidir quién canta cada línea.
async fn detect_voices(State(st): St, Path(id): Path<String>, body: Option<Json<DetectBody>>) -> Response {
    let Ok(Some(mut s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let names: Vec<String> =
        body.map(|b| b.0.voices).unwrap_or_default().into_iter().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).collect();
    if !names.is_empty() {
        s.song.voices = names;
    }
    if s.song.voices.len() < 2 {
        return err(StatusCode::BAD_REQUEST, "Pon al menos dos voces para reconocer quién canta qué");
    }
    let lines = st.lyrics_for(&s).await;
    match st.pipeline.detect_voices(&s, &lines, s.song.voices.len()).await {
        Ok(Some(_)) => {
            refresh_room(&st, &id);
            get_voices(State(st), Path(id)).await
        }
        Ok(None) => err(
            StatusCode::BAD_REQUEST,
            "Para reconocer voces hace falta la voz separada con IA (instálala desde el Doctor) y que la canción ya esté separada",
        ),
        Err(e) => fail(e, "No se pudieron reconocer las voces"),
    }
}
