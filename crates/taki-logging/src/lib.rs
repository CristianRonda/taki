//! Módulo de logs de Taki.
//!
//! - Todo evento (`tracing`) va a tres destinos: la consola, un archivo JSON
//!   rotativo por día (`<logs>/taki.log.AAAA-MM-DD`) y un búfer en memoria que
//!   alimenta la pantalla de debug en vivo.
//! - Los logs de la TV y los celulares entran por [`ingest_client`] y quedan
//!   en el mismo flujo, con `source = tv | phone`.
//! - Un panic se registra con su backtrace y además se guarda en `crash-*.txt`.
//! - [`report`] arma un texto listo para copiar y enviar al desarrollador.

mod buffer;
mod files;
mod layer;
mod metric;
mod report;
mod system;

pub use buffer::{LogBuffer, LogEntry, LogQuery};
pub use files::{format_json_line, tail_from_disk};
pub use metric::{metric, set_metric_sink, Metric};
pub use report::{report, ReportContext};
pub use system::{system_info, SystemInfo};

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use tracing_subscriber::{fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter, Layer};

static BUFFER: OnceLock<Arc<LogBuffer>> = OnceLock::new();
static META: OnceLock<AppMeta> = OnceLock::new();

/// Datos fijos de la app que acompañan a cada reporte.
#[derive(Debug, Clone, serde::Serialize)]
pub struct AppMeta {
    pub app_version: String,
    pub git_commit: String,
    pub build_profile: String,
    pub started_at: chrono::DateTime<chrono::Local>,
    pub log_dir: PathBuf,
}

pub struct LogConfig {
    pub log_dir: PathBuf,
    pub app_version: String,
    pub git_commit: String,
    /// Filtro estilo `RUST_LOG`. Por defecto `info,taki=debug`.
    pub filter: Option<String>,
    /// Días que se guardan los archivos de log.
    pub keep_days: u64,
    pub buffer_capacity: usize,
}

/// Mantener vivo mientras corra la app: al soltarlo se vacía el archivo.
pub struct LogGuard {
    _file: tracing_appender::non_blocking::WorkerGuard,
}

pub fn buffer() -> Arc<LogBuffer> {
    BUFFER.get_or_init(|| Arc::new(LogBuffer::new(5000))).clone()
}

pub fn meta() -> Option<&'static AppMeta> {
    META.get()
}

pub fn init(cfg: LogConfig) -> anyhow::Result<LogGuard> {
    std::fs::create_dir_all(&cfg.log_dir)?;
    cleanup_old_logs(&cfg.log_dir, cfg.keep_days);
    let _ = BUFFER.set(Arc::new(LogBuffer::new(cfg.buffer_capacity)));
    let _ = META.set(AppMeta {
        app_version: cfg.app_version.clone(),
        git_commit: cfg.git_commit.clone(),
        build_profile: if cfg!(debug_assertions) { "debug".into() } else { "release".into() },
        started_at: chrono::Local::now(),
        log_dir: cfg.log_dir.clone(),
    });

    let filter = cfg
        .filter
        .or_else(|| std::env::var("TAKI_LOG").ok())
        .unwrap_or_else(|| "info,taki=debug,taki_server=debug,taki_media=debug,taki_doctor=debug,taki_core=debug,tower_http=info".into());

    let appender = tracing_appender::rolling::daily(&cfg.log_dir, "taki.log");
    let (file_writer, guard) = tracing_appender::non_blocking(appender);

    let file_layer = fmt::layer()
        .json()
        .with_current_span(false)
        .with_span_list(false)
        .with_target(true)
        .with_thread_names(true)
        .with_writer(file_writer)
        .with_filter(EnvFilter::new(&filter));
    let console_layer = fmt::layer().with_target(true).compact().with_filter(EnvFilter::new(&filter));
    let buffer_layer = layer::BufferLayer::new(buffer()).with_filter(EnvFilter::new(&filter));

    tracing_subscriber::registry()
        .with(console_layer)
        .with(file_layer)
        .with(buffer_layer)
        .try_init()
        .map_err(|e| anyhow::anyhow!("no se pudo iniciar el logger: {e}"))?;

    install_panic_hook(cfg.log_dir.clone());
    let sys = system_info();
    tracing::info!(
        target: "taki::startup",
        version = %cfg.app_version,
        commit = %cfg.git_commit,
        os = %format!("{} {}", sys.os_name, sys.os_version),
        arch = %sys.arch,
        cpu = %sys.cpu_brand,
        cores = sys.cpu_cores,
        ram_gb = format!("{:.1}", sys.memory_total_mb as f64 / 1024.0),
        locale = %sys.locale,
        timezone = %sys.timezone,
        log_dir = %cfg.log_dir.display(),
        "Taki iniciado"
    );
    Ok(LogGuard { _file: guard })
}

/// Logger mínimo para tests y herramientas de consola (sin archivo).
pub fn init_for_tests() {
    let _ = tracing_subscriber::registry().with(layer::BufferLayer::new(buffer())).try_init();
}

/// Registra un log que llegó desde la TV o un celular.
pub fn ingest_client(entry: ClientLog) {
    let level = entry.level.to_ascii_lowercase();
    let ctx = serde_json::to_string(&entry.context).unwrap_or_default();
    let stack = entry.stack.unwrap_or_default();
    macro_rules! ev {
        ($lvl:expr) => {
            tracing::event!(target: "taki::client", $lvl,
                source = %entry.source,
                client_ts = %entry.ts,
                stack = %stack,
                context = %ctx,
                "{}", entry.message)
        };
    }
    match level.as_str() {
        "error" => ev!(tracing::Level::ERROR),
        "warn" => ev!(tracing::Level::WARN),
        "debug" => ev!(tracing::Level::DEBUG),
        "trace" => ev!(tracing::Level::TRACE),
        _ => ev!(tracing::Level::INFO),
    }
}

/// Un log enviado por el navegador (TV o celular).
#[derive(Debug, Clone, serde::Deserialize, serde::Serialize)]
pub struct ClientLog {
    pub source: String,
    pub level: String,
    pub message: String,
    pub ts: String,
    #[serde(default)]
    pub stack: Option<String>,
    #[serde(default)]
    pub context: serde_json::Value,
}

fn install_panic_hook(log_dir: PathBuf) {
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let bt = std::backtrace::Backtrace::force_capture();
        let location = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let msg = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "panic sin mensaje".into());
        tracing::error!(target: "taki::panic", location = %location, backtrace = %bt, "PANIC: {msg}");
        let name = format!("crash-{}.txt", chrono::Local::now().format("%Y%m%d-%H%M%S"));
        let body = format!("Taki crash\nfecha: {}\nmensaje: {msg}\nubicación: {location}\n\n{bt}\n", chrono::Local::now().to_rfc3339());
        let _ = std::fs::write(log_dir.join(name), body);
        prev(info);
    }));
}

fn cleanup_old_logs(dir: &Path, keep_days: u64) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let limit = std::time::Duration::from_secs(keep_days * 86_400);
    for e in rd.flatten() {
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|m| m.elapsed().ok()).is_some_and(|age| age > limit);
        if old {
            let _ = std::fs::remove_file(e.path());
        }
    }
}
