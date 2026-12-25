//! Lo que Taki está haciendo en segundo plano, en un solo lugar, para la
//! burbuja de actividad (admin y TV): canciones que se preparan para la cola,
//! carga de canciones, separación de voz con IA, revisión de letras, paquetes y
//! los arreglos de una canción que se pidieron desde el admin.

use crate::state::AppState;
use serde::Serialize;
use std::sync::{Arc, Mutex};
use taki_core::{ItemStatus, PrepStage};

/// Una tarea en marcha.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    /// `queue` · `import` · `separate` · `review` · `fixAll` · `export` · `package` · `fix`
    pub kind: &'static str,
    /// Qué arreglo (`fix`: `fromAudio` · `resync` · `reanalyze` · `voices`; `fixAll`: `shift` · `resync` · `choose`).
    pub what: Option<&'static str>,
    /// La canción (o el paquete) de ahora.
    pub title: Option<String>,
    pub artist: Option<String>,
    /// En qué paso va la de ahora y cuánto lleva de ese paso.
    pub stage: Option<PrepStage>,
    pub pct: Option<u8>,
    /// Cuántas van y cuántas son en total.
    pub done: Option<usize>,
    pub total: Option<usize>,
    /// Lo que encontró (revisión de letras: cuántas tienen algo).
    pub found: Option<usize>,
    /// Por qué está en pausa (`singing`, `busy`, `importing`).
    pub waiting: Option<&'static str>,
    /// Desde cuándo trabaja en la de ahora (ms).
    pub since_ms: Option<u64>,
}

/// La separación con IA en segundo plano (la lleva `AppState::separate_library`).
#[derive(Debug, Clone, Default)]
pub struct Separating {
    pub title: String,
    pub artist: String,
    pub since_ms: u64,
    /// Cuántas faltan, contando la de ahora.
    pub left: usize,
}

/// Un arreglo de una canción que alguien pidió desde el admin (sacar la letra
/// del audio, sincronizarla, volver a analizar, reconocer las voces).
#[derive(Debug, Clone)]
struct Fix {
    n: u64,
    what: &'static str,
    title: String,
    artist: String,
    since_ms: u64,
}

#[derive(Default)]
pub struct Activity {
    pub separating: Mutex<Option<Separating>>,
    fixes: Arc<Mutex<Vec<Fix>>>,
    next: std::sync::atomic::AtomicU64,
}

/// Mientras vive, el arreglo sale en la burbuja. Se quita solo al terminar,
/// salga bien, falle o se corte la conexión.
pub struct FixGuard {
    fixes: Arc<Mutex<Vec<Fix>>>,
    n: u64,
}

impl Drop for FixGuard {
    fn drop(&mut self) {
        self.fixes.lock().unwrap().retain(|f| f.n != self.n);
    }
}

impl Activity {
    pub fn fix(&self, what: &'static str, title: &str, artist: &str) -> FixGuard {
        let n = self.next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let f = Fix { n, what, title: title.to_string(), artist: artist.to_string(), since_ms: crate::state::now_ms() };
        self.fixes.lock().unwrap().push(f);
        FixGuard { fixes: self.fixes.clone(), n }
    }
}

