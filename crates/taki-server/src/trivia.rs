//! Modo Trivia en el servidor: arma las preguntas con la biblioteca (plantillas,
//! sin IA), lleva el banco de preguntas y las rutas del celular y del administrador.

use crate::state::{now_ms, AppState};
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use taki_core::trivia::{self, Candidate, FilterBy, Question, QuestionKind, SongFacts, Track, TriviaSettings};
use taki_media::library::fold;
use taki_media::separate;
use taki_media::trivia_bank::{BankQuery, FactRow};

type St = State<Arc<AppState>>;

/// Ajuste del administrador: segundos por pregunta.
pub const SECS_KEY: &str = "trivia_secs";

pub fn secs_setting(st: &AppState) -> u8 {
    st.library.setting(SECS_KEY).ok().flatten().and_then(|v| v.parse().ok()).unwrap_or(trivia::DEFAULT_SECS).clamp(5, 60)
}

fn file_name(p: &std::path::Path) -> String {
    p.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default()
}

fn facts_of(rows: &[FactRow]) -> Vec<SongFacts> {
    rows.iter()
        .map(|r| SongFacts {
            id: r.song.id.clone(),
            title: r.song.title.clone(),
            artist: r.song.artist.clone(),
            year: r.song.year,
            album: r.song.album.clone(),
            cover: r.song.cover.clone(),
            style: r.song.style.clone(),
            duration_ms: r.song.duration_s as u64 * 1000,
            lyrics: r.lyrics.clone(),
            has_vocals: separate::vocals_path(&r.audio).is_file(),
            has_instrumental: separate::instrumental_path(&r.audio).is_file(),
        })
        .collect()
}

fn decade_of(year: Option<u16>) -> Option<u16> {
    year.map(|y| y / 10 * 10)
}

/// ¿Esa canción entra en el filtro del anfitrión?
fn matches(f: &trivia::TriviaFilter, r: &FactRow) -> bool {
    match f.by {
        FilterBy::All => true,
        FilterBy::Decade => f.value.parse::<u16>().ok() == decade_of(r.song.year),
        FilterBy::Genre => r.song.style.as_deref() == Some(f.value.as_str()),
        FilterBy::Artist => fold(&r.song.artist) == fold(&f.value),
        FilterBy::Sung => {
            if f.value == "best" {
                r.best_score.is_some()
            } else {
                r.plays > 0
            }
        }
    }
}

/// Las canciones nuevas traen sus preguntas: arma las que falten en el banco.
fn ensure_bank(st: &AppState, facts: &[SongFacts]) -> anyhow::Result<usize> {
    let meta = st.library.trivia_meta()?;
    let mut add = vec![];
    for s in facts {
        for k in QuestionKind::ALL {
            let id = format!("{}:{}", k.as_str(), s.id);
            if meta.contains_key(&id) {
                continue;
            }
            if let Some(q) = trivia::template(k, s, facts, 0) {
                add.push((s.id.clone(), q));
            }
        }
    }
    let n = st.library.trivia_add(&add)?;
    if n > 0 {
        tracing::info!(nuevas = n, "trivia: preguntas nuevas en el banco");
    }
    Ok(n)
}

/// Vuelve a armar (otras opciones, otra línea) las que más salieron, hasta `n`.
fn renew(st: &AppState, facts: &[SongFacts], ids: &[String], n: usize) -> anyhow::Result<usize> {
    let meta = st.library.trivia_meta()?;
    let by_id: HashMap<&str, &SongFacts> = facts.iter().map(|f| (f.id.as_str(), f)).collect();
    let mut used: Vec<(&String, &taki_media::trivia_bank::BankMeta)> =
        ids.iter().filter_map(|id| meta.get(id).map(|m| (id, m))).filter(|(_, m)| m.asked > 0 && !m.edited && !m.disabled).collect();
    used.sort_by_key(|(_, m)| std::cmp::Reverse(m.asked));
    let mut done = 0;
    for (_, m) in used.into_iter().take(n) {
        let Some(song) = by_id.get(m.song_id.as_str()) else { continue };
        if let Some(q) = trivia::template(m.kind, song, facts, m.variant + 1) {
            st.library.trivia_renew(&q, m.variant + 1)?;
            done += 1;
        }
    }
    if done > 0 {
        tracing::info!(renovadas = done, "trivia: se volvieron a armar preguntas que ya salieron");
    }
    Ok(done)
}

