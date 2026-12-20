use crate::buffer::{LogBuffer, LogEntry};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::sync::Arc;
use tracing::field::{Field, Visit};
use tracing::{Event, Subscriber};
use tracing_subscriber::layer::Context;
use tracing_subscriber::Layer;

/// Copia cada evento al búfer en memoria (pantalla de debug).
pub struct BufferLayer {
    buf: Arc<LogBuffer>,
}

impl BufferLayer {
    pub fn new(buf: Arc<LogBuffer>) -> Self {
        Self { buf }
    }
}

#[derive(Default)]
struct Collect {
    message: String,
    fields: BTreeMap<String, String>,
}

impl Visit for Collect {
    fn record_str(&mut self, f: &Field, v: &str) {
        if f.name() == "message" {
            self.message = v.to_string();
        } else {
            self.fields.insert(f.name().to_string(), v.to_string());
        }
    }
    fn record_debug(&mut self, f: &Field, v: &dyn std::fmt::Debug) {
        let mut s = String::new();
        let _ = write!(s, "{v:?}");
        if f.name() == "message" {
            self.message = s;
        } else {
            self.fields.insert(f.name().to_string(), s);
        }
    }
}

impl<S: Subscriber> Layer<S> for BufferLayer {
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        let meta = event.metadata();
        let mut c = Collect::default();
        event.record(&mut c);
        let source = c.fields.remove("source").unwrap_or_else(|| {
            if meta.target().starts_with("taki_doctor") || meta.target().starts_with("taki::doctor") {
                "doctor".into()
            } else {
                "server".into()
            }
        });
        // Quitar campos vacíos para que el reporte se lea mejor.
        c.fields.retain(|_, v| !v.is_empty() && v != "null");
        self.buf.push(LogEntry {
            seq: 0,
            ts: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, false),
            level: meta.level().to_string(),
            source,
            target: meta.target().to_string(),
            message: c.message,
            fields: c.fields,
        });
    }
}
