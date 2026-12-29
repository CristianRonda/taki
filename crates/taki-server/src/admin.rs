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
use taki_media::library::{row_issues, AdminRow, Issue, SongEdit};
use taki_media::separate;

type St = State<Arc<AppState>>;

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/songs", get(list))
        .route("/songs/{id}", get(one).patch(edit).delete(remove))
        .route("/songs/{id}/reanalyze", post(reanalyze))
        .route("/songs/{id}/voices", get(get_voices).put(put_voices))
        .route("/songs/{id}/voices/detect", post(detect_voices))
        .route("/songs/{id}/lyrics", axum::routing::put(put_lyrics))
        .route("/songs/{id}/lyrics/resync", post(resync_lyrics))
        .route("/songs/{id}/lyrics/candidates", get(lyrics_candidates))
        .route("/songs/{id}/lyrics/from-audio", post(lyrics_from_audio))
        .route("/songs/{id}/lyrics/pick", post(pick_lyrics))
        .route("/songs/{id}/lyrics/ok", post(lyrics_ok).delete(lyrics_review_again))
        .route("/songs/{id}/report", axum::routing::delete(report_ok))
        .route("/songs/{id}/lyrics/shift", post(lyrics_shift))
        .route("/activity", get(activity))
        .route("/lyrics-review", get(review_status).post(review_start).delete(review_stop).patch(review_control))
        .route("/lyrics-review/fix-all", post(review_fix_all))
        .route("/import", get(import_status).post(import_add).delete(import_clear))
        .route("/import/stop", post(import_stop))
        .route("/import/resume", post(import_resume))
        .route("/export", post(export_start).delete(export_cancel))
        .route("/export/status", get(export_status))
        .route("/export/download", get(export_download))
        .route("/package/status", get(import_package_status).delete(import_package_cancel))
        .route("/export/estimate", get(export_estimate))
        .route("/package", post(import_package).layer(axum::extract::DefaultBodyLimit::disable()))
        .route("/groups", get(groups))
        .route("/people", get(crate::people::list))
        .route("/people/{key}", axum::routing::delete(crate::people::forget))
        .route("/room/players/{id}/kick", post(crate::people::kick))
        .route("/genres", get(genres).post(create_genre))
        .route("/genres/apply", post(apply_genres))
        .route("/genres/{id}", axum::routing::put(edit_genre).delete(delete_genre))
        .route("/trivia/questions", get(crate::trivia::bank_list))
        .route("/trivia/questions/{id}", axum::routing::patch(crate::trivia::bank_edit))
        .route("/trivia/generate", post(crate::trivia::bank_generate))
        .route("/trivia/settings", get(crate::trivia::settings_get).put(crate::trivia::settings_put))
        .route("/trivia/facts", get(crate::ai::facts))
        .route("/trivia/facts/bulk", axum::routing::post(crate::ai::facts_bulk))
        .route("/trivia/facts/{id}", axum::routing::patch(crate::ai::fact_edit))
        .route("/ai", get(crate::ai::status))
        .route("/ai/settings", axum::routing::put(crate::ai::settings_put))
        .route("/ai/models", get(crate::ai::models))
        .route("/ai/models/refresh", post(crate::ai::models_refresh))
        .route("/ai/test", post(crate::ai::test_model))
        .route("/ai/key/test", post(crate::ai::key_test))
        .route("/ai/generate", post(crate::ai::generate))
        .route("/ai/requests", get(crate::ai::requests))
        .route("/ai/requests/{id}", get(crate::ai::request))
        .route("/ai/requests/{id}/retry", post(crate::ai::retry))
        .route("/ai/queue", get(crate::ai_queue::status).post(crate::ai_queue::add))
        .route("/ai/queue/drop", post(crate::ai_queue::drop_item))
        .route("/ai/queue/pause", post(crate::ai_queue::pause))
        .route("/ai/queue/resume", post(crate::ai_queue::resume))
        .route("/trivia/song/{id}", get(crate::trivia::song_trivia))
        .route("/trivia/artist", get(crate::trivia::artist_trivia))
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
            let i = row_issues(&r, ai, needs_resync(&r));
            (r, i)
        })
        .collect())
}