fn candidates(st: &AppState, songs: &HashSet<&str>) -> anyhow::Result<Vec<Candidate>> {
    let recent = st.library.trivia_recent(trivia::RECENT_GAMES)?;
    Ok(st
        .library
        .trivia_meta()?
        .into_iter()
        .filter(|(_, m)| !m.disabled && songs.contains(m.song_id.as_str()))
        .map(|(id, m)| Candidate {
            recent: recent.contains(&(m.song_id.clone(), m.kind.as_str().to_string())),
            id,
            song_id: m.song_id,
            kind: m.kind,
            asked: m.asked,
        })
        .collect())
}

/// El audio de cada canción (para armar los links de los pedazos).
fn audio_of(rows: &[FactRow]) -> HashMap<&str, &std::path::Path> {
    rows.iter().map(|r| (r.song.id.as_str(), r.audio.as_path())).collect()
}

/// Deja lista lo que suena en la pregunta: el pedazo de la letra calculado con la
/// letra de hoy y los links (`/media/…`).
fn fill_urls(q: &mut Question, audio: &HashMap<&str, &std::path::Path>, songs: &HashMap<&str, &SongFacts>) {
    if let Some(song) = q.song.as_ref().and_then(|s| songs.get(s.id.as_str())) {
        trivia::retime(q, song);
    }
    let url = |c: &mut trivia::Clip| {
        if let Some(a) = audio.get(c.song_id.as_str()) {
            c.url = match c.track {
                Track::Original => format!("/media/{}", file_name(a)),
                Track::Vocals => format!("/media/{}", file_name(&separate::vocals_path(a))),
                Track::Instrumental => format!("/media/{}", file_name(&separate::instrumental_path(a))),
            };
        }
    };
    if let Some(c) = q.clip.as_mut() {
        url(c);
    }
    if let Some(c) = q.after.as_mut() {
        url(c);
    }
    if let Some(c) = q.bed.as_mut() {
        url(c);
    }
}

/// Arma las preguntas de una partida. Devuelve las preguntas (con su audio)
/// y el id de la partida en el banco.
pub fn build(st: &AppState, settings: &TriviaSettings, seed: u64) -> anyhow::Result<(Vec<Question>, Vec<String>, i64)> {
    let rows = st.library.trivia_facts()?;
    let facts = facts_of(&rows);
    ensure_bank(st, &facts)?;
    let songs: HashSet<&str> = rows.iter().filter(|r| matches(&settings.filter, r)).map(|r| r.song.id.as_str()).collect();
    let mut cands = candidates(st, &songs)?;
    let fresh = trivia::fresh_count(&cands);
    if fresh < trivia::MIN_FRESH {
        let ids: Vec<String> = cands.iter().map(|c| c.id.clone()).collect();
        if renew(st, &facts, &ids, trivia::MIN_FRESH - fresh)? > 0 {
            cands = candidates(st, &songs)?;
        }
    }
    let picked = trivia::pick_questions(&cands, settings.length as usize, seed);
    let audio = audio_of(&rows);
    let by_id: HashMap<&str, &SongFacts> = facts.iter().map(|f| (f.id.as_str(), f)).collect();
    let mut out = vec![];
    for i in picked {
        let Some(mut q) = st.library.trivia_question(&cands[i].id)? else { continue };
        fill_urls(&mut q, &audio, &by_id);
        out.push(q);
    }
    let filter = format!("{:?}:{}", settings.filter.by, settings.filter.value);
    let rec: Vec<(String, String, QuestionKind)> =
        out.iter().map(|q| (q.id.clone(), q.song.as_ref().map(|s| s.id.clone()).unwrap_or_default(), q.kind)).collect();
    let game = st.library.trivia_record_game(&filter, &rec)?;
    tracing::info!(game, preguntas = out.len(), canciones = songs.len(), nuevas = fresh, %filter, "trivia armada");
    // La pared de «Armando la trivia»: las portadas de la partida y otras del filtro.
    let mut wall: Vec<String> =
        out.iter().filter(|q| q.kind != QuestionKind::Cover).filter_map(|q| q.song.as_ref()?.cover.clone()).collect();
    let mut rest: Vec<String> = rows.iter().filter(|r| songs.contains(r.song.id.as_str())).filter_map(|r| r.song.cover.clone()).collect();
    // Mezcladas con la semilla (sin depender de `rand` aquí).
    let mix = |c: &str| c.bytes().fold(seed ^ 0x9e37_79b9_7f4a_7c15, |h, b| (h ^ b as u64).wrapping_mul(0x100_0000_01b3));
    rest.sort_by_key(|c| mix(c));
    for c in rest {
        if wall.len() >= 20 {
            break;
        }
        if !wall.contains(&c) {
            wall.push(c);
        }
    }
    Ok((out, wall, game))
}

