//! La cola de la IA: todo lo que se le pide a Groq sale de aquí, de una en una.
//! Lo que pide el administrador va primero; después, lo que la compu arma sola
//! (si «Generar en segundo plano» está prendido). Nunca mientras alguien canta,
//! nunca pasando el tope, y si Groq pide esperar, toda la cola espera lo que diga
//! en vez de saltar a la siguiente canción y gastar consultas en fallar.

use crate::state::AppState;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;
use taki_core::ai::{AiTask, Pace};
use taki_media::ai::AiError;
use taki_media::trivia_ai::{artist_key, SongInfo};
use tokio::sync::Notify;

type St = State<Arc<AppState>>;

/// Qué se le pide a la IA.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Job {
    /// Datos curiosos de la canción (Wikipedia + IA).
    Facts,
    Emoji,
    Retold,
    /// Datos curiosos del artista.
    Artist,
}

impl Job {
    fn kind(self) -> &'static str {
        match self {
            Job::Facts | Job::Artist => "wiki",
            Job::Emoji => "emoji",
            Job::Retold => "retold",
        }
    }
    fn task(self) -> AiTask {
        match self {
            Job::Facts | Job::Artist => AiTask::Facts,
            _ => AiTask::Trivia,
        }
    }
    fn label(self) -> &'static str {
        match self {
            Job::Facts => "Datos curiosos (Wikipedia + IA)",
            Job::Emoji => "Emojis",
            Job::Retold => "Letra contada raro",
            Job::Artist => "Datos del artista (Wikipedia + IA)",
        }
    }
}

/// Algo en la cola.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    /// 0 si es de segundo plano (todavía no está en la cola de verdad).
    pub id: u64,
    /// La canción o `artist:<nombre>`.
    pub key: String,
    pub title: String,
    pub artist: String,
    pub job: Job,
    #[serde(skip_deserializing, default)]
    pub what: &'static str,
    /// Lo pidió el administrador (va primero).
    pub mine: bool,
    /// Rehacer aunque ya tenga.
    pub redo: bool,
}

#[derive(Default)]
struct Queue {
    mine: VecDeque<Item>,
    next_id: u64,
    paused: bool,
    current: Option<Item>,
    /// Todo lo que va en la tanda que se está pidiendo (emojis o letra contada).
    batch: Vec<(String, Job)>,
    /// Cuándo salió la última consulta de segundo plano (para gotear).
    last_bg: Option<std::time::Instant>,
    /// Si lo de segundo plano está esperando a propósito, por qué y hasta cuándo.
    pace: Option<(Pace, chrono::DateTime<chrono::Local>)>,
    /// Por qué no avanza (sin clave, tope…), si no es por Groq ni por el canto.
    blocked: Option<String>,
}

static QUEUE: LazyLock<Mutex<Queue>> = LazyLock::new(Default::default);
static WAKE: LazyLock<Notify> = LazyLock::new(Notify::new);

fn tick() -> Duration {
    Duration::from_secs(std::env::var("TAKI_AI_TICK_S").ok().and_then(|v| v.parse().ok()).unwrap_or(120u64))
}

/// Las canciones de la biblioteca como las necesita la IA.
pub fn songs(st: &AppState) -> anyhow::Result<Vec<SongInfo>> {
    Ok(st
        .library
        .trivia_facts()?
        .into_iter()
        .map(|r| SongInfo {
            id: r.song.id,
            title: r.song.title,
            artist: r.song.artist,
            album: r.song.album,
            year: r.song.year,
            lyrics: r.lyrics,
        })
        .collect())
}

/// ¿Hay algo trabajando ahora?
pub fn busy() -> bool {
    QUEUE.lock().unwrap().current.is_some()
}

/// Lo que la compu armaría sola, en orden (hasta `n`), sin lo que ya está en la cola.
fn background(st: &AppState, n: usize, force: bool) -> anyhow::Result<(Vec<Item>, usize)> {
    background_of(st, n, force, None)
}