/// La letra es de otra versión y nadie la resincronizó ni la marcó a mano.
pub(crate) fn needs_resync(r: &AdminRow) -> bool {
    r.song.synced_lyrics
        && taki_media::lyrics::other_version(r.song.duration_s, r.lyrics_src_s)
        && !matches!(r.lyrics_by.as_deref(), Some("resync" | "manual" | "audio"))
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
        "issues": row_issues(r, ai, needs_resync(r)),
        "review": r.review.as_ref().filter(|x| x.current(&r.lyrics_fp)),
        "report": r.report.as_ref().filter(|x| x.current(&r.lyrics_fp)),
        "reviewPending": crate::review::pending(r),
        "lyricsSourceS": r.lyrics_src_s,
        "lyricsBy": r.lyrics_by,
    });
    if let (Value::Object(a), Value::Object(b)) = (&mut v, extra) {
        a.extend(b);
    }
    v
}

fn queued(st: &AppState) -> Vec<String> {
    st.room().queue().iter().map(|i| i.song.id.clone()).collect()
}

/// Filtro de la columna «Trivia»: `none` (sin nada), `nofacts` o `review`.
#[derive(serde::Deserialize)]
struct TriviaQ {
    #[serde(default)]
    trivia: String,
}

async fn list(State(st): St, Query(q): Query<BrowseQuery>, Query(t): Query<TriviaQ>) -> Response {
    let rows = match rows_with_issues(&st) {
        Ok(r) => r,
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let tri = st.library.trivia_per_song().unwrap_or_else(|e| {
        tracing::error!(error = %format!("{e:#}"), "no pude leer qué trivia tiene cada canción");
        Default::default()
    });
    let none_of = |id: &str| tri.get(id).is_none_or(|x| x.questions == 0 && x.facts == 0 && !x.emoji && !x.retold);
    let facts_of = |id: &str| tri.get(id).map(|x| (x.facts, x.pending)).unwrap_or((0, 0));
    let all = rows.len();
    let serious = rows.iter().filter(|(_, i)| i.iter().any(browse::serious)).count();
    let lyrics = rows.iter().filter(|(_, i)| i.iter().any(browse::is_lyrics)).count();
    let data = rows.iter().filter(|(_, i)| i.iter().any(|x| !browse::is_lyrics(x))).count();
    let t_none = rows.iter().filter(|(r, _)| none_of(&r.song.id)).count();
    let t_nofacts = rows.iter().filter(|(r, _)| facts_of(&r.song.id).0 == 0).count();
    let t_review = rows.iter().filter(|(r, _)| facts_of(&r.song.id).1 > 0).count();
    let rows: Vec<_> = rows
        .into_iter()
        .filter(|(r, _)| match t.trivia.as_str() {
            "none" => none_of(&r.song.id),
            "nofacts" => facts_of(&r.song.id).0 == 0,
            "review" => facts_of(&r.song.id).1 > 0,
            _ => true,
        })
        .collect();
    let (page, info) = browse::browse(rows, &q);
    let qd = queued(&st);
    let songs: Vec<Value> = page
        .iter()
        .map(|(r, _)| {
            let mut v = row_json(r, &qd);
            if let Value::Object(o) = &mut v {
                o.insert("trivia".into(), json!(tri.get(&r.song.id).cloned().unwrap_or_default()));
            }
            v
        })
        .collect();
    Json(json!({
        "songs": songs,
        "page": info,
        "counts": { "all": all, "serious": serious, "lyrics": lyrics, "data": data },
        "trivia": { "all": all, "none": t_none, "nofacts": t_nofacts, "review": t_review },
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

/// La letra cambió: la sala la ve igual, la trivia se pone al día (las preguntas
/// de la letra) y, si Whisper ya había escuchado la canción, la revisión se pone
/// al día al instante.
async fn lyrics_changed(st: &AppState, id: &str) {
    refresh_room(st, id);
    crate::trivia::lyrics_changed(st, id);
    crate::review::quick(st, id).await;
    // Con la revisión al día, la sala sabe si la letra sigue por revisar.
    refresh_room(st, id);
}

/// La canción cambió en la biblioteca: si está en la cola, la sala la ve igual
/// (y sabe si la letra sigue por revisar).
pub(crate) fn refresh_room(st: &AppState, id: &str) {
    if let Ok(Some(s)) = st.library.song(id) {
        // Se mira la biblioteca antes de tomar la sala: no se bloquea con el mutex tomado.
        let doubt = lyrics_doubt(st, id);
        {
            let mut room = st.room();
            room.update_song(&s.song);
            room.set_lyrics_doubt(id, doubt);
        }
        st.broadcast_room();
    }
}

/// ¿La letra de esa canción está por revisar? Sin letra, que no calza, de otra
/// canción o que alguien informó: mejor cantarla cuando el anfitrión la arregle.
pub(crate) fn lyrics_doubt(st: &AppState, id: &str) -> bool {
    match st.library.admin_row(id) {
        Ok(Some(r)) => {
            let ai = separate::vocals_path(&r.audio).is_file();
            r.reported_lyrics() || row_issues(&r, ai, needs_resync(&r)).iter().any(|i| i.is_lyrics())
        }
        _ => false,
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
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let _busy = st.activity.fix("reanalyze", &s.song.title, &s.song.artist);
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
    lyrics_changed(&st, &id).await;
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
    let _busy = st.activity.fix("voices", &s.song.title, &s.song.artist);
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

// ---------- letra: resincronizar, elegir otra, marcar tiempos ----------

/// «Sincronizar con el audio»: Whisper escucha la voz y pone cada línea en su lugar.
async fn resync_lyrics(State(st): St, Path(id): Path<String>) -> Response {
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let _busy = st.activity.fix("resync", &s.song.title, &s.song.artist);
    match st.pipeline.resync_lyrics(&s).await {
        Ok(Some(r)) => {
            lyrics_changed(&st, &id).await;
            let pct = (r.matched * 100.0).round();
            let msg = if r.saved {
                format!("Listo: la letra quedó sincronizada con el audio ({pct}% de las palabras se oyen)")
            } else {
                format!("Solo se oye el {pct}% de la letra: parece de otra canción. Elige otra versión o márcala a mano")
            };
            Json(json!({ "saved": r.saved, "matched": r.matched, "message": msg })).into_response()
        }
        Ok(None) => {
            err(StatusCode::BAD_REQUEST, "Hace falta la voz separada con IA y Whisper (Doctor → «Letras con IA» → Instalar whisper.cpp)")
        }
        Err(e) => fail(e, "No se pudo sincronizar la letra con el audio"),
    }
}

#[derive(serde::Deserialize)]
struct ImportBody {
    text: String,
}

/// Agregar muchas canciones: los links pegados entran a la lista y se preparan solas.
async fn import_add(State(st): St, Json(b): Json<ImportBody>) -> Response {
    let (added, bad) = st.imports.add(&b.text);
    tracing::info!(added, bad, "carga de canciones: links agregados");
    if added > 0 {
        crate::import::spawn(&st);
    }
    Json(json!({ "added": added, "bad": bad })).into_response()
}

async fn import_status(State(st): St) -> Response {
    let items = st.imports.items.lock().unwrap().clone();
    let waiting_for = st.imports.waiting_for.lock().unwrap().map(|w| w.as_str());
    Json(json!({ "items": items, "running": st.imports.running(), "waitingFor": waiting_for })).into_response()
}

async fn import_clear(State(st): St) -> Response {
    st.imports.clear_done();
    Json(json!({ "ok": true })).into_response()
}

/// Las canciones que muestra la Biblioteca con estos filtros (todas las páginas).
fn ids_for(st: &AppState, q: &BrowseQuery) -> anyhow::Result<Vec<String>> {
    let mut ids = vec![];
    let mut q = BrowseQuery { size: Some(browse::MAX_SIZE), page: Some(1), ..q.clone() };
    loop {
        let (page, info) = browse::browse(rows_with_issues(st)?, &q);
        ids.extend(page.into_iter().map(|(r, _)| r.song.id));
        if info.page >= info.pages {
            return Ok(ids);
        }
        q.page = Some(info.page + 1);
    }
}

/// Cuántas canciones y cuánto pesaría el paquete (antes de exportar).
async fn export_estimate(State(st): St, Query(q): Query<BrowseQuery>) -> Response {
    let res = ids_for(&st, &q).and_then(|ids| taki_media::package::estimate(&st.library, &st.cfg.songs_dir(), &ids));
    match res {
        Ok(sum) => Json(sum).into_response(),
        Err(e) => fail(e, "No se pudo calcular el paquete"),
    }
}

#[derive(serde::Deserialize)]
struct ExportName {
    name: Option<String>,
}

/// Empieza a armar un paquete `.taki` con las canciones de estos filtros. Se
/// arma en segundo plano: la pantalla mira `/export/status` y, cuando está
/// listo, lo baja de `/export/download`.
async fn export_start(State(st): St, Query(q): Query<BrowseQuery>, Query(n): Query<ExportName>) -> Response {
    let ids = match ids_for(&st, &q) {
        Ok(ids) if !ids.is_empty() => ids,
        Ok(_) => return err(StatusCode::BAD_REQUEST, "No hay canciones para exportar"),
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let tmp = match tempfile::Builder::new().prefix("taki-export-").suffix(".taki").tempfile() {
        Ok(t) => t.into_temp_path(),
        Err(e) => return fail(e.into(), "No se pudo armar el paquete"),
    };
    let label: String = n.name.as_deref().unwrap_or("biblioteca").chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
    let fname = format!("taki-{}-{}.taki", label.trim_matches('-').to_lowercase(), chrono::Local::now().format("%Y-%m-%d"));
    let fname: String = taki_core::genre::fold(&fname).chars().filter(|c| c.is_ascii_alphanumeric() || "-._".contains(*c)).collect();
    let Some(job) = st.jobs.start_export(ids.len(), fname) else {
        return err(StatusCode::CONFLICT, "Ya se está armando otro paquete: espera a que termine o cancélalo");
    };
    let (lib, dir, path, st2) = (st.library.clone(), st.cfg.songs_dir(), tmp.to_path_buf(), st.clone());
    tokio::task::spawn_blocking(move || {
        let t0 = std::time::Instant::now();
        let res = taki_media::package::export(&lib, &dir, &ids, &path, &mut |done, total| st2.jobs.export_progress(&job, done, total));
        match res {
            Ok(sum) => {
                tracing::info!(songs = sum.songs, mb = sum.bytes / 1_048_576, ms = t0.elapsed().as_millis() as u64, "paquete .taki armado");
                st2.jobs.export_ready(&job, tmp, sum.bytes);
            }
            Err(e) if e.is::<taki_media::package::Cancelled>() => tracing::info!("paquete .taki cancelado"),
            Err(e) => {
                tracing::error!(error = %format!("{e:#}"), "no se pudo armar el paquete .taki");
                st2.jobs.export_failed(&job, "No se pudo armar el paquete (¿hay espacio en el disco?)");
            }
        }
    });
    Json(json!({ "ok": true })).into_response()
}

async fn export_status(State(st): St) -> Response {
    Json(json!({ "job": st.jobs.export_view() })).into_response()
}

/// Cancela el paquete que se está armando (o descarta uno listo).
async fn export_cancel(State(st): St) -> Response {
    st.jobs.cancel_export();
    Json(json!({ "ok": true })).into_response()
}

/// Baja el paquete ya armado. Después de bajarlo, se borra de la compu.
async fn export_download(State(st): St) -> Response {
    let Some((tmp, name, bytes)) = st.jobs.take_export() else {
        return err(StatusCode::NOT_FOUND, "No hay ningún paquete listo para bajar");
    };
    let file = match tokio::fs::File::open(&tmp).await {
        Ok(f) => f,
        Err(e) => return fail(e.into(), "No se pudo leer el paquete"),
    };
    // El archivo temporal se borra cuando termina la descarga.
    let stream = tokio_util::io::ReaderStream::new(file);
    let body = axum::body::Body::from_stream(futures_util::StreamExt::map(stream, move |c| {
        let _keep = &tmp;
        c
    }));
    (
        [
            (axum::http::header::CONTENT_TYPE, "application/zip".to_string()),
            (axum::http::header::CONTENT_LENGTH, bytes.to_string()),
            (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")),
        ],
        body,
    )
        .into_response()
}

/// Sube un paquete `.taki` y agrega sus canciones (sin duplicados). Mientras
/// agrega, `/package/status` dice cuánto va.
async fn import_package(State(st): St, body: axum::body::Body) -> Response {
    use futures_util::StreamExt;
    use tokio::io::AsyncWriteExt;
    let tmp = match tempfile::Builder::new().prefix("taki-import-").suffix(".taki").tempfile() {
        Ok(t) => t.into_temp_path(),
        Err(e) => return fail(e.into(), "No se pudo recibir el paquete"),
    };
    let mut out = match tokio::fs::File::create(&tmp).await {
        Ok(f) => f,
        Err(e) => return fail(e.into(), "No se pudo recibir el paquete"),
    };
    let mut stream = body.into_data_stream();
    let mut size = 0u64;
    while let Some(chunk) = stream.next().await {
        let Ok(chunk) = chunk else { return err(StatusCode::BAD_REQUEST, "Se cortó la subida del paquete: vuelve a intentarlo") };
        size += chunk.len() as u64;
        if let Err(e) = out.write_all(&chunk).await {
            return fail(e.into(), "No se pudo guardar el paquete (¿hay espacio en el disco?)");
        }
    }
    let _ = out.flush().await;
    drop(out);
    let job = st.jobs.start_import();
    let (lib, dir, path, st2) = (st.library.clone(), st.cfg.songs_dir(), tmp.to_path_buf(), st.clone());
    let res = tokio::task::spawn_blocking(move || {
        taki_media::package::import(&lib, &dir, &path, &mut |done, total| st2.jobs.import_progress(&job, done, total))
    })
    .await;
    st.jobs.end_import();
    drop(tmp);
    match res {
        Ok(Ok(results)) => {
            let count = |s: &str| results.iter().filter(|r| r.state == s).count();
            tracing::info!(
                mb = size / 1_048_576,
                added = count("added"),
                exists = count("exists"),
                lyrics = count("lyricsUpdated"),
                duplicate = count("duplicate"),
                failed = count("failed"),
                "paquete .taki importado"
            );
            for r in results.iter().filter(|r| r.state != "exists") {
                refresh_room(&st, &r.id);
            }
            // Las que vengan sin la voz separada, se separan solas.
            st.spawn_separate_library();
            Json(json!({ "results": results })).into_response()
        }
        Ok(Err(e)) if e.is::<taki_media::package::Cancelled>() => {
            tracing::info!("importación del paquete cancelada");
            err(StatusCode::CONFLICT, "Importación cancelada: las canciones que ya entraron se quedan")
        }
        Ok(Err(e)) => {
            let msg = format!("{e:#}");
            tracing::warn!(error = %msg, "paquete .taki rechazado");
            let friendly = if msg.contains("Taki más nuevo") || msg.contains("no es un paquete") {
                msg
            } else {
                "Ese archivo no es un paquete de Taki o está dañado".into()
            };
            err(StatusCode::BAD_REQUEST, &friendly)
        }
        Err(e) => fail(e.into(), "No se pudo importar el paquete"),
    }
}

async fn import_package_status(State(st): St) -> Response {
    Json(json!({ "job": st.jobs.import_view() })).into_response()
}

async fn import_package_cancel(State(st): St) -> Response {
    st.jobs.cancel_import();
    Json(json!({ "ok": true })).into_response()
}

/// Detiene la carga de canciones: las que esperan quedan «detenidas» y la que
/// se está preparando se corta (no queda a medias en la biblioteca).
async fn import_stop(State(st): St) -> Response {
    let n = crate::import::stop(&st);
    tracing::info!(stopped = n, "carga de canciones detenida");
    Json(json!({ "stopped": n })).into_response()
}

/// Sigue con las detenidas.
async fn import_resume(State(st): St) -> Response {
    let n = st.imports.resume();
    if n > 0 {
        crate::import::spawn(&st);
    }
    Json(json!({ "resumed": n })).into_response()
}

/// «Sacar la letra del audio»: la letra sale de lo que se canta en la grabación.
async fn lyrics_from_audio(State(st): St, Path(id): Path<String>) -> Response {
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let _busy = st.activity.fix("fromAudio", &s.song.title, &s.song.artist);
    match st.pipeline.lyrics_from_audio(&s).await {
        Ok(Some(n)) if n > 0 => {
            lyrics_changed(&st, &id).await;
            Json(json!({ "saved": true, "message": format!("Listo: {n} líneas sacadas de lo que se canta en el audio") })).into_response()
        }
        Ok(Some(_)) => {
            Json(json!({ "saved": false, "message": "Casi no se entiende la voz en esta grabación: márcala a mano" })).into_response()
        }
        Ok(None) => {
            err(StatusCode::BAD_REQUEST, "Hace falta la voz separada con IA y Whisper (Doctor → «Letras con IA» → Instalar whisper.cpp)")
        }
        Err(e) => fail(e, "No se pudo sacar la letra del audio"),
    }
}

async fn lyrics_candidates(State(st): St, Path(id): Path<String>) -> Response {
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    match st.pipeline.lyrics_candidates(&s.song).await {
        Ok(list) => Json(json!({ "candidates": list, "songDurationS": s.song.duration_s })).into_response(),
        Err(e) => fail(e, "No se pudo buscar en LRCLIB"),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickBody {
    lrclib_id: i64,
}

/// «Elegir otra letra»: la versión de LRCLIB que se eligió. Si es de otra
/// versión, se resincroniza sola con el audio.
async fn pick_lyrics(State(st): St, Path(id): Path<String>, Json(b): Json<PickBody>) -> Response {
    match st.pipeline.use_lrclib_lyrics(&id, b.lrclib_id).await {
        Ok(msg) => {
            lyrics_changed(&st, &id).await;
            Json(json!({ "message": msg })).into_response()
        }
        Err(e) => fail(e, "No se pudo usar esa letra"),
    }
}

#[derive(serde::Deserialize)]
struct LyricsBody {
    lines: Vec<taki_core::LyricLine>,
    /// Desde el editor: las voces y quién canta cada línea (en el orden de `lines`).
    #[serde(default)]
    voices: Option<Vec<String>>,
    #[serde(default)]
    parts: Option<Vec<i8>>,
}

/// «Marcar tiempos tocando»: los tiempos que se marcaron a mano.
async fn put_lyrics(State(st): St, Path(id): Path<String>, Json(b): Json<LyricsBody>) -> Response {
    if b.lines.is_empty() {
        return err(StatusCode::BAD_REQUEST, "La letra está vacía");
    }
    if b.lines.windows(2).any(|w| w[1].t_ms < w[0].t_ms) {
        return err(StatusCode::BAD_REQUEST, "Los tiempos tienen que ir en orden");
    }
    let voices: Option<Vec<String>> = b.voices.as_ref().map(|v| v.iter().map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect());
    if let Some(v) = &voices {
        if v.len() > taki_media::voices::MAX_VOICES {
            return err(StatusCode::BAD_REQUEST, "Hasta 4 voces por canción");
        }
        let parts = b.parts.as_deref().unwrap_or(&[]);
        if parts.iter().any(|p| *p < -1 || *p >= v.len() as i8) || !parts.is_empty() && parts.len() != b.lines.len() {
            return err(StatusCode::BAD_REQUEST, "Hay líneas con una voz que no existe");
        }
    }
    let src = st.library.lyrics_origin(&id).map(|o| o.0).unwrap_or(None);
    if let Err(e) = st.library.set_lyrics(&id, &b.lines, true, src, "manual", Some(0)) {
        return fail(e, "No se pudo guardar la letra");
    }
    if let Some(v) = &voices {
        let parts = b.parts.as_deref().unwrap_or(&[]);
        if let Err(e) = st.library.set_voices(&id, v, if v.len() >= 2 { parts } else { &[] }) {
            return fail(e, "No se pudieron guardar las voces");
        }
    }
    tracing::info!(id, lines = b.lines.len(), "letra editada a mano");
    lyrics_changed(&st, &id).await;
    Json(json!({ "saved": true })).into_response()
}

// ---------- revisión de letras ----------

/// Cómo va «Revisar letras» y cuántas quedan.
async fn review_status(State(st): St) -> Response {
    let rows = match st.library.admin_list() {
        Ok(r) => r,
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let pending = rows.iter().filter(|r| crate::review::pending(r)).count();
    let current = |r: &&AdminRow| r.review.as_ref().filter(|x| x.current(&r.lyrics_fp)).cloned();
    let reviewed: Vec<_> = rows.iter().filter_map(|r| current(&r)).collect();
    let by_user = reviewed.iter().filter(|x| x.by == "user").count();
    let progress = st.reviews.progress.lock().unwrap().clone();
    let fixable = crate::review::fixable(&rows, needs_resync, st.pipeline.can_hear()).len();
    let fixing = st.reviews.fixing.lock().unwrap().clone();
    Json(json!({
        "canReview": st.pipeline.can_hear(),
        "running": st.reviews.running(),
        "progress": progress,
        "pending": pending,
        "reviewed": reviewed.len(),
        "byUser": by_user,
        "fixable": fixable,
        "fixing": fixing,
        // Las que no tienen voz separada todavía no se pueden revisar.
        "waitingAi": rows.iter().filter(|r| r.lyric_lines > 0 && r.song.synced_lyrics && !separate::vocals_path(&r.audio).is_file()).count(),
    }))
    .into_response()
}

async fn review_start(State(st): St) -> Response {
    match crate::review::spawn(&st) {
        Ok(()) => review_status(State(st)).await,
        Err(msg) => err(StatusCode::BAD_REQUEST, msg),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewControl {
    paused: Option<bool>,
    ignore_busy: Option<bool>,
}

/// Pausar / seguir la revisión, o «Seguir ya» sin esperar a que la compu se desocupe.
async fn review_control(State(st): St, Json(b): Json<ReviewControl>) -> Response {
    if let Some(p) = b.paused {
        st.reviews.set_paused(p);
        tracing::info!(paused = p, "revisión de letras: pausa desde el admin");
    }
    if let Some(i) = b.ignore_busy {
        st.reviews.set_ignore_busy(i);
        tracing::info!(ignore_busy = i, "revisión de letras: esperar a que la compu se desocupe");
    }
    review_status(State(st)).await
}

/// «Arreglar todas»: corre las corridas y, a las demás con problemas de letra,
/// les elige la versión que calza con la voz (o la saca del audio).
async fn review_fix_all(State(st): St) -> Response {
    match crate::review::spawn_fix_all(&st) {
        Ok(_) => review_status(State(st)).await,
        Err(e) => fail(e, "No se pudieron arreglar las letras"),
    }
}

async fn review_stop(State(st): St) -> Response {
    st.reviews.stop();
    review_status(State(st)).await
}

/// «Está bien»: alguien la escuchó y se canta bien.
async fn lyrics_ok(State(st): St, Path(id): Path<String>) -> Response {
    match crate::review::mark_ok(&st, &id).await {
        Ok(true) => {
            refresh_room(&st, &id);
            one(State(st), Path(id)).await
        }
        Ok(false) => err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca"),
        Err(e) => fail(e, "No se pudo marcar la letra"),
    }
}

/// «Ya está bien»: se olvida lo que informaron desde la noche.
async fn report_ok(State(st): St, Path(id): Path<String>) -> Response {
    match st.library.forget_report(&id) {
        Ok(_) => {
            tracing::info!(id, "informe de la canción: ya está bien");
            refresh_room(&st, &id);
            one(State(st), Path(id)).await
        }
        Err(e) => fail(e, "No se pudo quitar la marca"),
    }
}

/// «Volver a revisarla»: se olvida lo que se dijo de la letra y queda por revisar.
async fn lyrics_review_again(State(st): St, Path(id): Path<String>) -> Response {
    match st.library.forget_lyrics_review(&id) {
        Ok(_) => {
            tracing::info!(id, "letra: se vuelve a revisar");
            refresh_room(&st, &id);
            one(State(st), Path(id)).await
        }
        Err(e) => fail(e, "No se pudo marcar para revisar"),
    }
}

#[derive(serde::Deserialize)]
struct ShiftBody {
    ms: i64,
}

/// «Correr N s»: toda la letra sale antes (negativo) o después.
async fn lyrics_shift(State(st): St, Path(id): Path<String>, Json(b): Json<ShiftBody>) -> Response {
    /// Más que esto ya no es la misma versión.
    const MAX_MS: i64 = 120_000;
    if b.ms == 0 || b.ms.abs() > MAX_MS {
        return err(StatusCode::BAD_REQUEST, "Ese desfase no tiene sentido");
    }
    let Ok(Some(s)) = st.library.song(&id) else { return err(StatusCode::NOT_FOUND, "Esa canción ya no está en la biblioteca") };
    let _ = st.lyrics_for(&s).await;
    let now = st.library.lyrics_offset(&id).ok().flatten().unwrap_or(0);
    if let Err(e) = st.library.set_lyrics_offset(&id, now + b.ms) {
        return fail(e, "No se pudo correr la letra");
    }
    tracing::info!(id, from_ms = now, to_ms = now + b.ms, "letra corrida desde la revisión");
    lyrics_changed(&st, &id).await;
    one(State(st), Path(id)).await
}

/// Lo que corre en segundo plano (la burbuja de actividad).
async fn activity(State(st): St) -> Response {
    Json(json!({ "tasks": crate::activity::snapshot(&st) })).into_response()
}
