//! Modo Trivia en el servidor: arma las preguntas con la biblioteca (plantillas
//! y lo que ya armó la IA: emojis, letra contada raro y datos curiosos), lleva el
//! banco de preguntas y las rutas del celular y del administrador.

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
use taki_media::trivia_ai::artist_key;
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

/// Las canciones para armar preguntas, con lo que la IA ya armó para cada una.
fn facts_of(st: &AppState, rows: &[FactRow]) -> Vec<SongFacts> {
    let ai = st.library.trivia_ai().unwrap_or_else(|e| {
        tracing::error!(error = %format!("{e:#}"), "no pude leer lo que armó la IA para la trivia");
        Default::default()
    });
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
            emojis: ai.get(&r.song.id).and_then(|a| a.emojis.clone()),
            emoji_lookalikes: ai.get(&r.song.id).map(|a| a.emoji_lookalikes.clone()).unwrap_or_default(),
            retold: ai.get(&r.song.id).and_then(|a| a.retold.clone()),
            facts: ai.get(&r.song.id).map(|a| a.facts.clone()).unwrap_or_default(),
            artist_facts: ai.get(&artist_key(&r.song.artist)).map(|a| a.facts.clone()).unwrap_or_default(),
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

/// Lo que depende de la letra se pone al día con la letra de hoy. Se corre antes
/// de armar (la letra pudo cambiar sin pasar por el editor: «Arreglar todas», una
/// importación…) y apenas se cambia en el administrador.
/// - «Completa la letra» que ya no encuentra su línea (o la línea ya no sigue
///   con la respuesta) se vuelve a armar con la letra nueva; si la letra ya no
///   da para una, se borra del banco.
/// - «Letra contada raro» cuya línea ya no está se olvida, y la cola de la IA la
///   vuelve a pedir; si la línea sigue, se conserva.
/// - Las editadas a mano y las descartadas no se tocan.
/// - Los tiempos (el pedazo, el coro) se recalculan al jugarse: `trivia::retime`.
fn follow_lyrics(st: &AppState, facts: &mut [SongFacts]) -> anyhow::Result<()> {
    let told = st.library.trivia_ai_retold_lines()?;
    for s in facts.iter_mut() {
        let Some((line, done)) = told.get(&s.id) else { continue };
        if trivia::retold_is_stale(line.as_deref(), *done, &s.title, &s.lyrics) {
            st.library.trivia_ai_forget(&s.id, "retold")?;
            s.retold = None;
            tracing::info!(id = %s.id, linea = ?line, "trivia: la letra cambió; la letra contada raro se vuelve a pedir a la IA");
        }
    }
    let by_id: HashMap<&str, &SongFacts> = facts.iter().map(|f| (f.id.as_str(), f)).collect();
    let (mut rearmed, mut dropped) = (0, 0);
    for (id, m, mut q) in st.library.trivia_of_kind(QuestionKind::Lyric)? {
        if m.edited || m.disabled {
            continue;
        }
        let Some(song) = by_id.get(m.song_id.as_str()) else { continue };
        if trivia::retime(&mut q, song, None) {
            continue;
        }
        match trivia::template(QuestionKind::Lyric, song, facts, m.variant) {
            Some(fresh) => {
                st.library.trivia_renew(&fresh, m.variant)?;
                rearmed += 1;
            }
            None => {
                st.library.trivia_drop(&id)?;
                dropped += 1;
            }
        }
    }
    if rearmed + dropped > 0 {
        tracing::info!(rearmadas = rearmed, borradas = dropped, "trivia: «Completa la letra» puesta al día con la letra nueva");
    }
    Ok(())
}

/// Las canciones nuevas traen sus preguntas: arma las que falten en el banco
/// (después de poner al día lo que depende de la letra).
fn ensure_bank(st: &AppState, facts: &mut [SongFacts]) -> anyhow::Result<usize> {
    follow_lyrics(st, facts)?;
    let facts: &[SongFacts] = facts;
    let meta = st.library.trivia_meta()?;
    let mut add = vec![];
    // Las preguntas de los datos del artista van con una sola de sus canciones.
    let mut artists_done: HashSet<String> = HashSet::new();
    for s in facts {
        if artists_done.insert(fold(&s.artist)) {
            for f in &s.artist_facts {
                if !meta.contains_key(&trivia::fact_id(f.id)) {
                    if let Some(q) = trivia::fact_question(s, f, 0) {
                        add.push((s.id.clone(), q));
                    }
                }
            }
        }
        for k in QuestionKind::ALL {
            let id = format!("{}:{}", k.as_str(), s.id);
            if meta.contains_key(&id) {
                continue;
            }
            if let Some(q) = trivia::template(k, s, facts, 0) {
                add.push((s.id.clone(), q));
            }
        }
        // Una por dato curioso (con su versión falsa).
        for f in &s.facts {
            if meta.contains_key(&trivia::fact_id(f.id)) {
                continue;
            }
            if let Some(q) = trivia::fact_question(s, f, 0) {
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

/// Mete al banco lo nuevo (por ejemplo, lo que acaba de armar la IA).
pub fn refresh_bank(st: &AppState) -> anyhow::Result<usize> {
    let rows = st.library.trivia_facts()?;
    ensure_bank(st, &mut facts_of(st, &rows))
}

/// La letra de una canción cambió (editada, sincronizada, sacada del audio, otra
/// versión o corrida): el banco se pone al día y también las preguntas de esa
/// canción que todavía no salen en la partida en curso. La que está en pantalla
/// no se toca.
pub fn lyrics_changed(st: &AppState, id: &str) {
    if let Err(e) = follow_song(st, id) {
        tracing::error!(error = %format!("{e:#}"), id, "trivia: no se pudo poner al día con la letra nueva");
    }
}

fn follow_song(st: &AppState, id: &str) -> anyhow::Result<()> {
    let rows = st.library.trivia_facts()?;
    let mut facts = facts_of(st, &rows);
    ensure_bank(st, &mut facts)?;
    let mine = |q: &Question| q.song.as_ref().is_some_and(|s| s.id == id) || q.playing.as_ref().is_some_and(|s| s.id == id);
    let ids: Vec<String> = st.room().trivia_upcoming_mut().iter().filter(|q| mine(q)).map(|q| q.id.clone()).collect();
    if ids.is_empty() {
        return Ok(());
    }
    let audio = audio_of(&rows);
    let by_id: HashMap<&str, &SongFacts> = facts.iter().map(|f| (f.id.as_str(), f)).collect();
    // Lo que quedó en el banco (rearmada si su línea ya no estaba), con sus links.
    let mut fresh: HashMap<String, Question> = HashMap::new();
    for qid in &ids {
        if let Some(mut q) = st.library.trivia_question(qid)? {
            if fill_urls(&mut q, &audio, &by_id) {
                fresh.insert(qid.clone(), q);
            }
        }
    }
    let mut room = st.room();
    let mut n = 0;
    for q in room.trivia_upcoming_mut().iter_mut().filter(|q| mine(q)) {
        match fresh.remove(&q.id) {
            Some(f) => *q = f,
            // Ya no está en el banco (o se editó a mano): al menos los tiempos.
            None => {
                fill_urls(q, &audio, &by_id);
            }
        }
        n += 1;
    }
    drop(room);
    tracing::info!(id, preguntas = n, "trivia: la partida en curso tomó la letra nueva");
    Ok(())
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

/// Deja lista lo que suena en la pregunta: los pedazos calculados con la letra de
/// hoy y los links (`/media/…`). `false` si depende de una línea que ya no está
/// en la letra (ver `trivia::retime`).
fn fill_urls(q: &mut Question, audio: &HashMap<&str, &std::path::Path>, songs: &HashMap<&str, &SongFacts>) -> bool {
    let mut fits = true;
    if let Some(song) = q.song.as_ref().and_then(|s| songs.get(s.id.as_str())) {
        let other = q.playing.as_ref().and_then(|p| songs.get(p.id.as_str())).copied();
        fits = trivia::retime(q, song, other);
        // El dato curioso de la canción, para la TV al revelar (el aprobado primero).
        // Si la canción no tiene, uno del artista.
        let all = || song.facts.iter().chain(song.artist_facts.iter());
        q.fact = if q.kind == QuestionKind::Fact {
            all().find(|f| trivia::fact_id(f.id) == q.id).map(|f| f.note())
        } else {
            let pick = |v: &[trivia::FactRef]| v.iter().find(|f| f.approved).or(v.first()).map(|f| f.note());
            pick(&song.facts).or_else(|| pick(&song.artist_facts))
        };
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
    fits
}

/// Arma las preguntas de una partida. Devuelve las preguntas (con su audio)
/// y el id de la partida en el banco.
pub fn build(st: &AppState, settings: &TriviaSettings, seed: u64) -> anyhow::Result<(Vec<Question>, Vec<String>, i64)> {
    let rows = st.library.trivia_facts()?;
    let mut facts = facts_of(st, &rows);
    ensure_bank(st, &mut facts)?;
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
    /// Solo las de esa canción (desde «Preguntas» en «Canciones»).
    #[serde(default)]
    song: String,
}

const PER_PAGE: usize = 10;

/// De dónde salió cada pregunta (para «De dónde salió»).
fn origin(st: &AppState, q: &Question, edited: bool) -> Value {
    let song = q.song.as_ref().map(|s| s.id.as_str()).unwrap_or("");
    let ai = |kind: &str| st.library.trivia_ai_request(song, kind).ok().flatten();
    let mut steps: Vec<String> = vec![];
    let mut request = None;
    let mut fact = None;
    let text: String = match q.kind {
        QuestionKind::Intro => {
            "Plantilla: el audio desde el comienzo. Las opciones falsas son artistas de tu biblioteca del mismo género o década.".into()
        }
        QuestionKind::Vocals => "Plantilla: la voz separada (la misma del karaoke), desde el coro; luego sigue la música sin voz.".into(),
        QuestionKind::Lyric => {
            "Plantilla: una línea de la letra sincronizada, cerca del coro. Las opciones falsas son líneas de otras canciones parecidas."
                .into()
        }
        QuestionKind::Year => "Plantilla: el año que ya tiene tu biblioteca.".into(),
        QuestionKind::Cover => "Plantilla: la portada de tu biblioteca, borrosa. Las opciones falsas son canciones parecidas.".into(),
        QuestionKind::TrueFalse => {
            if q.answer == Some(0) {
                "Plantilla: la frase va tal cual, con los datos de tu biblioteca.".into()
            } else {
                "Falsa a propósito: se cambió un dato real (artista, década o disco) por otro parecido.".into()
            }
        }
        QuestionKind::Emoji => {
            request = ai("emoji");
            "La IA convirtió el título en emojis; la respuesta ya la sabíamos. Opciones falsas: canciones parecidas de tu biblioteca."
                .into()
        }
        QuestionKind::Retold => {
            request = ai("retold");
            "La IA contó con otras palabras una línea de la letra (sin usar las del título). Opciones falsas: canciones parecidas.".into()
        }
        QuestionKind::Fact => {
            let id = q.id.strip_prefix("fact:").and_then(|i| i.parse::<i64>().ok());
            fact = id;
            let approved = q.fact.as_ref().is_some_and(|f| f.approved);
            steps.push("Dato curioso".into());
            steps.push(if approved { "aprobado".into() } else { "sin revisar".into() });
            if q.answer == Some(0) {
                "Sale de un dato curioso de Wikipedia. Verdadera: la frase va tal cual.".into()
            } else {
                "Sale de un dato curioso de Wikipedia. Falsa: la IA cambió un solo detalle del dato.".into()
            }
        }
    };
    match (q.kind, &request) {
        (QuestionKind::Emoji | QuestionKind::Retold, Some((_, model, cost))) => {
            steps.push("IA".into());
            steps.push(model.rsplit('/').next().unwrap_or(model).to_string());
            steps.push(crate::ai::usd(*cost));
        }
        (QuestionKind::Fact, _) => {}
        _ => {
            steps.push("Plantilla".into());
            steps.push("sin IA".into());
            match q.kind {
                QuestionKind::Lyric => steps.push("letra sincronizada".into()),
                QuestionKind::Vocals => steps.push("voz separada".into()),
                QuestionKind::Cover => steps.push("portada".into()),
                _ => {}
            }
        }
    }
    if edited {
        steps.push("editada a mano".into());
    }
    json!({ "text": text, "steps": steps, "requestId": request.map(|r| r.0), "factId": fact })
}

/// `GET /api/admin/trivia/questions`: el banco, por páginas.
pub async fn bank_list(State(st): St, Query(q): Query<BankQ>) -> Response {
    let songs = if !q.song.is_empty() {
        Some([q.song.clone()].into_iter().collect())
    } else if q.decade.is_empty() {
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
        let song_facts = facts_of(&st, &facts);
        let by_id: HashMap<&str, &SongFacts> = song_facts.iter().map(|f| (f.id.as_str(), f)).collect();
        let items: Vec<Value> = rows
            .into_iter()
            .map(|mut r| {
                fill_urls(&mut r.question, &audio, &by_id);
                let o = origin(&st, &r.question, r.edited);
                json!({ "row": r, "origin": o["text"], "steps": o["steps"], "requestId": o["requestId"], "factId": o["factId"] })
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
        let mut facts = facts_of(&st2, &rows);
        let added = ensure_bank(&st2, &mut facts)?;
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

// ---------- trivia de una canción o de un artista ----------

/// `GET /api/admin/trivia/song/{id}`: lo que tiene una canción para la trivia y
/// lo que está en la cola de la IA para ella.
pub async fn song_trivia(State(st): St, Path(id): Path<String>) -> Response {
    let res = (|| -> anyhow::Result<Option<Value>> {
        let rows = st.library.trivia_facts()?;
        let Some(r) = rows.iter().find(|r| r.song.id == id) else { return Ok(None) };
        let tri = st.library.trivia_per_song()?.remove(&id).unwrap_or_default();
        let ai = st.library.trivia_ai()?;
        let mine = ai.get(&id);
        let wiki_tried = !st.library.trivia_ai_missing("wiki")?.contains(&id);
        Ok(Some(json!({
            "song": { "id": r.song.id, "title": r.song.title, "artist": r.song.artist, "album": r.song.album, "year": r.song.year, "cover": r.song.cover },
            "trivia": tri,
            "emojis": mine.and_then(|a| a.emojis.clone()),
            "retold": mine.and_then(|a| a.retold.as_ref().map(|x| x.text.clone())),
            "wikiTried": wiki_tried,
            "hasLyrics": r.lyrics.len() > 4,
            "artistKey": artist_key(&r.song.artist),
            "requests": {
                "emoji": st.library.trivia_ai_request(&id, "emoji")?.map(|x| x.0),
                "retold": st.library.trivia_ai_request(&id, "retold")?.map(|x| x.0),
            },
        })))
    })();
    match res {
        Ok(Some(v)) => Json(v).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Esa canción ya no está"),
        Err(e) => fail(e, "No se pudo leer la trivia de la canción"),
    }
}

#[derive(Deserialize)]
pub struct ArtistQ {
    name: String,
}

/// `GET /api/admin/trivia/artist?name=…`: sus canciones con lo que tiene cada
/// una, y si ya se buscaron sus datos.
pub async fn artist_trivia(State(st): St, Query(q): Query<ArtistQ>) -> Response {
    let res = (|| -> anyhow::Result<Value> {
        let key = artist_key(&q.name);
        let rows = st.library.trivia_facts()?;
        let tri = st.library.trivia_per_song()?;
        let songs: Vec<Value> = rows
            .iter()
            .filter(|r| artist_key(&r.song.artist) == key)
            .map(|r| {
                json!({
                    "id": r.song.id, "title": r.song.title, "album": r.song.album, "year": r.song.year,
                    "hasLyrics": r.lyrics.len() > 4,
                    "trivia": tri.get(&r.song.id).cloned().unwrap_or_default(),
                })
            })
            .collect();
        let looked = !st.library.artists_missing()?.iter().any(|a| a.0 == key);
        let (_, _, facts) = st.library.facts_list("pending", "", None, Some(&key), 1, 0)?;
        Ok(json!({ "name": q.name, "key": key, "songs": songs, "lookedUp": looked, "facts": facts }))
    })();
    match res {
        Ok(v) => Json(v).into_response(),
        Err(e) => fail(e, "No se pudo leer la trivia del artista"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use taki_core::LyricLine;

    async fn state() -> (tempfile::TempDir, Arc<AppState>) {
        let dir = tempfile::tempdir().unwrap();
        let cfg =
            crate::Config { port: 0, demo: true, paths: taki_media::Paths { data: dir.path().into() }, web_dir: None, auto_update: false };
        let st = AppState::new(cfg).await.unwrap();
        taki_media::demo::seed(&st.library, &st.cfg.songs_dir(), 12).unwrap();
        (dir, st)
    }

    fn song_lyrics(st: &AppState, id: &str) -> Vec<LyricLine> {
        st.library.song(id).unwrap().unwrap().lyrics
    }

    #[tokio::test]
    async fn the_lyric_question_follows_new_lyrics() {
        let (_dir, st) = state().await;
        refresh_bank(&st).unwrap();
        let (id, _, q) = st.library.trivia_of_kind(QuestionKind::Lyric).unwrap().into_iter().next().expect("una de la letra");
        let song = q.song.as_ref().unwrap().id.clone();
        st.library.trivia_record_game("all", &[(id.clone(), song.clone(), QuestionKind::Lyric)]).unwrap();
        // Otra letra: cada línea cambia, con los mismos tiempos.
        let new: Vec<LyricLine> = song_lyrics(&st, &song)
            .iter()
            .enumerate()
            .map(|(i, l)| LyricLine { t_ms: l.t_ms, text: format!("Esta es la línea nueva número {i}") })
            .collect();
        st.library.set_lyrics(&song, &new, true, None, "manual", Some(0)).unwrap();
        lyrics_changed(&st, &song);
        let meta = st.library.trivia_meta().unwrap();
        match st.library.trivia_question(&id).unwrap() {
            // Rearmada con la letra nueva: cuenta como nueva.
            Some(fresh) => {
                let line = fresh.line.clone().unwrap();
                assert!(new.iter().any(|l| l.text == line), "{line}");
                assert_eq!(meta[&id].asked, 0);
            }
            // O borrada si la letra nueva no da para una.
            None => assert!(!meta.contains_key(&id)),
        }
    }

    #[tokio::test]
    async fn the_retold_line_is_forgotten_only_when_it_is_gone() {
        let (_dir, st) = state().await;
        let rows = st.library.trivia_facts().unwrap();
        let (a, b) = (rows[0].song.id.clone(), rows[1].song.id.clone());
        for id in [&a, &b] {
            let line = song_lyrics(&st, id)[1].text.clone();
            st.library.trivia_ai_set(id, "retold", Some("Contada con otras palabras"), Some(&line), None).unwrap();
        }
        refresh_bank(&st).unwrap();
        assert!(st.library.trivia_question(&format!("retold:{a}")).unwrap().is_some());
        // A la primera se le cambia justo esa línea; a la segunda, solo los tiempos.
        let mut la = song_lyrics(&st, &a);
        la[1].text = "Una línea que antes no estaba aquí".into();
        st.library.set_lyrics(&a, &la, true, None, "manual", Some(0)).unwrap();
        st.library.set_lyrics_offset(&b, 1_500).unwrap();
        lyrics_changed(&st, &a);
        lyrics_changed(&st, &b);
        let ai = st.library.trivia_ai().unwrap();
        assert!(ai.get(&a).is_none_or(|x| x.retold.is_none()), "se vuelve a pedir");
        assert!(st.library.trivia_ai_missing("retold").unwrap().contains(&a));
        assert!(st.library.trivia_question(&format!("retold:{a}")).unwrap().is_none());
        assert!(ai[&b].retold.is_some(), "la línea sigue: se conserva");
        assert!(st.library.trivia_question(&format!("retold:{b}")).unwrap().is_some());
    }
}