/// Como `background`, solo de esos trabajos (para completar una tanda).
fn background_of(st: &AppState, n: usize, force: bool, only: Option<&[Job]>) -> anyhow::Result<(Vec<Item>, usize)> {
    let s = st.ai.settings();
    if !s.background_on && !force {
        return Ok((vec![], 0));
    }
    let all = songs(st)?;
    let by: HashMap<&str, &SongInfo> = all.iter().map(|s| (s.id.as_str(), s)).collect();
    let queued: Vec<(String, Job)> = QUEUE.lock().unwrap().mine.iter().map(|i| (i.key.clone(), i.job)).collect();
    let item = |key: &str, title: &str, artist: &str, job: Job| Item {
        id: 0,
        key: key.into(),
        title: title.into(),
        artist: artist.into(),
        job,
        what: job.label(),
        mine: false,
        redo: false,
    };
    let mut lists: Vec<Vec<Item>> = vec![];
    if s.facts_on {
        let songs: Vec<Item> = st
            .library
            .trivia_ai_missing("wiki")?
            .iter()
            .filter_map(|id| by.get(id.as_str()).map(|s| item(&s.id, &s.title, &s.artist, Job::Facts)))
            .collect();
        lists.push(songs);
        lists.push(st.library.artists_missing()?.into_iter().map(|(k, name)| item(&k, &name, "", Job::Artist)).collect());
    }
    if s.trivia_on {
        lists.push(
            st.library
                .trivia_ai_missing("emoji")?
                .iter()
                .filter_map(|id| by.get(id.as_str()).map(|s| item(&s.id, &s.title, &s.artist, Job::Emoji)))
                .collect(),
        );
        lists.push(
            st.library
                .trivia_ai_missing("retold")?
                .iter()
                .filter_map(|id| by.get(id.as_str()).filter(|s| s.lyrics.len() > 4).map(|s| item(&s.id, &s.title, &s.artist, Job::Retold)))
                .collect(),
        );
    }
    for l in &mut lists {
        l.retain(|i| !queued.iter().any(|(k, j)| *k == i.key && *j == i.job) && only.is_none_or(|j| j.contains(&i.job)));
    }
    let total = lists.iter().map(Vec::len).sum();
    // Uno de cada lista por turno: así avanza parejo.
    let mut out = vec![];
    let mut idx = 0;
    while out.len() < n && lists.iter().any(|l| idx < l.len()) {
        for l in &lists {
            if let Some(i) = l.get(idx) {
                if out.len() < n {
                    out.push(i.clone());
                }
            }
        }
        idx += 1;
    }
    Ok((out, total))
}

enum Step {
    /// Seguir con la siguiente.
    Next,
    Sleep(Duration),
}

/// La tanda que sale con `first`: emojis y letra contada van juntos (hasta 20
/// canciones), los datos curiosos de a 3. Primero lo que pidió el administrador,
/// después se completa con lo de segundo plano. Lo demás va solo.
fn gather(st: &AppState, first: &Item) -> Vec<Item> {
    let (jobs, max): (&[Job], usize) = match first.job {
        Job::Emoji | Job::Retold => (&[Job::Emoji, Job::Retold], taki_core::ai::BATCH),
        Job::Facts => (&[Job::Facts], taki_core::ai::FACTS_BATCH),
        Job::Artist => return vec![first.clone()],
    };
    let mut out = vec![first.clone()];
    // Entra si ya no está, y si su canción ya va en la tanda o aún cabe una más.
    let add = |out: &mut Vec<Item>, i: Item| {
        if out.iter().any(|o| o.key == i.key && o.job == i.job) {
            return;
        }
        let songs: std::collections::HashSet<&str> = out.iter().map(|o| o.key.as_str()).collect();
        if songs.contains(i.key.as_str()) || songs.len() < max {
            out.push(i);
        }
    };
    let mine: Vec<Item> = QUEUE.lock().unwrap().mine.iter().filter(|i| jobs.contains(&i.job) && i.id != first.id).cloned().collect();
    for i in mine {
        add(&mut out, i);
    }
    match background_of(st, max * jobs.len() + 1, false, Some(jobs)) {
        Ok((more, _)) => {
            for m in more {
                add(&mut out, m);
            }
        }
        Err(e) => tracing::error!(error = %format!("{e:#}"), "IA: no pude completar la tanda"),
    }
    out
}

