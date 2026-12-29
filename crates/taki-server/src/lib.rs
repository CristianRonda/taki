//! Servidor de Taki. Lo usan el binario `taki` (consola, Docker) y la app de
//! escritorio (Tauri), que lo arranca por dentro.
//!
//! Rutas principales (detalle en `docs/ARCHITECTURE.md`):
//! - `/ws`              WebSocket de la sala (TV y celulares)
//! - `/api/*`           salud, Doctor, logs, reporte de debug, biblioteca
//! - `/media/{id}`      audio de cada canción (con soporte de rangos)
//! - `/tv`, `/join`, `/phone`, `/debug`  la web (apps/web)
//!
//! Además escucha por HTTPS (puerto 7443 o `TAKI_HTTPS_PORT`) para que los
//! celulares puedan usar el micrófono.

mod activity;
mod admin;
mod ai;
mod ai_queue;
mod api;
mod census;
mod guard;
mod import;
mod jobs;
pub mod mcp;
mod people;
mod review;
mod state;
mod telemetry;
pub mod terms;
mod tls;
mod trivia;
mod wait;
mod ws;
mod youtube;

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

impl Config {
    /// El modo demo guarda su biblioteca aparte. Si compartiera `taki.db` con el
    /// modo real, una canción inventada quedaría en caché con el id del video y
    /// después saldría en lugar de la verdadera.
    pub fn db_path(&self) -> PathBuf {
        if self.demo {
            self.paths.data.join("demo").join("taki.db")
        } else {
            self.paths.db()
        }
    }
    pub fn songs_dir(&self) -> PathBuf {
        if self.demo {
            self.paths.data.join("demo").join("songs")
        } else {
            self.paths.songs()
        }
    }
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
    state.forget_late_auto_offsets();
    state.forget_old_reviews();
    if state.mark_reviews_for_dtw() && crate::review::spawn(&state).is_ok() {
        tracing::info!("revisión de letras: arranca sola para rehacerlas con DTW");
    }
    state.spawn_separate_library();
    state.spawn_compact_library();
    // Una carga de canciones que quedó a medias (se cerró Taki): sigue sola.
    if state.imports.pending() {
        crate::import::spawn(&state);
    }
    // Sin los términos aceptados no se instala ni se actualiza nada.
    if cfg.auto_update && !cfg.demo && state.terms.ok() {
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
    // Una separación de voz que quedó a medias se termina sola, en segundo plano (baja
    // el modelo, ~1 GB): la sala abre igual y, cuando acaba, se separa la biblioteca.
    if cfg.auto_update
        && !cfg.demo
        && state.terms.ok()
        && taki_media::separate::Separator::half_installed(&cfg.paths.bin())
        && taki_media::tools::find(taki_media::tools::Tool::Ffmpeg, &cfg.paths.bin()).is_some()
    {
        let st = state.clone();
        tokio::spawn(async move {
            tracing::info!("la separación de voz quedó a medias: se termina de instalar");
            match taki_doctor::run_fix(&st.doctor_ctx(true), "install-separator").await {
                Ok(o) if o.ok => {
                    tracing::info!("separación de voz lista");
                    st.spawn_separate_library();
                }
                Ok(o) => tracing::error!(output = %o.output.join(" | "), "no se pudo terminar la separación de voz"),
                Err(e) => tracing::error!(error = %format!("{e:#}"), "no se pudo terminar la separación de voz"),
            }
            st.run_doctor(true).await;
        });
    }

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", cfg.port)).await.map_err(|e| bind_error(cfg.port, &e))?;
    let addr = listener.local_addr()?;
    state.set_port(addr.port());
    let app = api::router(state.clone());
    state.spawn_ticker();
    telemetry::spawn(&state);
    state.telemetry.capture("app_started", serde_json::json!({ "library_songs": state.info().library_songs, "$set": { "app_version": env!("CARGO_PKG_VERSION"), "os": std::env::consts::OS } }));
    crate::ai_queue::spawn(&state);
    if cfg.port != 0 {
        start_https(&state, app.clone()).await;
    }
    // El Doctor del arranque vio el puerto libre; ahora es nuestro.
    let st = state.clone();
    tokio::spawn(async move {
        st.run_doctor(true).await;
    });
    tracing::info!(port = addr.port(), demo = cfg.demo, web = ?cfg.web_dir, join_url = %state.info().join_url, secure_join_url = ?state.info().secure_join_url, "servidor escuchando");
    let task = tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await {
            tracing::error!(error = %e, "el servidor se detuvo");
        }
    });
    Ok(Running { addr, state, task })
}

