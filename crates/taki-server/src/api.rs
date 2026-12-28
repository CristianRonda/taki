//! Rutas HTTP. Todas devuelven JSON salvo el reporte (Markdown) y el audio.

use crate::state::{now_ms, AppState};
use axum::body::Body;
use axum::extract::{ConnectInfo, Path, Query, Request, State, WebSocketUpgrade};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Instant;
use taki_logging::{ClientLog, LogQuery, ReportContext};
use tokio_stream::{wrappers::BroadcastStream, StreamExt};
use tower::ServiceExt;
use tower_http::services::{ServeDir, ServeFile};

type St = State<Arc<AppState>>;

pub fn router(st: Arc<AppState>) -> Router {
    let api = Router::new()
        .route("/health", get(health))
        .route("/info", get(info))
        .route("/open-tv", post(open_tv))
        .route("/doctor", get(doctor_get))
        .route("/doctor/run", post(doctor_run))
        .route("/doctor/fix/{id}", post(doctor_fix))
        .route("/doctor/fix-all", post(doctor_fix_all))
        .route("/terms", get(terms_get))
        .route("/terms/accept", post(terms_accept))
        .route("/feedback", post(feedback))
        .route("/logs", get(logs_get).post(logs_post))
        .route("/logs/stream", get(logs_stream))
        .route("/debug/report", get(debug_report))
        .route("/debug/system", get(debug_system))
        .route("/library/search", get(library_search))
        .route("/youtube/search", get(crate::youtube::search))
        .route("/youtube/preview/{id}", get(crate::youtube::preview))
        .route("/players", get(players))
        .route("/songs/{id}", get(song))
        .route("/songs/{id}/melody", get(song_melody))
        .route("/songs/{id}/audio", get(song_audio))
        .route("/library/suggest", get(library_suggest))
        .route("/library/genres", get(library_genres))
        .route("/library/genre", get(library_by_genre))
        .route("/settings/groq", get(groq_get).post(groq_set))
        .route("/awards", get(awards))
        .route("/trivia/filters", get(crate::trivia::filters))
        .route("/qr", get(qr))
        .route("/wait-music", get(crate::wait::music))
        .route("/wait-facts", get(crate::wait::facts))
        .nest("/admin", crate::admin::routes());

    let mut app = Router::new().route("/ws", get(ws_upgrade)).route("/media/{file}", get(media)).nest("/api", api);

    if let Some(dir) = st.cfg.web_dir.clone() {
        let index = dir.join("index.html");
        app = app.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)));
    } else {
        app = app.fallback(|| async {
            (StatusCode::NOT_FOUND, "Taki: no encuentro la web compilada. Corre `bun run build` en apps/web o define TAKI_WEB_DIR.")
        });
    }
    app.layer(middleware::from_fn(crate::guard::same_site)).layer(middleware::from_fn(log_requests)).with_state(st)
}

/// Registra cada pedido HTTP (los errores con nivel alto).
async fn log_requests(req: Request, next: Next) -> Response {
    let (method, path) = (req.method().clone(), req.uri().path().to_string());
    let t = Instant::now();
    let res = next.run(req).await;
    let (status, ms) = (res.status().as_u16(), t.elapsed().as_millis() as u64);
    let noisy = path.starts_with("/assets") || path == "/api/logs" || path.starts_with("/media");
    if status >= 500 {
        tracing::error!(target: "taki_server::http", %method, %path, status, ms, "pedido falló");
    } else if status >= 400 && status != 404 {
        tracing::warn!(target: "taki_server::http", %method, %path, status, ms, "pedido rechazado");
    } else if !noisy {
        tracing::debug!(target: "taki_server::http", %method, %path, status, ms, "pedido");
    }
    res
}

struct ApiError(anyhow::Error);
impl<E: Into<anyhow::Error>> From<E> for ApiError {
    fn from(e: E) -> Self {
        Self(e.into())
    }
}
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        tracing::error!(error = %format!("{:#}", self.0), "error en la API");
        // El detalle (rutas, SQL) queda en el log; al otro lado va un mensaje corto.
        (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "Algo falló en Taki. El detalle quedó en Debug." }))).into_response()
    }
}
type ApiResult<T> = Result<T, ApiError>;