/// Una tanda en una sola consulta. `true` si hay algo nuevo para el banco.
async fn run_batch(st: &AppState, items: &[Item]) -> anyhow::Result<bool> {
    for i in items.iter().filter(|i| i.redo) {
        st.library.trivia_ai_forget(&i.key, i.job.kind())?;
    }
    let all = songs(st)?;
    let of = |job: Job| -> Vec<SongInfo> {
        items.iter().filter(|i| i.job == job).filter_map(|i| all.iter().find(|s| s.id == i.key).cloned()).collect()
    };
    let n = if items[0].job == Job::Facts {
        st.ai.gen_facts_batch(&of(Job::Facts)).await?
    } else {
        st.ai.gen_trivia_batch(&of(Job::Emoji), &of(Job::Retold)).await?
    };
    Ok(n > 0)
}

/// Lo que se hizo: `true` si hay algo nuevo para el banco.
async fn run(st: &AppState, i: &Item) -> anyhow::Result<bool> {
    if i.redo {
        st.library.trivia_ai_forget(&i.key, i.job.kind())?;
    }
    if i.job == Job::Artist {
        return Ok(st.ai.gen_artist_facts(&i.title).await? > 0);
    }
    let Some(song) = songs(st)?.into_iter().find(|s| s.id == i.key) else {
        tracing::info!(song = %i.key, "IA: la canción ya no está en la biblioteca");
        return Ok(false);
    };
    Ok(match i.job {
        Job::Facts => st.ai.gen_facts(&song).await? > 0,
        Job::Emoji => st.ai.gen_emoji(&song).await?,
        Job::Retold => st.ai.gen_retold(&song).await?,
        Job::Artist => false,
    })
}

async fn step(st: &Arc<AppState>) -> Step {
    if QUEUE.lock().unwrap().paused {
        return Step::Sleep(Duration::from_secs(3600));
    }
    if st.someone_singing() {
        return Step::Sleep(Duration::from_secs(10));
    }
    if let Some((until, _)) = st.ai.waiting() {
        let ms = (until - chrono::Local::now()).num_milliseconds().max(500) as u64;
        return Step::Sleep(Duration::from_millis(ms));
    }
    let next = {
        let q = QUEUE.lock().unwrap();
        q.mine.front().cloned()
    };
    let next = match next {
        Some(i) => Some(i),
        None => match background(st, 1, false) {
            Ok((v, _)) => v.into_iter().next(),
            Err(e) => {
                tracing::error!(error = %format!("{e:#}"), "IA: no pude ver qué falta armar");
                None
            }
        },
    };
    let Some(item) = next else {
        QUEUE.lock().unwrap().blocked = None;
        return Step::Sleep(tick());
    };
    // Lo de segundo plano gotea y deja una reserva del día para lo que pidas tú.
    if !item.mine {
        let since = QUEUE.lock().unwrap().last_bg.map_or(f64::MAX, |t| t.elapsed().as_secs_f64());
        let per_hour = st.ai.settings().per_hour;
        if let Some(p) = taki_core::ai::background_pace(&st.ai.rate().info, since, per_hour) {
            let secs = match p {
                Pace::Drip(s) | Pace::Reserve(s) => s,
            };
            let until = chrono::Local::now() + chrono::Duration::milliseconds((secs * 1000.0) as i64);
            QUEUE.lock().unwrap().pace = Some((p, until));
            return Step::Sleep(Duration::from_secs_f64(secs.max(1.0)));
        }
    }
    QUEUE.lock().unwrap().pace = None;
    if let Err(why) = st.ai.ready(item.job.task()) {
        QUEUE.lock().unwrap().blocked = Some(why);
        return Step::Sleep(Duration::from_secs(60));
    }
    {
        let mut q = QUEUE.lock().unwrap();
        q.blocked = None;
        q.current = Some(item.clone());
    }
    let batch = gather(st, &item);
    QUEUE.lock().unwrap().batch = batch.iter().map(|i| (i.key.clone(), i.job)).collect();
    let res = if item.job == Job::Artist { run(st, &item).await } else { run_batch(st, &batch).await };
    let retry = res.as_ref().err().and_then(|e| e.downcast_ref::<AiError>()).is_some_and(|e| e.retry);
    {
        let mut q = QUEUE.lock().unwrap();
        q.current = None;
        q.batch.clear();
        if batch.iter().any(|i| !i.mine) {
            q.last_bg = Some(std::time::Instant::now());
        }
        // Si Groq pidió esperar, se queda en la cola (lo de segundo plano vuelve a salir solo).
        if !retry {
            let ids: Vec<u64> = batch.iter().filter(|i| i.mine).map(|i| i.id).collect();
            q.mine.retain(|i| !ids.contains(&i.id));
        }
    }
    if !retry && batch.iter().any(|i| i.mine) {
        save(st);
    }
    if retry {
        return Step::Next;
    }
    match res {
        Ok(true) => {
            let st2 = st.clone();
            if let Ok(Err(e)) = tokio::task::spawn_blocking(move || crate::trivia::refresh_bank(&st2)).await {
                tracing::error!(error = %format!("{e:#}"), "no pude meter lo nuevo al banco");
            }
            st.broadcast_room();
            Step::Next
        }
        Ok(false) => Step::Next,
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), clave = %item.key, "IA: falló algo de la cola");
            Step::Sleep(Duration::from_secs(2))
        }
    }
}

