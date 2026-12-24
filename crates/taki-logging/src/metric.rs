//! Métricas de uso: lo que hace la gente con Taki (canciones cantadas, letras
//! transcritas, modos de juego…), sin nombres ni títulos.
//!
//! Cualquier crate las anota con [`metric`]; el servidor las recoge con
//! [`set_metric_sink`] y las manda a PostHog si el usuario aceptó los términos.
//! Sin receptor (tests, consola), no hacen nada.

use std::sync::OnceLock;
use tokio::sync::mpsc::UnboundedSender;

/// Un evento de uso: nombre en `snake_case` y propiedades sin datos personales.
#[derive(Debug, Clone, PartialEq)]
pub struct Metric {
    pub event: &'static str,
    pub props: serde_json::Value,
}

static SINK: OnceLock<UnboundedSender<Metric>> = OnceLock::new();

/// Quién recibe las métricas (una sola vez por proceso).
pub fn set_metric_sink(tx: UnboundedSender<Metric>) -> bool {
    SINK.set(tx).is_ok()
}

/// Anota un evento de uso. No bloquea nunca.
pub fn metric(event: &'static str, props: serde_json::Value) {
    tracing::debug!(event, props = %props, "métrica");
    if let Some(tx) = SINK.get() {
        let _ = tx.send(Metric { event, props });
    }
}
