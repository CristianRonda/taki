//! El Doctor revisa que la compu esté lista para la noche de karaoke y, si
//! algo falta, lo instala con los scripts de `scripts/install/`.
//!
//! Lo usan la pantalla Doctor de la TV (`/api/doctor`) y la consola
//! (`taki doctor`). Cada revisión y cada arreglo queda en el log.

mod browser;
mod checks;
mod fixes;

pub use browser::open_in_browser;
pub use checks::{lan_ip, public_host, tv_host};
pub use fixes::{run_fix, FixOutcome, FIXES};

use serde::Serialize;
use std::time::Instant;
use taki_media::Paths;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Status {
    Ok,
    Warn,
    Error,
    /// Solo informativo (cosas de próximas versiones, consejos).
    Info,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FixRef {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Check {
    pub id: String,
    pub title: String,
    pub status: Status,
    pub detail: String,
    /// Si falla, no se puede empezar la noche.
    pub blocking: bool,
    pub fix: Option<FixRef>,
    #[ts(type = "number")]
    pub ms: u64,
}

impl Check {
    pub fn new(id: &str, title: &str, status: Status, detail: impl Into<String>) -> Self {
        Self { id: id.into(), title: title.into(), status, detail: detail.into(), blocking: false, fix: None, ms: 0 }
    }
    pub fn blocking(mut self) -> Self {
        self.blocking = true;
        self
    }
    pub fn with_fix(mut self, id: &str, label: &str) -> Self {
        self.fix = Some(FixRef { id: id.into(), label: label.into() });
        self
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DoctorReport {
    pub ran_at: String,
    /// `true` si no hay errores que bloqueen.
    pub ready: bool,
    pub checks: Vec<Check>,
}

impl DoctorReport {
    pub fn get(&self, id: &str) -> Option<&Check> {
        self.checks.iter().find(|c| c.id == id)
    }
}

#[derive(Clone)]
pub struct DoctorCtx {
    pub paths: Paths,
    pub http: reqwest::Client,
    pub demo: bool,
    pub port: u16,
    /// Puerto HTTPS abierto (para el micrófono del celular).
    pub https_port: Option<u16>,
    /// Si el servidor ya está corriendo, el puerto ocupado es el nuestro.
    pub server_running: bool,
}

pub async fn run_all(ctx: &DoctorCtx) -> DoctorReport {
    let started = Instant::now();
    macro_rules! timed {
        ($f:expr) => {
            async {
                let t = Instant::now();
                let mut c = $f.await;
                c.ms = t.elapsed().as_millis() as u64;
                c
            }
        };
    }
    let (a, b, c, d, e, f, g, h) = tokio::join!(
        timed!(checks::ytdlp(ctx)),
        timed!(checks::ffmpeg(ctx)),
        timed!(checks::data_dir(ctx)),
        timed!(checks::disk(ctx)),
        timed!(checks::lan(ctx)),
        timed!(checks::internet(ctx)),
        timed!(checks::lyrics(ctx)),
        timed!(checks::port(ctx)),
    );
    let mut checks = vec![a, b, c, d, e, f, g, h];
    checks.push(checks::ai_lyrics(ctx));
    checks.push(checks::separator(ctx));
    checks.push(checks::mic(ctx));
    checks.extend(checks::later());
    let ready = !checks.iter().any(|c| c.blocking && c.status == Status::Error);
    for c in &checks {
        match c.status {
            Status::Error => {
                tracing::error!(target: "taki_doctor", check = %c.id, blocking = c.blocking, ms = c.ms, "{}: {}", c.title, c.detail)
            }
            Status::Warn => tracing::warn!(target: "taki_doctor", check = %c.id, ms = c.ms, "{}: {}", c.title, c.detail),
            _ => tracing::debug!(target: "taki_doctor", check = %c.id, ms = c.ms, "{}: {}", c.title, c.detail),
        }
    }
    tracing::info!(target: "taki_doctor", ready, ms = started.elapsed().as_millis() as u64, "revisión del Doctor terminada");
    DoctorReport { ran_at: chrono::Local::now().to_rfc3339(), ready, checks }
}

/// Tabla para la consola (`taki doctor`).
pub fn render_table(r: &DoctorReport) -> String {
    let mut s = String::from("\n  Doctor de Taki\n  ──────────────\n");
    for c in &r.checks {
        let icon = match c.status {
            Status::Ok => "✅",
            Status::Warn => "⚠️ ",
            Status::Error => "❌",
            Status::Info => "ℹ️ ",
        };
        s += &format!("  {icon} {:<28} {}\n", c.title, c.detail);
        if let (Some(f), true) = (&c.fix, matches!(c.status, Status::Warn | Status::Error)) {
            s += &format!("      → arreglo: taki doctor --fix {}   ({})\n", f.id, f.label);
        }
    }
    s += if r.ready { "\n  Todo listo para cantar 🎤\n" } else { "\n  Hay cosas que arreglar antes de empezar.\n" };
    s
}

/// Resumen corto para el reporte de debug.
pub fn summary_markdown(r: &DoctorReport) -> String {
    r.checks.iter().map(|c| format!("- [{:?}] {}: {}", c.status, c.title, c.detail)).collect::<Vec<_>>().join("\n")
}