/// Arranca la cola (una sola vez, al levantar el servidor).
/// Lo que pidió el administrador se guarda en la base: un reinicio no lo pierde.
const SAVED: &str = "ai.queue";

fn save(st: &AppState) {
    save_to(&st.library);
}

fn save_to(lib: &taki_media::library::Library) {
    let mine: Vec<Item> = QUEUE.lock().unwrap().mine.iter().cloned().collect();
    let res = serde_json::to_string(&mine).map_err(anyhow::Error::from).and_then(|j| lib.set_setting(SAVED, &j));
    if let Err(e) = res {
        tracing::error!(error = %format!("{e:#}"), "IA: no pude guardar la cola");
    }
}

fn load(st: &AppState) {
    load_from(&st.library);
}

fn load_from(lib: &taki_media::library::Library) {
    let Ok(Some(j)) = lib.setting(SAVED) else { return };
    let Ok(items) = serde_json::from_str::<Vec<Item>>(&j) else {
        tracing::warn!("IA: la cola guardada no se pudo leer; empieza vacía");
        return;
    };
    let mut q = QUEUE.lock().unwrap();
    for mut i in items {
        i.what = i.job.label();
        i.mine = true;
        q.next_id = q.next_id.max(i.id);
        q.mine.push_back(i);
    }
    if !q.mine.is_empty() {
        tracing::info!(pedidas = q.mine.len(), "IA: se recuperó la cola del administrador");
    }
}

pub fn spawn(st: &Arc<AppState>) {
    load(st);
    let st = st.clone();
    tokio::spawn(async move {
        // Un respiro al arrancar, para no competir con lo demás.
        tokio::time::sleep(Duration::from_secs(5)).await;
        loop {
            match step(&st).await {
                Step::Next => tokio::time::sleep(Duration::from_millis(300)).await,
                Step::Sleep(d) => {
                    tokio::select! {
                        _ = tokio::time::sleep(d) => {}
                        _ = WAKE.notified() => {}
                    }
                }
            }
        }
    });
}

/// Mete cosas al frente de la cola (lo pidió el administrador). Devuelve cuántas entraron.
pub fn enqueue(st: &AppState, items: Vec<Item>) -> usize {
    let mut q = QUEUE.lock().unwrap();
    let mut added = 0;
    for mut i in items {
        if q.mine.iter().any(|x| x.key == i.key && x.job == i.job) {
            continue;
        }
        q.next_id += 1;
        i.id = q.next_id;
        i.mine = true;
        q.mine.push_back(i);
        added += 1;
    }
    drop(q);
    if added > 0 {
        save(st);
        WAKE.notify_one();
    }
    added
}

// ---------- rutas ----------

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