async fn ws_upgrade(ws: WebSocketUpgrade, State(st): St, ConnectInfo(addr): ConnectInfo<SocketAddr>) -> Response {
    ws.on_upgrade(move |s| crate::ws::handle(s, st, addr))
}

async fn health(State(st): St) -> Json<Value> {
    Json(
        json!({ "ok": true, "version": crate::VERSION, "commit": crate::GIT_COMMIT, "uptimeS": st.started.elapsed().as_secs(), "demo": st.cfg.demo }),
    )
}

async fn info(State(st): St) -> Json<Value> {
    let i = st.info();
    Json(json!({
        "version": i.version, "commit": crate::GIT_COMMIT, "joinUrl": i.join_url, "secureJoinUrl": i.secure_join_url, "tvUrl": i.tv_url,
        "lastHost": i.last_host, "librarySongs": i.library_songs, "demo": st.cfg.demo,
        "port": st.port(), "dataDir": st.cfg.paths.data, "roomCode": st.room().code(),
    }))
}

/// «Abrir en el navegador» de la app de escritorio: la TV en el navegador de esta compu.
/// Solo desde la compu: un celular no puede abrirle páginas.
async fn open_tv(State(st): St, ConnectInfo(addr): ConnectInfo<SocketAddr>) -> Response {
    if !addr.ip().is_loopback() {
        tracing::warn!(%addr, "pidieron abrir el navegador desde otro equipo");
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "El navegador se abre desde la compu donde corre Taki" }))).into_response();
    }
    // En las pruebas (modo demo) no se abre nada de verdad en la compu.
    if st.cfg.demo {
        tracing::info!("modo demo: no abro el navegador");
        return Json(json!({ "ok": true })).into_response();
    }
    match taki_doctor::open_in_browser(&format!("http://localhost:{}/tv", st.port())) {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "no se pudo abrir el navegador");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "No pude abrir el navegador. Ábrelo tú y entra a la dirección de abajo." })),
            )
                .into_response()
        }
    }
}

async fn doctor_get(State(st): St) -> Json<Value> {
    let cached = st.doctor.read().await.clone();
    let r = match cached {
        Some(r) => r,
        None => st.run_doctor(true).await,
    };
    Json(serde_json::to_value(r).unwrap_or_default())
}

async fn doctor_run(State(st): St) -> Json<Value> {
    Json(serde_json::to_value(st.run_doctor(true).await).unwrap_or_default())
}

/// Los arreglos instalan programas en esta compu: solo se piden desde ella,
/// no desde cualquier celular del WiFi, y con los términos aceptados.
fn fix_here(st: &AppState, addr: SocketAddr) -> Option<Response> {
    if !addr.ip().is_loopback() {
        tracing::warn!(%addr, "pidieron un arreglo del Doctor desde otro equipo");
        return Some(
            (StatusCode::FORBIDDEN, Json(json!({ "error": "Los arreglos se hacen desde la compu donde corre Taki" }))).into_response(),
        );
    }
    if !st.terms.ok() {
        tracing::warn!("pidieron un arreglo del Doctor sin aceptar los términos");
        return Some((StatusCode::FORBIDDEN, Json(json!({ "error": crate::terms::NOT_ACCEPTED, "code": "terms" }))).into_response());
    }
    None
}

#[derive(Deserialize)]
struct FeedbackBody {
    /// `idea` · `bug`
    kind: String,
    message: String,
    email: Option<String>,
    /// Desde qué pantalla: `tribune`, `trivia-final`, `teams-final`, `admin`, `doctor`…
    #[serde(rename = "where")]
    from: Option<String>,
}