/// Si la sala espera preguntas, las arma en segundo plano.
pub fn spawn_build_if_needed(st: &Arc<AppState>) {
    let Some(settings) = st.room().trivia_wants_questions() else { return };
    if st.trivia_building.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let st = st.clone();
    tokio::task::spawn_blocking(move || {
        let res = build(&st, &settings, now_ms());
        st.trivia_building.store(false, std::sync::atomic::Ordering::SeqCst);
        match res {
            Ok((qs, wall, game)) => {
                *st.trivia_rec.lock().unwrap() = Some((game, 0));
                st.room().trivia_load(qs, wall);
            }
            Err(e) => {
                tracing::error!(error = %format!("{e:#}"), "no se pudo armar la trivia");
                st.room().trivia_fail("No se pudo armar la trivia. Prueba otra vez.");
            }
        }
        st.broadcast_room();
    });
}

/// Guarda en el banco cómo les fue a los equipos en las preguntas ya reveladas.
pub fn persist_results(st: &AppState) {
    let Some((game, done)) = *st.trivia_rec.lock().unwrap() else { return };
    let rows: Vec<(String, u32, u32, u32)> = {
        let room = st.room();
        let Some(g) = room.trivia() else { return };
        g.results
            .iter()
            .zip(&g.questions)
            .skip(done)
            .map(|(res, q)| {
                let voted: Vec<_> = res.iter().filter(|r| r.choice.is_some()).collect();
                let right = voted.iter().filter(|r| r.correct).count() as u32;
                let off = match (q.kind, q.answer) {
                    (QuestionKind::Year, Some(a)) => {
                        voted.iter().filter_map(|r| r.choice).map(|c| (c as i32 - a as i32).unsigned_abs()).sum()
                    }
                    _ => 0,
                };
                (q.id.clone(), voted.len() as u32, right, off)
            })
            .collect()
    };
    if rows.is_empty() {
        return;
    }
    for (id, teams, right, off) in &rows {
        if let Err(e) = st.library.trivia_record_result(id, *teams, *right, *off) {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar cómo les fue en la pregunta");
        }
    }
    *st.trivia_rec.lock().unwrap() = Some((game, done + rows.len()));
}

// ---------- rutas ----------

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

fn fail(e: anyhow::Error, what: &str) -> Response {
    tracing::error!(error = %format!("{e:#}"), "{what}");
    err(StatusCode::INTERNAL_SERVER_ERROR, what)
}

/// `GET /api/trivia/filters`: cuántas canciones hay por década, género, artista
/// y cantadas (para «Arma la trivia»).
pub async fn filters(State(st): St) -> Response {
    let rows = match st.library.trivia_facts() {
        Ok(r) => r,
        Err(e) => return fail(e, "No se pudo leer la biblioteca"),
    };
    let names: HashMap<String, String> = st.library.genre_defs().unwrap_or_default().into_iter().map(|g| (g.id, g.name)).collect();
    let mut decades: HashMap<u16, u32> = HashMap::new();
    let mut genres: HashMap<String, u32> = HashMap::new();
    let mut artists: HashMap<String, (String, u32)> = HashMap::new();
    let (mut sung, mut best) = (0u32, 0u32);
    for r in &rows {
        if let Some(d) = decade_of(r.song.year) {
            *decades.entry(d).or_default() += 1;
        }
        if let Some(s) = &r.song.style {
            *genres.entry(s.clone()).or_default() += 1;
        }
        artists.entry(fold(&r.song.artist)).or_insert_with(|| (r.song.artist.clone(), 0)).1 += 1;
        sung += (r.plays > 0) as u32;
        best += r.best_score.is_some() as u32;
    }
    let mut decades: Vec<_> = decades.into_iter().collect();
    decades.sort();
    let mut genres: Vec<_> = genres.into_iter().collect();
    genres.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut artists: Vec<_> = artists.into_values().collect();
    artists.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    artists.truncate(24);
    Json(json!({
        "total": rows.len(),
        "min": trivia::MIN_FILTER_SONGS,
        "secs": secs_setting(&st),
        "decade": decades.into_iter().map(|(d, n)| json!({ "value": d.to_string(), "label": trivia::decade_name(d).replacen("los", "Los", 1), "n": n })).collect::<Vec<_>>(),
        "genre": genres.into_iter().map(|(g, n)| json!({ "value": g, "label": names.get(&g).cloned().unwrap_or_else(|| g.clone()), "n": n })).collect::<Vec<_>>(),
        "artist": artists.into_iter().map(|(a, n)| json!({ "value": a, "label": a, "n": n })).collect::<Vec<_>>(),
        "sung": [json!({ "value": "all", "label": "Todo lo cantado", "n": sung }), json!({ "value": "best", "label": "Con récord", "n": best })],
    }))
    .into_response()
}