/// `GET /api/admin/ai/queue`: en qué está, qué sigue y lo que queda en Groq.
pub async fn status(State(st): St) -> Response {
    let (bg, bg_total) = background(&st, 8, false).unwrap_or_else(|e| {
        tracing::error!(error = %format!("{e:#}"), "IA: no pude ver qué falta armar");
        (vec![], 0)
    });
    let q = QUEUE.lock().unwrap();
    let waiting = st.ai.waiting();
    let state = if q.paused {
        "paused"
    } else if st.someone_singing() {
        "sing"
    } else if let Some((_, daily)) = waiting {
        if daily {
            "day"
        } else {
            "wait"
        }
    } else if q.blocked.is_some() {
        "off"
    } else if q.current.is_some() || !q.mine.is_empty() || bg_total > 0 && st.ai.settings().background_on {
        "run"
    } else {
        "empty"
    };
    let mut items: Vec<Item> = q.mine.iter().cloned().collect();
    items.extend(bg);
    Json(json!({
        "state": state,
        "blocked": q.blocked,
        "current": q.current,
        "batch": q.batch.iter().map(|(k, j)| json!({ "key": k, "job": j })).collect::<Vec<_>>(),
        "pace": q.pace.map(|(p, until)| json!({
            "reserve": matches!(p, Pace::Reserve(_)),
            "until": until.to_rfc3339(),
            "keep": st.ai.rate().info.req_limit.map(|l| (l as f64 * taki_core::ai::RESERVE).ceil() as u64),
        })),
        "items": items,
        "mine": q.mine.len(),
        "background": bg_total,
        "backgroundOn": st.ai.settings().background_on,
        "rate": st.ai.rate(),
    }))
    .into_response()
}

#[derive(Deserialize)]
pub struct AddBody {
    #[serde(default)]
    songs: Vec<String>,
    #[serde(default)]
    artists: Vec<String>,
    /// Qué armar; vacío = todo lo que falte.
    #[serde(default)]
    jobs: Vec<Job>,
    /// Lo que se rehace aunque ya esté.
    #[serde(default)]
    redo: Vec<Job>,
}

/// `POST /api/admin/ai/queue`: «Generar con IA» para canciones o artistas.
/// Sin `redo`, solo entra lo que les falta.
pub async fn add(State(st): St, Json(b): Json<AddBody>) -> Response {
    let res = (|| -> anyhow::Result<Vec<Item>> {
        let all = songs(&st)?;
        let have = st.library.trivia_per_song()?;
        let artists_missing: std::collections::HashSet<String> = st.library.artists_missing()?.into_iter().map(|a| a.0).collect();
        let wiki_missing: std::collections::HashSet<String> = st.library.trivia_ai_missing("wiki")?.into_iter().collect();
        let jobs = if b.jobs.is_empty() { vec![Job::Facts, Job::Emoji, Job::Retold] } else { b.jobs.clone() };
        let mut out = vec![];
        for id in &b.songs {
            let Some(s) = all.iter().find(|s| &s.id == id) else { continue };
            let h = have.get(id).cloned().unwrap_or_default();
            let wiki_tried = !wiki_missing.contains(id);
            for &j in jobs.iter().filter(|j| **j != Job::Artist) {
                let redo = b.redo.contains(&j);
                let has = match j {
                    Job::Facts => wiki_tried || h.facts > 0,
                    Job::Emoji => h.emoji,
                    Job::Retold => h.retold,
                    Job::Artist => true,
                };
                if j == Job::Retold && s.lyrics.len() <= 4 {
                    continue;
                }
                if has && !redo {
                    continue;
                }
                out.push(Item {
                    id: 0,
                    key: s.id.clone(),
                    title: s.title.clone(),
                    artist: s.artist.clone(),
                    job: j,
                    what: j.label(),
                    mine: true,
                    redo,
                });
            }
        }
        for name in &b.artists {
            let key = artist_key(name);
            let redo = b.redo.contains(&Job::Artist);
            if !redo && !artists_missing.contains(&key) {
                continue;
            }
            out.push(Item {
                id: 0,
                key,
                title: name.clone(),
                artist: String::new(),
                job: Job::Artist,
                what: Job::Artist.label(),
                mine: true,
                redo,
            });
        }
        Ok(out)
    })();
    match res {
        Ok(items) => {
            let wanted = items.len();
            let added = enqueue(&st, items);
            tracing::info!(pedidas = wanted, entraron = added, "IA: el administrador puso cosas en la cola");
            Json(json!({ "added": added })).into_response()
        }
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "no pude poner eso en la cola");
            err(StatusCode::INTERNAL_SERVER_ERROR, "No se pudo poner en la cola")
        }
    }
}