/// Una opinión o un error que alguien quiere contarnos: va a la encuesta de PostHog.
async fn feedback(State(st): St, Json(b): Json<FeedbackBody>) -> Response {
    let message = b.message.trim();
    if message.chars().count() < 3 {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Cuéntanos un poco más" }))).into_response();
    }
    if message.chars().count() > 4000 {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Es muy largo: hasta 4000 letras" }))).into_response();
    }
    let email = b.email.as_deref().map(str::trim).filter(|e| !e.is_empty());
    if email.is_some_and(|e| e.len() > 200 || !e.contains('@')) {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Ese correo no se ve bien" }))).into_response();
    }
    let kind = if b.kind == "bug" { "bug" } else { "idea" };
    let from = b.from.as_deref().unwrap_or("?").chars().take(40).collect::<String>();
    match st.telemetry.feedback(kind, message, email, &from, &st.http).await {
        Ok(sent) => {
            tracing::info!(kind, from, sent, "feedback recibido");
            Json(json!({ "sent": sent })).into_response()
        }
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), kind, "no se pudo mandar el feedback");
            (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": e.to_string() }))).into_response()
        }
    }
}

/// Los términos y la privacidad, y si ya se aceptaron.
async fn terms_get(State(st): St) -> Json<Value> {
    let a = st.terms.accepted();
    Json(json!({
        "version": crate::terms::VERSION,
        "accepted": st.terms.ok(),
        "acceptedAt": a.filter(|a| a.version == crate::terms::VERSION).map(|a| a.at),
        "installId": st.telemetry.install_id,
        "terms": crate::terms::TERMS_MD,
        "privacy": crate::terms::PRIVACY_MD,
    }))
}

#[derive(Deserialize)]
struct AcceptBody {
    version: String,
}

/// Acepta los términos. Solo desde la compu donde corre Taki.
async fn terms_accept(State(st): St, ConnectInfo(addr): ConnectInfo<SocketAddr>, Json(b): Json<AcceptBody>) -> Response {
    if !addr.ip().is_loopback() {
        tracing::warn!(%addr, "intentaron aceptar los términos desde otro equipo");
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "Los términos se aceptan desde la compu donde corre Taki" })))
            .into_response();
    }
    match st.terms.accept(&b.version) {
        Ok(a) => {
            st.telemetry.capture("terms_accepted", json!({ "version": a.version, "$set": { "terms_version": a.version } }));
            st.telemetry.capture("app_started", json!({ "library_songs": st.info().library_songs, "first": true }));
            Json(json!({ "accepted": true, "acceptedAt": a.at })).into_response()
        }
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "no se pudieron aceptar los términos");
            let msg = if b.version != crate::terms::VERSION {
                "Los términos cambiaron. Recarga la página y léelos otra vez."
            } else {
                "No pudimos guardar que aceptaste. Inténtalo otra vez."
            };
            (StatusCode::CONFLICT, Json(json!({ "error": msg }))).into_response()
        }
    }
}

async fn doctor_fix(State(st): St, ConnectInfo(addr): ConnectInfo<SocketAddr>, Path(id): Path<String>) -> ApiResult<Response> {
    if let Some(r) = fix_here(&st, addr) {
        return Ok(r);
    }
    let out = taki_doctor::run_fix(&st.doctor_ctx(true), &id).await?;
    st.telemetry.capture("doctor_fix", json!({ "fix": id, "ok": out.ok, "all": false }));
    if out.ok && id == "install-separator" {
        st.spawn_separate_library();
    }
    let report = st.run_doctor(true).await;
    Ok(Json(json!({ "outcome": out, "report": report })).into_response())
}

async fn doctor_fix_all(State(st): St, ConnectInfo(addr): ConnectInfo<SocketAddr>) -> ApiResult<Response> {
    if let Some(r) = fix_here(&st, addr) {
        return Ok(r);
    }
    let before = st.run_doctor(true).await;
    let mut outcomes = vec![];
    for c in before.checks.iter().filter(|c| matches!(c.status, taki_doctor::Status::Warn | taki_doctor::Status::Error)) {
        if let Some(f) = &c.fix {
            let o = taki_doctor::run_fix(&st.doctor_ctx(true), &f.id).await?;
            st.telemetry.capture("doctor_fix", json!({ "fix": f.id, "ok": o.ok, "all": true }));
            outcomes.push(o);
        }
    }
    let report = st.run_doctor(true).await;
    Ok(Json(json!({ "outcomes": outcomes, "report": report })).into_response())
}

