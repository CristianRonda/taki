//! Rutas HTTP. Todas devuelven JSON salvo el reporte (Markdown) y el audio.

use crate::state::{now_ms, AppState};
use axum::body::Body;
use axum::extract::{ConnectInfo, Path, Query, Request, State, WebSocketUpgrade};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Redirect, Response};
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
        .route("/doctor", get(doctor_get))
        .route("/doctor/run", post(doctor_run))
        .route("/doctor/fix/{id}", post(doctor_fix))
        .route("/doctor/fix-all", post(doctor_fix_all))
        .route("/logs", get(logs_get).post(logs_post))
        .route("/logs/stream", get(logs_stream))
        .route("/debug/report", get(debug_report))
        .route("/debug/system", get(debug_system))
        .route("/library/search", get(library_search))
        .route("/players", get(players))
        .route("/songs/{id}", get(song))
        .route("/awards", get(awards))
        .route("/qr", get(qr));

    let mut app = Router::new()
        .route("/ws", get(ws_upgrade))
        .route("/media/{file}", get(media))
        .nest("/api", api)
        .route("/", get(|| async { Redirect::temporary("/tv") }));

    if let Some(dir) = st.cfg.web_dir.clone() {
        let index = dir.join("index.html");
        app = app.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)));
    } else {
        app = app.fallback(|| async {
            (StatusCode::NOT_FOUND, "Taki: no encuentro la web compilada. Corre `bun run build` en apps/web o define TAKI_WEB_DIR.")
        });
    }
    app.layer(middleware::from_fn(log_requests)).with_state(st)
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
        (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": format!("{:#}", self.0) }))).into_response()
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
        "version": i.version, "commit": crate::GIT_COMMIT, "joinUrl": i.join_url, "demo": st.cfg.demo,
        "port": st.port(), "dataDir": st.cfg.paths.data, "roomCode": st.room().code(),
    }))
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

async fn doctor_fix(State(st): St, Path(id): Path<String>) -> ApiResult<Json<Value>> {
    let out = taki_doctor::run_fix(&st.doctor_ctx(true), &id).await?;
    let report = st.run_doctor(true).await;
    Ok(Json(json!({ "outcome": out, "report": report })))
}

async fn doctor_fix_all(State(st): St) -> ApiResult<Json<Value>> {
    let before = st.run_doctor(true).await;
    let mut outcomes = vec![];
    for c in before.checks.iter().filter(|c| matches!(c.status, taki_doctor::Status::Warn | taki_doctor::Status::Error)) {
        if let Some(f) = &c.fix {
            outcomes.push(taki_doctor::run_fix(&st.doctor_ctx(true), &f.id).await?);
        }
    }
    let report = st.run_doctor(true).await;
    Ok(Json(json!({ "outcomes": outcomes, "report": report })))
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
}

async fn library_search(State(st): St, Query(q): Query<SearchQ>) -> ApiResult<Json<Value>> {
    Ok(Json(json!({ "songs": st.library.search(&q.q, 30)? })))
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
            "lyrics": s.lyrics,
            "audioUrl": format!("/media/{}", file_name(&s.audio)),
            "instrumentalUrl": s.instrumental.as_ref().map(|p| format!("/media/{}", file_name(p))),
        }))
        .into_response(),
    })
}

fn file_name(p: &std::path::Path) -> String {
    p.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default()
}

/// Audio desde la carpeta de canciones. Soporta `Range` (adelantar/atrasar).
async fn media(State(st): St, Path(file): Path<String>, req: Request) -> Response {
    if file.contains("..") || file.contains('/') || file.contains('\\') {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let path = st.cfg.paths.songs().join(&file);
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