#[derive(Deserialize)]
pub struct DropBody {
    /// De la cola del administrador.
    id: Option<u64>,
    /// De segundo plano: se marca como «ya intentado» para que no vuelva.
    key: Option<String>,
    job: Option<Job>,
}

/// `POST /api/admin/ai/queue/drop`: quita algo de la cola.
pub async fn drop_item(State(st): St, Json(b): Json<DropBody>) -> Response {
    if let Some(id) = b.id.filter(|i| *i > 0) {
        QUEUE.lock().unwrap().mine.retain(|i| i.id != id);
        save(&st);
        return Json(json!({ "ok": true })).into_response();
    }
    let (Some(key), Some(job)) = (b.key, b.job) else { return err(StatusCode::BAD_REQUEST, "Falta qué quitar") };
    match st.library.trivia_ai_set(&key, job.kind(), None, None, None) {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "no pude quitar eso de la cola");
            err(StatusCode::INTERNAL_SERVER_ERROR, "No se pudo quitar")
        }
    }
}

#[derive(Deserialize)]
pub struct PauseBody {
    paused: bool,
}

/// `POST /api/admin/ai/queue/pause`: «Pausar» o «Seguir».
pub async fn pause(Json(b): Json<PauseBody>) -> Response {
    QUEUE.lock().unwrap().paused = b.paused;
    WAKE.notify_one();
    tracing::info!(pausada = b.paused, "IA: cola");
    Json(json!({ "paused": b.paused })).into_response()
}

/// Despierta la cola (cambió algo que la tenía esperando).
pub fn wake() {
    WAKE.notify_one();
}

/// `POST /api/admin/ai/queue/resume`: «Intentar ahora». Quita la espera (y la
/// pausa) y vuelve a preguntar; si Groq sigue sin dejar, vuelve a esperar sola.
pub async fn resume(State(st): St) -> Response {
    st.ai.clear_wait();
    QUEUE.lock().unwrap().paused = false;
    WAKE.notify_one();
    tracing::info!("IA: el administrador pidió intentar ahora");
    Json(json!({ "ok": true })).into_response()
}

/// Para «Generar ahora»: lo próximo de segundo plano pasa al frente.
pub fn take_background(st: &AppState, n: usize) -> anyhow::Result<usize> {
    let (items, _) = background(st, n, true)?;
    Ok(enqueue(st, items))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_admin_asked_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let lib = taki_media::library::Library::open(&dir.path().join("taki.db")).unwrap();
        let item = |key: &str, job| Item {
            id: 0,
            key: key.into(),
            title: "Aquí".into(),
            artist: "Berny Herrera".into(),
            job,
            what: job.label(),
            mine: true,
            redo: false,
        };
        {
            let mut q = QUEUE.lock().unwrap();
            q.mine.clear();
            q.mine.push_back(Item { id: 7, ..item("s1", Job::Facts) });
            q.mine.push_back(Item { id: 8, ..item("s1", Job::Emoji) });
        }
        save_to(&lib);
        // «Reinicio»: la cola en memoria se pierde y se recupera de la base.
        QUEUE.lock().unwrap().mine.clear();
        load_from(&lib);
        let q = QUEUE.lock().unwrap();
        let got: Vec<(u64, Job, &str)> = q.mine.iter().map(|i| (i.id, i.job, i.what)).collect();
        assert_eq!(got, vec![(7, Job::Facts, Job::Facts.label()), (8, Job::Emoji, Job::Emoji.label())]);
        assert!(q.next_id >= 8, "los nuevos no repiten id");
    }
}