pub fn snapshot(st: &AppState) -> Vec<Task> {
    let mut out = vec![];

    // Arreglos de una canción pedidos desde el admin: primero, porque
    // alguien acaba de tocar el botón y está esperando.
    for f in st.activity.fixes.lock().unwrap().iter() {
        out.push(Task {
            kind: "fix",
            what: Some(f.what),
            title: Some(f.title.clone()),
            artist: Some(f.artist.clone()),
            since_ms: Some(f.since_ms),
            ..Default::default()
        });
    }

    // Canciones de la cola que todavía se preparan (las pidieron desde un celular).
    let preparing: Vec<_> = st
        .room()
        .queue()
        .iter()
        .filter_map(|i| match &i.status {
            ItemStatus::Preparing { stage, pct } => Some((i.song.title.clone(), i.song.artist.clone(), *stage, *pct)),
            _ => None,
        })
        .collect();
    if let Some((title, artist, stage, pct)) = preparing.first().cloned() {
        out.push(Task {
            kind: "queue",
            title: Some(title),
            artist: Some(artist),
            stage: Some(stage),
            pct: Some(pct),
            total: Some(preparing.len()),
            ..Default::default()
        });
    }

    // Carga de canciones desde /admin.
    {
        // Como la pantalla de carga: los links que no son de YouTube no cuentan.
        let all = st.imports.items.lock().unwrap();
        let items: Vec<_> = all.iter().filter(|i| i.id.is_some()).collect();
        let open = items.iter().any(|i| matches!(i.state, "waiting" | "working"));
        if st.imports.running() && open {
            let now = items.iter().find(|i| i.state == "working");
            out.push(Task {
                kind: "import",
                title: now.and_then(|i| i.title.clone()),
                artist: now.and_then(|i| i.artist.clone()),
                stage: now.and_then(|i| i.stage),
                pct: now.map(|i| i.pct),
                done: Some(items.iter().filter(|i| matches!(i.state, "ready" | "exists" | "failed")).count()),
                total: Some(items.len()),
                waiting: st.imports.waiting_for.lock().unwrap().map(|w| w.as_str()),
                since_ms: now.and_then(|i| i.started_ms),
                ..Default::default()
            });
        }
    }

    // Voz separada con IA de las que se agregaron antes de instalarla.
    if let Some(s) = st.activity.separating.lock().unwrap().clone() {
        out.push(Task {
            kind: "separate",
            title: Some(s.title),
            artist: Some(s.artist),
            total: Some(s.left),
            since_ms: Some(s.since_ms),
            waiting: st.someone_singing().then_some("singing"),
            ..Default::default()
        });
    }

    // Revisión de letras con Whisper.
    if st.reviews.running() {
        let p = st.reviews.progress.lock().unwrap().clone();
        out.push(Task {
            kind: "review",
            title: p.current.as_ref().map(|c| c.title.clone()),
            artist: p.current.as_ref().map(|c| c.artist.clone()),
            done: Some(p.done),
            total: Some(p.total),
            found: Some(p.found),
            waiting: p.waiting_for,
            since_ms: p.current.map(|c| c.since_ms),
            ..Default::default()
        });
    }

    // «Arreglar todas» las letras que se pueden arreglar solas.
    if let Some(p) = st.reviews.fixing.lock().unwrap().clone() {
        out.push(Task {
            kind: "fixAll",
            what: p.what,
            title: p.current.as_ref().map(|c| c.title.clone()),
            artist: p.current.as_ref().map(|c| c.artist.clone()),
            done: Some(p.done),
            total: Some(p.total),
            found: Some(p.fixed),
            since_ms: p.current.map(|c| c.since_ms),
            ..Default::default()
        });
    }

    // Paquetes .taki que se arman o se importan.
    for (kind, view) in [("export", st.jobs.export_view()), ("package", st.jobs.import_view())] {
        if let Some(v) = view.filter(|v| v.state == "working") {
            out.push(Task {
                kind,
                title: (!v.name.is_empty()).then_some(v.name),
                done: Some(v.done),
                total: Some(v.total),
                since_ms: Some(v.started_ms),
                ..Default::default()
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fix_shows_while_it_runs() {
        let a = Activity::default();
        let one = a.fix("fromAudio", "Lo Dudo", "José José");
        {
            let _two = a.fix("resync", "Bolero Falaz", "Aterciopelados");
            assert_eq!(a.fixes.lock().unwrap().len(), 2);
        }
        let left: Vec<_> = a.fixes.lock().unwrap().iter().map(|f| f.what).collect();
        assert_eq!(left, ["fromAudio"]);
        drop(one);
        assert!(a.fixes.lock().unwrap().is_empty());
    }
}