/// Logs que mandan la TV y los celulares (uno o una lista).
async fn logs_post(Json(v): Json<Value>) -> StatusCode {
    let items: Vec<ClientLog> = match v {
        Value::Array(a) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        other => serde_json::from_value(other).ok().into_iter().collect(),
    };
    for l in items.into_iter().take(200) {
        taki_logging::ingest_client(l);
    }
    StatusCode::NO_CONTENT
}

async fn logs_get(Query(q): Query<LogQuery>) -> Json<Value> {
    let buf = taki_logging::buffer();
    Json(json!({ "entries": buf.query(&q), "counts": buf.counts() }))
}

async fn logs_stream() -> Sse<impl futures_util::Stream<Item = Result<Event, std::convert::Infallible>>> {
    let rx = taki_logging::buffer().subscribe();
    let s = BroadcastStream::new(rx).filter_map(|r| r.ok()).map(|e| Ok(Event::default().json_data(e).unwrap_or_default()));
    Sse::new(s).keep_alive(KeepAlive::default())
}

#[derive(Deserialize)]
struct ReportQ {
    lines: Option<usize>,
}

/// Todo lo que el desarrollador necesita, en un texto para copiar.
async fn debug_report(State(st): St, Query(q): Query<ReportQ>) -> impl IntoResponse {
    let doctor = st.doctor.read().await.clone();
    let mut ctx = ReportContext::default();
    let i = st.info();
    ctx.sections.push((
        "Configuración".into(),
        format!(
            "- Modo demo: {}\n- Puerto: {}\n- Link para celulares: {}\n- Datos: {}\n- Web: {}\n- Canciones en la biblioteca: {}",
            if st.cfg.demo { "sí" } else { "no" },
            st.port(),
            i.join_url,
            st.cfg.paths.data.display(),
            st.cfg.web_dir.as_ref().map(|p| p.display().to_string()).unwrap_or_else(|| "no encontrada".into()),
            st.library.count_songs().unwrap_or(0)
        ),
    ));
    {
        let room = st.room();
        let v = room.view(now_ms());
        let players = v
            .players
            .iter()
            .map(|p| format!("{} ({}{})", p.name, p.color, if p.connected { "" } else { ", desconectado" }))
            .collect::<Vec<_>>()
            .join(", ");
        let queue =
            v.queue.iter().map(|it| format!("  - {} — {} [{:?}]", it.song.title, it.song.artist, it.status)).collect::<Vec<_>>().join("\n");
        ctx.sections.push((
            "Sala".into(),
            format!(
                "- Código: {}\n- Fase: {:?}\n- Jugadores ({}): {}\n- Cola ({}):\n{}\n- Canciones cantadas: {}",
                v.code,
                v.phase,
                v.players.len(),
                players,
                v.queue.len(),
                queue,
                v.history.len()
            ),
        ));
    }
    if let Some(d) = doctor {
        ctx.sections.push(("Doctor".into(), taki_doctor::summary_markdown(&d)));
    }
    let text = taki_logging::report(&ctx, q.lines.unwrap_or(300).min(5000));
    ([(header::CONTENT_TYPE, "text/markdown; charset=utf-8")], text)
}

async fn debug_system() -> Json<Value> {
    Json(json!({ "system": taki_logging::system_info(), "app": taki_logging::meta() }))
}

#[derive(Deserialize)]
struct SearchQ {
    #[serde(default)]
    q: String,
    /// Página (desde 1).
    #[serde(default)]
    page: Option<usize>,
    /// Canciones por página (el buscador del celular pide pocas para no hacer scroll).
    #[serde(default)]
    size: Option<usize>,
}

/// Canciones por página si no se dice cuántas.
const PHONE_PAGE: usize = 30;

/// Cuántas por página: lo pedido, entre 1 y 50.
fn page_size(size: Option<usize>) -> usize {
    size.unwrap_or(PHONE_PAGE).clamp(1, 50)
}