/// El caso común es otro Taki abierto (la app y `taki serve` a la vez): se dice qué
/// hacer en vez del texto del sistema, que es lo que ve la persona en la ventana.
fn bind_error(port: u16, e: &std::io::Error) -> anyhow::Error {
    if e.kind() == std::io::ErrorKind::AddrInUse {
        anyhow::anyhow!(
            "Otro programa ya usa el puerto {port}. Si Taki ya está abierto (o corre `taki serve`), ciérralo y vuelve a abrir Taki."
        )
    } else {
        anyhow::anyhow!("no pude abrir el puerto {port}: {e}")
    }
}

/// Abre el puerto HTTPS. Si no se puede, Taki sigue sin micrófono en el celular.
async fn start_https(state: &Arc<AppState>, app: axum::Router) {
    let port: u16 = std::env::var("TAKI_HTTPS_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7443);
    let mut hosts = vec!["localhost".to_string(), "127.0.0.1".to_string()];
    hosts.extend(taki_doctor::public_host());
    // Varias librerías traen rustls: se elige el proveedor de cifrado una vez.
    // `ring` está marcado obsoleto solo por no traer cifrado poscuántico; para la
    // red de la casa alcanza y evita compilar aws-lc (C y CMake).
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let res = async {
        let (cert, key) = tls::ensure_cert(&state.cfg.paths.data.join("tls"), &hosts)?;
        let config = axum_server::tls_rustls::RustlsConfig::from_pem(cert, key).await?;
        let listener = std::net::TcpListener::bind(("0.0.0.0", port))?;
        let bound = listener.local_addr()?.port();
        Ok::<_, anyhow::Error>((axum_server::from_tcp_rustls(listener, config), bound))
    }
    .await;
    match res {
        Ok((server, bound)) => {
            state.set_https_port(bound);
            tokio::spawn(async move {
                if let Err(e) = server.serve(app.into_make_service_with_connect_info::<SocketAddr>()).await {
                    tracing::error!(error = %e, "el servidor HTTPS se detuvo");
                }
            });
        }
        Err(e) => {
            tracing::warn!(port, error = %format!("{e:#}"), "no se pudo abrir HTTPS; el micrófono del celular no va a estar disponible")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(demo: bool) -> Config {
        Config { port: 0, demo, paths: Paths { data: PathBuf::from("/datos") }, web_dir: None, auto_update: false }
    }

    #[test]
    fn demo_no_comparte_biblioteca_con_el_modo_real() {
        let (real, demo) = (cfg(false), cfg(true));
        assert_eq!(real.db_path(), PathBuf::from("/datos/taki.db"));
        assert_eq!(real.songs_dir(), PathBuf::from("/datos/songs"));
        assert_ne!(demo.db_path(), real.db_path());
        assert!(!demo.songs_dir().starts_with(real.songs_dir()));
    }
}

#[cfg(test)]
mod bind_error_tests {
    use super::bind_error;

    #[test]
    fn port_in_use_says_what_to_do() {
        let e = std::io::Error::from(std::io::ErrorKind::AddrInUse);
        let msg = format!("{:#}", bind_error(7777, &e));
        assert!(msg.contains("Otro programa ya usa el puerto 7777"), "{msg}");
        assert!(msg.contains("ciérralo"), "{msg}");
    }

    #[test]
    fn other_errors_keep_the_system_detail() {
        let e = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        assert!(format!("{:#}", bind_error(80, &e)).starts_with("no pude abrir el puerto 80"));
    }
}
