use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};
use std::sync::Mutex;
use tokio::sync::broadcast;

/// Una línea de log tal como la ve la pantalla de debug.
#[derive(Debug, Clone, Serialize)]
pub struct LogEntry {
    pub seq: u64,
    /// Fecha y hora local con zona (RFC 3339, milisegundos).
    pub ts: String,
    pub level: String,
    /// `server`, `tv`, `phone` o `doctor`.
    pub source: String,
    pub target: String,
    pub message: String,
    pub fields: BTreeMap<String, String>,
}

#[derive(Debug, Default, Clone, serde::Deserialize)]
pub struct LogQuery {
    pub level: Option<String>,
    pub source: Option<String>,
    pub q: Option<String>,
    pub limit: Option<usize>,
}

pub struct LogBuffer {
    cap: usize,
    inner: Mutex<(u64, VecDeque<LogEntry>)>,
    tx: broadcast::Sender<LogEntry>,
}

pub(crate) fn level_rank(l: &str) -> u8 {
    match l.to_ascii_uppercase().as_str() {
        "ERROR" => 4,
        "WARN" => 3,
        "INFO" => 2,
        "DEBUG" => 1,
        _ => 0,
    }
}

impl LogBuffer {
    pub fn new(cap: usize) -> Self {
        let (tx, _) = broadcast::channel(512);
        Self { cap: cap.max(10), inner: Mutex::new((0, VecDeque::new())), tx }
    }

    pub fn push(&self, mut e: LogEntry) {
        let mut g = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        g.0 += 1;
        e.seq = g.0;
        if g.1.len() >= self.cap {
            g.1.pop_front();
        }
        g.1.push_back(e.clone());
        drop(g);
        let _ = self.tx.send(e);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<LogEntry> {
        self.tx.subscribe()
    }

    /// Las entradas más recientes que cumplen el filtro, en orden cronológico.
    pub fn query(&self, q: &LogQuery) -> Vec<LogEntry> {
        let min = q.level.as_deref().map(level_rank).unwrap_or(0);
        let needle = q.q.as_deref().map(str::to_lowercase);
        let limit = q.limit.unwrap_or(500).min(5000);
        let g = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        let mut out: Vec<LogEntry> =
            g.1.iter()
                .rev()
                .filter(|e| level_rank(&e.level) >= min)
                .filter(|e| q.source.as_deref().is_none_or(|s| s.is_empty() || e.source == s))
                .filter(|e| {
                    needle.as_deref().is_none_or(|n| {
                        e.message.to_lowercase().contains(n)
                            || e.target.to_lowercase().contains(n)
                            || e.fields.values().any(|v| v.to_lowercase().contains(n))
                    })
                })
                .take(limit)
                .cloned()
                .collect();
        out.reverse();
        out
    }

    pub fn counts(&self) -> BTreeMap<String, usize> {
        let g = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        let mut m = BTreeMap::new();
        for e in &g.1 {
            *m.entry(e.level.clone()).or_insert(0) += 1;
        }
        m
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(level: &str, source: &str, msg: &str) -> LogEntry {
        LogEntry {
            seq: 0,
            ts: "t".into(),
            level: level.into(),
            source: source.into(),
            target: "x".into(),
            message: msg.into(),
            fields: Default::default(),
        }
    }

    #[test]
    fn keeps_capacity_and_order() {
        let b = LogBuffer::new(10);
        for i in 0..25 {
            b.push(e("INFO", "server", &format!("m{i}")));
        }
        let all = b.query(&LogQuery::default());
        assert_eq!(all.len(), 10);
        assert_eq!(all.first().unwrap().message, "m15");
        assert_eq!(all.last().unwrap().message, "m24");
        assert_eq!(all.last().unwrap().seq, 25);
    }

    #[test]
    fn filters_by_level_source_and_text() {
        let b = LogBuffer::new(100);
        b.push(e("DEBUG", "server", "conexión"));
        b.push(e("ERROR", "phone", "falló el micrófono"));
        b.push(e("WARN", "tv", "audio lento"));
        let q = LogQuery { level: Some("warn".into()), ..Default::default() };
        assert_eq!(b.query(&q).len(), 2);
        let q = LogQuery { source: Some("phone".into()), ..Default::default() };
        assert_eq!(b.query(&q)[0].message, "falló el micrófono");
        let q = LogQuery { q: Some("AUDIO".into()), ..Default::default() };
        assert_eq!(b.query(&q).len(), 1);
    }
}