/// `more`: hay otra página. Se pide una de más para saberlo.
fn phone_page(mut songs: Vec<taki_media::library::ListedSong>, size: usize) -> Value {
    let more = songs.len() > size;
    songs.truncate(size);
    json!({ "songs": songs, "more": more })
}

async fn library_search(State(st): St, Query(q): Query<SearchQ>) -> ApiResult<Json<Value>> {
    let page = q.page.unwrap_or(1).max(1);
    let size = page_size(q.size);
    Ok(Json(phone_page(st.library.search_page(&q.q, size + 1, (page - 1) * size)?, size)))
}

async fn players(State(st): St, Query(q): Query<SearchQ>) -> ApiResult<Json<Value>> {
    Ok(Json(json!({ "players": st.library.players(&q.q, 8)? })))
}

/// Letra y archivos de una canción ya preparada.
async fn song(State(st): St, Path(id): Path<String>) -> ApiResult<Response> {
    Ok(match st.library.song(&id)? {
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "La canción no está lista" }))).into_response(),
        Some(s) => Json(json!({
            "song": s.song,
            "lyrics": st.lyrics_for(&s).await,
            // Qué voz canta cada línea (si la canción tiene varias): -1 = todos.
            "parts": st.library.parts(&s.song.id).unwrap_or_default(),
            "audioUrl": format!("/media/{}", file_name(&s.audio)),
            "instrumentalUrl": s.instrumental.as_ref().map(|p| format!("/media/{}", file_name(p))),
            // Voz sola (separada con IA): voz guía y barrido de la letra al ritmo de la voz.
            "vocalsUrl": Some(taki_media::separate::vocals_path(&s.audio)).filter(|p| p.is_file()).map(|p| format!("/media/{}", file_name(&p))),
        }))
        .into_response(),
    })
}

/// El audio original de una canción (para escuchar un pedazo antes de pedirla).
async fn song_audio(State(st): St, Path(id): Path<String>) -> ApiResult<Response> {
    Ok(match st.library.song(&id)? {
        Some(s) => axum::response::Redirect::temporary(&format!("/media/{}", file_name(&s.audio))).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "La canción no está lista" }))).into_response(),
    })
}

/// Melodía de referencia (para dibujar la guía de tono en la TV).
async fn song_melody(State(st): St, Path(id): Path<String>) -> ApiResult<Response> {
    let Some(s) = st.library.song(&id)? else {
        return Ok((StatusCode::NOT_FOUND, Json(json!({ "error": "La canción no está lista" }))).into_response());
    };
    Ok(match st.pipeline.melody(&s).await {
        Some(t) => Json(t).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "Sin melodía para esta canción" }))).into_response(),
    })
}

#[derive(Deserialize)]
struct SuggestQ {
    /// Categorías separadas por coma (`c80,rock`).
    #[serde(default)]
    cats: String,
}

/// Canciones de la biblioteca que entran en las categorías de la noche.
async fn library_suggest(State(st): St, Query(q): Query<SuggestQ>) -> ApiResult<Json<Value>> {
    let cats: Vec<String> = q.cats.split(',').map(str::trim).filter(|c| !c.is_empty()).map(String::from).collect();
    let year = chrono::Datelike::year(&chrono::Local::now()) as u16;
    let songs: Vec<_> =
        st.library.all_songs()?.into_iter().filter(|s| taki_core::genre::in_categories(&s.song, &cats, year)).take(40).collect();
    Ok(Json(json!({ "songs": songs })))
}

async fn library_genres(State(st): St) -> ApiResult<Json<Value>> {
    Ok(Json(json!({ "genres": st.library.genres()?, "themes": taki_core::genre::THEMES })))
}

#[derive(Deserialize)]
struct GenreQ {
    /// Vacío: las que no tienen tema.
    #[serde(default)]
    g: String,
    #[serde(default)]
    page: Option<usize>,
    #[serde(default)]
    size: Option<usize>,
}