#[derive(Deserialize)]
pub struct BankQ {
    #[serde(default)]
    status: String,
    #[serde(default)]
    kind: String,
    /// Década (`1990`) o vacío.
    #[serde(default)]
    decade: String,
    #[serde(default)]
    q: String,
    #[serde(default)]
    page: usize,
}

const PER_PAGE: usize = 10;

/// De dónde salió cada pregunta (para «De dónde salió»).
fn origin(q: &Question, edited: bool) -> (String, Vec<&'static str>) {
    let text = match q.kind {
        QuestionKind::Intro => {
            "Plantilla: el audio desde el comienzo. Las opciones falsas son artistas de tu biblioteca del mismo género o década."
        }
        QuestionKind::Vocals => "Plantilla: la voz separada (la misma del karaoke), desde el coro.",
        QuestionKind::Lyric => {
            "Plantilla: una línea de la letra sincronizada, cerca del coro. Las opciones falsas son líneas de otras canciones parecidas."
        }
        QuestionKind::Year => "Plantilla: el año que ya tiene tu biblioteca.",
        QuestionKind::Cover => "Plantilla: la portada de tu biblioteca, borrosa. Las opciones falsas son canciones parecidas.",
        QuestionKind::TrueFalse => {
            if q.answer == Some(0) {
                "Plantilla: la frase va tal cual, con los datos de tu biblioteca."
            } else {
                "Falsa a propósito: se cambió un dato real (artista, década o disco) por otro parecido."
            }
        }
    };
    let mut steps = vec!["Plantilla", "sin IA"];
    match q.kind {
        QuestionKind::Lyric => steps.push("letra sincronizada"),
        QuestionKind::Vocals => steps.push("voz separada"),
        QuestionKind::Cover => steps.push("portada"),
        _ => {}
    }
    if edited {
        steps.push("editada a mano");
    }
    (text.into(), steps)
}

