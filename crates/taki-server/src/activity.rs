//! Lo que Taki está haciendo en segundo plano, en un solo lugar, para la
//! burbuja de actividad (admin y TV): canciones que se preparan para la cola,
//! carga de canciones, separación de voz con IA, revisión de letras y paquetes.

use crate::state::AppState;
use serde::Serialize;
use std::sync::Mutex;
use taki_core::{ItemStatus, PrepStage};

/// Una tarea en marcha.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    /// `queue` · `import` · `separate` · `review` · `export` · `package`
    pub kind: &'static str,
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

#[derive(Default)]
pub struct Activity {
    pub separating: Mutex<Option<Separating>>,
}

pub fn snapshot(st: &AppState) -> Vec<Task> {
    let mut out = vec![];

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