async fn library_by_genre(State(st): St, Query(q): Query<GenreQ>) -> ApiResult<Json<Value>> {
    let g = Some(q.g.as_str()).filter(|g| !g.is_empty());
    let page = q.page.unwrap_or(1).max(1);
    let size = page_size(q.size);
    Ok(Json(phone_page(st.library.by_genre_page(g, size + 1, (page - 1) * size)?, size)))
}

async fn groq_get() -> Json<Value> {
    Json(json!({ "configured": taki_media::transcribe::groq_key().is_some() }))
}

#[derive(Deserialize)]
struct GroqKey {
    key: String,
}

/// Guarda la key de Groq en el llavero. Solo desde esta compu: la key no viaja por la red.
async fn groq_set(State(st): St, ConnectInfo(addr): ConnectInfo<SocketAddr>, Json(b): Json<GroqKey>) -> Response {
    if !addr.ip().is_loopback() {
        tracing::warn!(%addr, "intentaron guardar la key de Groq desde otro equipo");
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "La key solo se puede guardar desde la compu donde corre Taki" })))
            .into_response();
    }
    if !b.key.trim().is_empty() {
        if let Err(e) = taki_media::transcribe::check_groq_key(&st.http, &b.key).await {
            tracing::warn!(error = %format!("{e:#}"), "la key de Groq no funcionó");
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Groq no aceptó esa key. Revisa que esté bien copiada." })))
                .into_response();
        }
    }
    match taki_media::transcribe::set_groq_key(&b.key) {
        Ok(()) => {
            tracing::info!(configured = !b.key.trim().is_empty(), "key de Groq actualizada");
            Json(json!({ "configured": !b.key.trim().is_empty() })).into_response()
        }
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "no se pudo guardar la key en el llavero");
            (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "No se pudo guardar la key en el llavero del sistema" })))
                .into_response()
        }
    }
}

fn file_name(p: &std::path::Path) -> String {
    p.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default()
}

/// Audio desde la carpeta de canciones. Soporta `Range` (adelantar/atrasar).
async fn media(State(st): St, Path(file): Path<String>, req: Request) -> Response {
    if file.contains("..") || file.contains('/') || file.contains('\\') {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let path = st.cfg.songs_dir().join(&file);
    if !path.is_file() {
        tracing::warn!(file, "pidieron un audio que no existe");
        return StatusCode::NOT_FOUND.into_response();
    }
    match ServeFile::new(path).oneshot(req).await {
        Ok(mut r) => {
            r.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=86400"));
            r.map(Body::new)
        }
        Err(e) => {
            tracing::error!(error = %e, "error sirviendo audio");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

/// "Los premios de la tribuna", con nombres en vez de IDs.
async fn awards(State(st): St) -> Json<Value> {
    let room = st.room();
    let a = room.crowd_awards();
    let name = |id: &str| room.player(id).map(|p| json!({ "id": p.id, "name": p.name, "color": p.color }));
    let one = |x: &Option<(String, u32)>| x.as_ref().map(|(id, n)| json!({ "player": name(id), "count": n }));
    Json(json!({
        "mostBooSent": one(&a.most_boo_sent),
        "mostFireSent": one(&a.most_fire_sent),
        "mostClapSent": one(&a.most_clap_sent),
        "mostDaleSent": one(&a.most_dale_sent),
        "mostFireReceived": one(&a.most_fire_received),
        "mostBooReceived": one(&a.most_boo_received),
        "topBooPair": a.top_boo_pair.as_ref().map(|(f, t, n)| json!({ "from": name(f), "to": name(t), "count": n })),
    }))
}

#[derive(Deserialize)]
struct QrQ {
    data: String,
}

/// Código QR en SVG (así la web no necesita otra librería).
async fn qr(Query(q): Query<QrQ>) -> Response {
    match qrcode::QrCode::new(q.data.as_bytes()) {
        Ok(code) => {
            let svg = code
                .render::<qrcode::render::svg::Color>()
                .min_dimensions(256, 256)
                .dark_color(qrcode::render::svg::Color("#0B0A14"))
                .light_color(qrcode::render::svg::Color("#FFFFFF"))
                .build();
            ([(header::CONTENT_TYPE, "image/svg+xml")], svg).into_response()
        }
        Err(e) => (StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