/// `GET /api/admin/trivia/questions`: el banco, por páginas.
pub async fn bank_list(State(st): St, Query(q): Query<BankQ>) -> Response {
    let songs = if q.decade.is_empty() {
        None
    } else {
        let d = q.decade.parse::<u16>().ok();
        match st.library.trivia_facts() {
            Ok(rows) => Some(rows.into_iter().filter(|r| decade_of(r.song.year) == d).map(|r| r.song.id).collect()),
            Err(e) => return fail(e, "No se pudo leer el banco de preguntas"),
        }
    };
    let query = BankQuery {
        status: if q.status.is_empty() { "fresh".into() } else { q.status.clone() },
        kind: QuestionKind::parse(&q.kind),
        songs,
        text: q.q.clone(),
        limit: PER_PAGE,
        offset: q.page * PER_PAGE,
    };
    let res = (|| -> anyhow::Result<Value> {
        let (rows, total) = st.library.trivia_list(&query)?;
        let counts = st.library.trivia_counts(&BankQuery { status: String::new(), ..query.clone() })?;
        // Salud por década: cuántas quedan sin salir (con pocas, se arman más).
        let facts = st.library.trivia_facts()?;
        let meta = st.library.trivia_meta()?;
        let dec_of: HashMap<&str, Option<u16>> = facts.iter().map(|r| (r.song.id.as_str(), decade_of(r.song.year))).collect();
        let mut health: HashMap<u16, (u32, u32)> = HashMap::new();
        for r in &facts {
            if let Some(d) = decade_of(r.song.year) {
                health.entry(d).or_default().0 += 1;
            }
        }
        for m in meta.values().filter(|m| m.asked == 0 && !m.disabled) {
            if let Some(Some(d)) = dec_of.get(m.song_id.as_str()) {
                health.entry(*d).or_default().1 += 1;
            }
        }
        let mut health: Vec<_> = health.into_iter().filter(|(_, (songs, _))| *songs >= 10).collect();
        health.sort();
        let audio = audio_of(&facts);
        let song_facts = facts_of(&facts);
        let by_id: HashMap<&str, &SongFacts> = song_facts.iter().map(|f| (f.id.as_str(), f)).collect();
        let items: Vec<Value> = rows
            .into_iter()
            .map(|mut r| {
                fill_urls(&mut r.question, &audio, &by_id);
                let (text, steps) = origin(&r.question, r.edited);
                json!({ "row": r, "origin": text, "steps": steps })
            })
            .collect();
        Ok(json!({
            "items": items,
            "total": total,
            "perPage": PER_PAGE,
            "counts": counts,
            "songs": facts.len(),
            "minFresh": trivia::MIN_FRESH,
            "health": health.into_iter().map(|(d, (songs, fresh))| json!({ "decade": d, "label": trivia::decade_name(d).replacen("los", "Los", 1), "songs": songs, "fresh": fresh })).collect::<Vec<_>>(),
        }))
    })();
    match res {
        Ok(v) => Json(v).into_response(),
        Err(e) => fail(e, "No se pudo leer el banco de preguntas"),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BankEdit {
    disabled: Option<bool>,
    prompt: Option<String>,
    line: Option<String>,
    options: Option<Vec<String>>,
    answer: Option<u16>,
}

/// `PATCH /api/admin/trivia/questions/{id}`: descartar, volver a usar o corregir.
pub async fn bank_edit(State(st): St, Path(id): Path<String>, Json(b): Json<BankEdit>) -> Response {
    let res = (|| -> anyhow::Result<Result<(), &'static str>> {
        if let Some(d) = b.disabled {
            if !st.library.trivia_set_disabled(&id, d)? {
                return Ok(Err("Esa pregunta ya no está en el banco"));
            }
            tracing::info!(%id, descartada = d, "trivia: pregunta descartada o recuperada");
        }
        if b.prompt.is_some() || b.options.is_some() || b.answer.is_some() || b.line.is_some() {
            let Some(mut q) = st.library.trivia_question(&id)? else { return Ok(Err("Esa pregunta ya no está en el banco")) };
            if let Some(p) = b.prompt.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()) {
                q.prompt = p;
            }
            if let Some(l) = b.line {
                q.line = Some(l.trim().to_string()).filter(|l| !l.is_empty());
            }
            if let Some(o) = b.options {
                let o: Vec<String> = o.into_iter().map(|x| x.trim().to_string()).collect();
                if q.kind != QuestionKind::Year && (o.len() != q.options.len() || o.iter().any(|x| x.is_empty())) {
                    return Ok(Err("Todas las opciones necesitan texto"));
                }
                q.options = o;
            }
            if let Some(a) = b.answer {
                let ok = if q.kind == QuestionKind::Year {
                    (trivia::MIN_YEAR..=trivia::MAX_YEAR).contains(&a)
                } else {
                    (a as usize) < q.options.len()
                };
                if !ok {
                    return Ok(Err("Esa respuesta no vale"));
                }
                q.answer = Some(a);
            }
            st.library.trivia_edit(&q)?;
            tracing::info!(%id, "trivia: pregunta corregida a mano");
        }
        Ok(Ok(()))
    })();
    match res {
        Ok(Ok(())) => Json(json!({ "ok": true })).into_response(),
        Ok(Err(m)) => err(StatusCode::BAD_REQUEST, m),
        Err(e) => fail(e, "No se pudo guardar la pregunta"),
    }
}

/// `POST /api/admin/trivia/generate`: arma las que falten y vuelve a armar las
/// que más salieron (hasta 120).
pub async fn bank_generate(State(st): St) -> Response {
    let st2 = st.clone();
    let res = tokio::task::spawn_blocking(move || -> anyhow::Result<(usize, usize)> {
        let rows = st2.library.trivia_facts()?;
        let facts = facts_of(&rows);
        let added = ensure_bank(&st2, &facts)?;
        let ids: Vec<String> = st2.library.trivia_meta()?.into_keys().collect();
        let renewed = renew(&st2, &facts, &ids, 120)?;
        Ok((added, renewed))
    })
    .await;
    match res {
        Ok(Ok((added, renewed))) => Json(json!({ "added": added, "renewed": renewed })).into_response(),
        Ok(Err(e)) => fail(e, "No se pudieron armar las preguntas"),
        Err(e) => fail(e.into(), "No se pudieron armar las preguntas"),
    }
}

#[derive(Deserialize)]
pub struct SecsBody {
    secs: u8,
}

/// `GET/PUT /api/admin/trivia/settings`: «Tiempo para responder».
pub async fn settings_get(State(st): St) -> Json<Value> {
    Json(json!({ "secs": secs_setting(&st), "yearExtra": trivia::YEAR_EXTRA_SECS, "default": trivia::DEFAULT_SECS }))
}

pub async fn settings_put(State(st): St, Json(b): Json<SecsBody>) -> Response {
    let secs = b.secs.clamp(5, 60);
    if let Err(e) = st.library.set_setting(SECS_KEY, &secs.to_string()) {
        return fail(e, "No se pudo guardar el tiempo");
    }
    st.room().set_trivia_secs(secs);
    tracing::info!(secs, "trivia: tiempo para responder");
    st.broadcast_room();
    Json(json!({ "secs": secs })).into_response()
}
