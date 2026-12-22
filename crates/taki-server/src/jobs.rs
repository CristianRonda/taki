//! Trabajos largos de la Biblioteca que la pantalla sigue con un contador:
//! armar un paquete `.taki` (exportar) y agregar las canciones de uno
//! (importar). Uno de cada tipo a la vez; se pueden cancelar.

use crate::state::now_ms;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tempfile::TempPath;

/// Lo que ve la pantalla.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobView {
    /// working · ready · failed
    pub state: &'static str,
    pub done: usize,
    pub total: usize,
    pub started_ms: u64,
    /// Cuánto pesa el paquete (cuando está listo).
    pub bytes: u64,
    pub name: String,
    pub error: Option<String>,
}

/// Para saber si un aviso de avance es del trabajo de ahora o de uno ya cancelado.
#[derive(Clone)]
pub struct Ticket(Arc<AtomicBool>);

impl Ticket {
    fn cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

struct Job {
    view: JobView,
    ticket: Ticket,
    file: Option<TempPath>,
}

#[derive(Default)]
pub struct Jobs {
    export: Mutex<Option<Job>>,
    import: Mutex<Option<Job>>,
}

fn new_job(total: usize, name: String) -> Job {
    Job {
        view: JobView { state: "working", done: 0, total, started_ms: now_ms(), bytes: 0, name, error: None },
        ticket: Ticket(Arc::new(AtomicBool::new(false))),
        file: None,
    }
}

/// Avance de un trabajo; `false` si se canceló (para que pare).
fn progress(slot: &Mutex<Option<Job>>, t: &Ticket, done: usize, total: usize) -> bool {
    if t.cancelled() {
        return false;
    }
    if let Some(j) = slot.lock().unwrap().as_mut().filter(|j| Arc::ptr_eq(&j.ticket.0, &t.0)) {
        j.view.done = done;
        j.view.total = total;
    }
    true
}

fn cancel(slot: &Mutex<Option<Job>>) {
    if let Some(j) = slot.lock().unwrap().take() {
        j.ticket.0.store(true, Ordering::SeqCst);
    }
}

impl Jobs {
    /// Empieza a armar un paquete. `None` si ya hay uno armándose.
    pub fn start_export(&self, total: usize, name: String) -> Option<Ticket> {
        let mut slot = self.export.lock().unwrap();
        if slot.as_ref().is_some_and(|j| j.view.state == "working") {
            return None;
        }
        // Uno listo que nadie bajó: se reemplaza (su archivo se borra solo).
        let job = new_job(total, name);
        let t = job.ticket.clone();
        *slot = Some(job);
        Some(t)
    }

    pub fn export_progress(&self, t: &Ticket, done: usize, total: usize) -> bool {
        progress(&self.export, t, done, total)
    }

    pub fn export_ready(&self, t: &Ticket, file: TempPath, bytes: u64) {
        if let Some(j) = self.export.lock().unwrap().as_mut().filter(|j| Arc::ptr_eq(&j.ticket.0, &t.0)) {
            j.view.state = "ready";
            j.view.done = j.view.total;
            j.view.bytes = bytes;
            j.file = Some(file);
        }
    }

    pub fn export_failed(&self, t: &Ticket, why: &str) {
        if let Some(j) = self.export.lock().unwrap().as_mut().filter(|j| Arc::ptr_eq(&j.ticket.0, &t.0)) {
            j.view.state = "failed";
            j.view.error = Some(why.into());
        }
    }

    pub fn export_view(&self) -> Option<JobView> {
        self.export.lock().unwrap().as_ref().map(|j| j.view.clone())
    }

    pub fn cancel_export(&self) {
        cancel(&self.export);
    }

    /// El paquete listo para bajar: (archivo, nombre, bytes). Deja libre el lugar.
    pub fn take_export(&self) -> Option<(TempPath, String, u64)> {
        let mut slot = self.export.lock().unwrap();
        if slot.as_ref()?.view.state != "ready" {
            return None;
        }
        let j = slot.take()?;
        Some((j.file?, j.view.name, j.view.bytes))
    }

    pub fn start_import(&self) -> Ticket {
        let job = new_job(0, String::new());
        let t = job.ticket.clone();
        cancel(&self.import);
        *self.import.lock().unwrap() = Some(job);
        t
    }

    pub fn import_progress(&self, t: &Ticket, done: usize, total: usize) -> bool {
        progress(&self.import, t, done, total)
    }

    pub fn import_view(&self) -> Option<JobView> {
        self.import.lock().unwrap().as_ref().map(|j| j.view.clone())
    }

    pub fn cancel_import(&self) {
        cancel(&self.import);
    }

    pub fn end_import(&self) {
        self.import.lock().unwrap().take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_job_lifecycle() {
        let jobs = Jobs::default();
        let t = jobs.start_export(3, "taki-x.taki".into()).unwrap();
        assert!(jobs.start_export(1, "otro".into()).is_none(), "uno a la vez");
        assert!(jobs.export_progress(&t, 2, 3));
        assert_eq!(jobs.export_view().unwrap().done, 2);
        let tmp = tempfile::NamedTempFile::new().unwrap().into_temp_path();
        jobs.export_ready(&t, tmp, 42);
        let (_, name, bytes) = jobs.take_export().unwrap();
        assert_eq!((name.as_str(), bytes), ("taki-x.taki", 42));
        assert!(jobs.export_view().is_none());
    }

    #[test]
    fn cancelling_stops_the_work() {
        let jobs = Jobs::default();
        let t = jobs.start_export(3, "x".into()).unwrap();
        jobs.cancel_export();
        assert!(!jobs.export_progress(&t, 1, 3), "el trabajo se entera y para");
        assert!(jobs.export_view().is_none());
        // Uno nuevo no se confunde con el cancelado.
        let t2 = jobs.start_export(2, "y".into()).unwrap();
        assert!(!jobs.export_progress(&t, 2, 3));
        assert!(jobs.export_progress(&t2, 1, 2));
        assert_eq!(jobs.export_view().unwrap().total, 2);
    }
}
