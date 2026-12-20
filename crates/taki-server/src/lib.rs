//! Servidor de Taki. Lo usan el binario `taki` (consola, Docker) y la app de
//! escritorio (Tauri), que lo arranca por dentro.
//!
//! Rutas principales (detalle en `docs/ARCHITECTURE.md`):
//! - `/ws`              WebSocket de la sala (TV y celulares)
//! - `/api/*`           salud, Doctor, logs, reporte de debug, biblioteca
//! - `/media/{id}`      audio de cada canción (con soporte de rangos)
//! - `/tv`, `/join`, `/phone`, `/debug`  la web (apps/web)

mod api;
mod state;
mod ws;

pub use state::AppState;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use taki_media::Paths;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const GIT_COMMIT: &str = env!("TAKI_GIT_COMMIT");

#[derive(Debug, Clone)]
pub struct Config {
    pub port: u16,
    /// Canciones inventadas, sin internet (tests, Docker, CI).
    pub demo: bool,
    pub paths: Paths,
    /// Carpeta con la web compilada (`apps/web/dist`).
    pub web_dir: Option<PathBuf>,
    /// Actualizar yt-dlp solo al arrancar si hay versión nueva.
    pub auto_update: bool,
}

pub struct Running {
    pub addr: SocketAddr,
    pub state: Arc<AppState>,
    pub task: tokio::task::JoinHandle<()>,
}

/// Busca la web compilada: `TAKI_WEB_DIR`, junto al ejecutable o en el repo.
pub fn find_web_dir() -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = vec![];
    if let Some(p) = std::env::var_os("TAKI_WEB_DIR") {
        c.push(p.into());
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            c.push(d.join("web"));
            c.push(d.join("../Resources/web"));
        }
    }
    c.push("apps/web/dist".into());
    c.push("../../apps/web/dist".into());
    c.into_iter().find(|p| p.join("index.html").is_file())
}

/// Revisa con el Doctor, actualiza yt-dlp si hace falta y abre el puerto.
pub async fn start(cfg: Config) -> anyhow::Result<Running> {
    cfg.paths.ensure()?;
    let state = AppState::new(cfg.clone()).await?;

    let report = state.run_doctor(false).await;
    if cfg.auto_update && !cfg.demo {
        if let Some(c) = report.get("ytdlp").filter(|c| c.fix.is_some() && c.status != taki_doctor::Status::Ok) {
            tracing::info!(detail = %c.detail, "actualizando yt-dlp antes de empezar");
            match taki_doctor::run_fix(&state.doctor_ctx(false), "install-ytdlp").await {
                Ok(o) if o.ok => tracing::info!("yt-dlp actualizado"),
                Ok(o) => tracing::error!(output = %o.output.join(" | "), "no se pudo actualizar yt-dlp"),
                Err(e) => tracing::error!(error = %format!("{e:#}"), "no se pudo actualizar yt-dlp"),
            }
            state.run_doctor(false).await;
        }
    }

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", cfg.port))
        .await
        .map_err(|e| anyhow::anyhow!("no pude abrir el puerto {}: {e}", cfg.port))?;
    let addr = listener.local_addr()?;
    state.set_port(addr.port());
    let app = api::router(state.clone());
    state.spawn_ticker();
    // El Doctor del arranque vio el puerto libre; ahora es nuestro.
    let st = state.clone();
    tokio::spawn(async move {
        st.run_doctor(true).await;
    });
    tracing::info!(port = addr.port(), demo = cfg.demo, web = ?cfg.web_dir, join_url = %state.info().join_url, "servidor escuchando");
    let task = tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await {
            tracing::error!(error = %e, "el servidor se detuvo");
        }
    });
    Ok(Running { addr, state, task })
}
