//! Cargar muchas canciones a la biblioteca de una vez (`/admin` → «Agregar
//! canciones»). Se pegan los links y se preparan de una en una, igual que las
//! de la cola (audio, letra, voz separada, letra revisada con la voz), con una
//! pausa entre cada una para no saturar YouTube.
//!
//! La separación con IA va de una en una (comparte la GPU y pide 4–5 GB), pero
//! mientras tanto se bajan las siguientes. Antes de cada canción se hace un
//! «censo» de la compu (`census`): si alguien canta o falta memoria, espera.

use crate::census::{self, Wait};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use taki_core::PrepStage;
use taki_media::Library;

/// Pausa entre canciones (YouTube corta a los que piden demasiado seguido).
const PAUSE: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    pub url: String,
    pub id: Option<String>,
    pub title: Option<String>,
    pub artist: Option<String>,
    /// waiting · working · ready · exists · failed · stopped
    pub state: &'static str,
    pub stage: Option<PrepStage>,
    pub pct: u8,
    pub error: Option<String>,
    /// Cuándo empezó y terminó de prepararse (para calcular cuánto falta).
    pub started_ms: Option<u64>,
    pub finished_ms: Option<u64>,
}

#[derive(Default)]
pub struct Imports {
    pub items: Mutex<Vec<ImportItem>>,
    running: AtomicBool,
    /// La que se está preparando, para cortarla al detener.
    current: Mutex<Option<tokio::task::AbortHandle>>,
    /// Las que se están bajando por adelantado (por id del video).
    ahead: Mutex<HashMap<String, tokio::task::AbortHandle>>,
    /// Por qué está esperando ahora (alguien canta, la compu está apretada).
    pub waiting_for: Mutex<Option<Wait>>,
    /// Donde se guarda la lista: si Taki se cierra a mitad de una carga, al
    /// volver sigue desde donde iba. `None` en las pruebas.
    library: Option<Arc<Library>>,
}

/// Clave de la lista guardada en `settings`.
const SAVED: &str = "import_queue";

/// Cómo se guarda cada canción de la lista.
#[derive(Serialize, Deserialize)]
struct Saved {
    url: String,
    id: Option<String>,
    title: Option<String>,
    artist: Option<String>,
    state: String,
    error: Option<String>,
    started_ms: Option<u64>,
    finished_ms: Option<u64>,
}

fn state_of(s: &str) -> &'static str {
    match s {
        "ready" => "ready",
        "exists" => "exists",
        "failed" => "failed",
        "stopped" => "stopped",
        // La que se estaba preparando cuando se cerró Taki vuelve a la fila.
        _ => "waiting",
    }
}

/// Los links de un texto pegado: uno por línea (o separados por espacios o
/// comas). Los repetidos se cuentan una vez.
pub fn parse(text: &str) -> Vec<(String, Option<String>)> {
    let mut seen = std::collections::HashSet::new();
    text.split(|c: char| c.is_whitespace() || c == ',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter_map(|s| {
            let id = taki_core::youtube::video_id(s);
            let key = id.clone().unwrap_or_else(|| s.to_string());
            seen.insert(key).then(|| (s.to_string(), id))
        })
        .collect()
}

impl Imports {
    /// La lista guardada (la de antes de cerrar Taki).
    pub fn load(library: Arc<Library>) -> Self {
        let saved: Vec<Saved> = library
            .setting(SAVED)
            .ok()
            .flatten()
            .and_then(|j| serde_json::from_str(&j).map_err(|e| tracing::warn!(error = %e, "no se pudo leer la carga guardada")).ok())
            .unwrap_or_default();
        let items: Vec<ImportItem> = saved
            .into_iter()
            .map(|x| {
                let state = state_of(&x.state);
                ImportItem {
                    url: x.url,
                    id: x.id,
                    title: x.title,
                    artist: x.artist,
                    state,
                    stage: None,
                    pct: 0,
                    error: x.error,
                    started_ms: if state == "waiting" { None } else { x.started_ms },
                    finished_ms: x.finished_ms,
                }
            })
            .collect();
        let pending = items.iter().filter(|i| i.state == "waiting").count();
        if !items.is_empty() {
            tracing::info!(songs = items.len(), pending, "carga de canciones recuperada");
        }
        Self { items: Mutex::new(items), library: Some(library), ..Default::default() }
    }

    /// ¿Quedó algo por preparar? (para seguir solo al abrir Taki).
    pub fn pending(&self) -> bool {
        self.items.lock().unwrap().iter().any(|i| i.state == "waiting")
    }

    /// Guarda la lista (se llama con el candado ya tomado).
    fn save(&self, items: &[ImportItem]) {
        let Some(lib) = &self.library else { return };
        let saved: Vec<Saved> = items
            .iter()
            .map(|i| Saved {
                url: i.url.clone(),
                id: i.id.clone(),
                title: i.title.clone(),
                artist: i.artist.clone(),
                state: i.state.to_string(),
                error: i.error.clone(),
                started_ms: i.started_ms,
                finished_ms: i.finished_ms,
            })
            .collect();
        let res = serde_json::to_string(&saved).map_err(anyhow::Error::from).and_then(|j| lib.set_setting(SAVED, &j));
        if let Err(e) = res {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar la carga de canciones");
        }
    }

    /// Agrega los links a la lista. Devuelve cuántos entraron y cuántos no eran de YouTube.
    pub fn add(&self, text: &str) -> (usize, usize) {
        let mut items = self.items.lock().unwrap();
        let (mut added, mut bad) = (0, 0);
        for (url, id) in parse(text) {
            if id.is_some() && items.iter().any(|i| i.id == id && i.state != "failed") {
                continue;
            }
            items.retain(|i| !(i.id.is_some() && i.id == id));
            let ok = id.is_some();
            items.push(ImportItem {
                url,
                id,
                title: None,
                artist: None,
                state: if ok { "waiting" } else { "failed" },
                stage: None,
                pct: 0,
                error: (!ok).then(|| "No parece un link de YouTube".to_string()),
                started_ms: None,
                finished_ms: None,
            });
            if ok {
                added += 1;
            } else {
                bad += 1;
            }
        }
        self.save(&items);
        (added, bad)
    }

    /// Las detenidas vuelven a la fila. Devuelve cuántas.
    pub fn resume(&self) -> usize {
        let mut items = self.items.lock().unwrap();
        let mut n = 0;
        for i in items.iter_mut().filter(|i| i.state == "stopped") {
            i.state = "waiting";
            i.error = None;
            i.stage = None;
            i.pct = 0;
            n += 1;
        }
        self.save(&items);
        n
    }

    /// Quita de la lista las que ya terminaron (listas, ya estaban, fallaron o se detuvieron).
    pub fn clear_done(&self) {
        let mut items = self.items.lock().unwrap();
        items.retain(|i| matches!(i.state, "waiting" | "working"));
        self.save(&items);
    }

    pub fn running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    fn update(&self, id: &str, f: impl FnOnce(&mut ImportItem)) {
        let mut items = self.items.lock().unwrap();
        let Some(i) = items.iter_mut().find(|i| i.id.as_deref() == Some(id) && i.state == "working") else { return };
        let title = i.title.clone();
        f(i);
        let changed = i.state != "working" || i.title != title;
        if i.state != "working" {
            i.finished_ms = Some(crate::state::now_ms());
        }
        // El avance (porcentaje) no se guarda: solo cuando cambia algo que importa.
        if changed {
            self.save(&items);
        }
    }
}

/// Detiene la carga: las que esperan quedan «detenidas» y la que se está
/// preparando se corta (sus programas se cierran y no queda en la
/// biblioteca). Devuelve cuántas se detuvieron.
pub fn stop(st: &Arc<AppState>) -> usize {
    let mut n = 0;
    {
        let mut items = st.imports.items.lock().unwrap();
        for i in items.iter_mut().filter(|i| matches!(i.state, "waiting" | "working")) {
            i.state = "stopped";
            i.stage = None;
            i.pct = 0;
            i.started_ms = None;
            n += 1;
        }
        st.imports.save(&items);
    }
    if let Some(h) = st.imports.current.lock().unwrap().take() {
        h.abort();
    }
    for (_, h) in st.imports.ahead.lock().unwrap().drain() {
        h.abort();
    }
    st.pipeline.clear_prefetch();
    n
}

/// Baja por adelantado las siguientes que esperan (cuántas, según el censo).
fn refill_ahead(st: &Arc<AppState>, c: &census::Census) {
    let want = census::ahead(c, st.someone_singing());
    let next: Vec<String> = {
        let items = st.imports.items.lock().unwrap();
        items.iter().filter(|i| i.state == "waiting").filter_map(|i| i.id.clone()).take(want).collect()
    };
    let mut ahead = st.imports.ahead.lock().unwrap();
    for id in next {
        if ahead.contains_key(&id) {
            continue;
        }
        let task = tokio::spawn({
            let st = st.clone();
            let id = id.clone();
            async move {
                if let Err(e) = st.pipeline.prefetch(&id).await {
                    // No pasa nada: se baja normal cuando le toque.
                    tracing::warn!(video = %id, error = %format!("{e:#}"), "carga: no se pudo bajar por adelantado");
                }
            }
        });
        ahead.insert(id, task.abort_handle());
    }
}

/// Espera a que la compu esté libre para el paso pesado. Mientras alguien
/// canta, espera lo que haga falta; si solo está apretada, a lo mucho
/// `BUSY_MAX` (después sigue, más lento, pero no se queda parada). Devuelve
/// `false` si mientras tanto se detuvo la carga.
async fn wait_for_room(st: &Arc<AppState>, id: &str) -> bool {
    let started = std::time::Instant::now();
    let mut said: Option<Wait> = None;
    loop {
        let still = st.imports.items.lock().unwrap().iter().any(|i| i.id.as_deref() == Some(id) && i.state == "working");
        if !still {
            *st.imports.waiting_for.lock().unwrap() = None;
            return false;
        }
        // En modo demo no hay IA que cuide: no se espera.
        if st.cfg.demo {
            return true;
        }
        let c = census::now();
        let wait = census::heavy(&c, st.someone_singing()).filter(|w| *w == Wait::Singing || started.elapsed() < census::BUSY_MAX);
        if wait != said {
            match wait {
                Some(w) => tracing::info!(
                    video = %id, reason = w.as_str(), free_mb = c.avail_mb, swap_pct = c.swap_pct, load = c.load,
                    "carga: en pausa hasta que la compu esté libre"
                ),
                None if said.is_some() => tracing::info!(video = %id, free_mb = c.avail_mb, "carga: sigue"),
                None => {}
            }
            said = wait;
        }
        *st.imports.waiting_for.lock().unwrap() = wait;
        if wait.is_none() {
            return true;
        }
        refill_ahead(st, &c);
        tokio::time::sleep(census::RECHECK).await;
    }
}

/// Arranca el trabajador si no está corriendo.
pub fn spawn(st: &Arc<AppState>) {
    if st.imports.running.swap(true, Ordering::SeqCst) {
        return;
    }
    let st = st.clone();
    tokio::spawn(async move {
        let mut done = 0;
        loop {
            let next = {
                let mut items = st.imports.items.lock().unwrap();
                let next = items.iter_mut().find(|i| i.state == "waiting").map(|i| {
                    i.state = "working";
                    i.started_ms = Some(crate::state::now_ms());
                    i.id.clone().unwrap_or_default()
                });
                st.imports.save(&items);
                next
            };
            let Some(id) = next else { break };
            if done > 0 {
                tokio::time::sleep(PAUSE).await;
            }
            // Mientras esta se prepara, se bajan las siguientes.
            refill_ahead(&st, &census::now());
            if !wait_for_room(&st, &id).await {
                continue;
            }
            // Si se estaba bajando por adelantado, se espera a que termine.
            let pre = st.imports.ahead.lock().unwrap().remove(&id);
            if let Some(h) = pre {
                while !h.is_finished() {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
            }
            // En su propia tarea, para poder cortarla al detener.
            let task = tokio::spawn({
                let st = st.clone();
                let id = id.clone();
                async move { one(&st, &id).await }
            });
            *st.imports.current.lock().unwrap() = Some(task.abort_handle());
            let _ = task.await;
            st.imports.current.lock().unwrap().take();
            done += 1;
        }
        for (_, h) in st.imports.ahead.lock().unwrap().drain() {
            h.abort();
        }
        st.pipeline.clear_prefetch();
        *st.imports.waiting_for.lock().unwrap() = None;
        st.imports.running.store(false, Ordering::SeqCst);
        tracing::info!(songs = done, "carga de canciones terminada");
        // Lo que falte de voz separada y voces, en segundo plano.
        st.spawn_separate_library();
    });
}

async fn one(st: &Arc<AppState>, id: &str) {
    let imp = &st.imports;
    if let Ok(Some(s)) = st.library.song(id) {
        if s.song.has_lyrics {
            return imp.update(id, |i| {
                i.state = "exists";
                i.title = Some(s.song.title.clone());
                i.artist = Some(s.song.artist.clone());
            });
        }
    }
    let song = match st.pipeline.lookup(id).await {
        Ok((song, _)) => song,
        Err(e) => {
            tracing::error!(video = %id, error = %format!("{e:#}"), "carga: no se pudieron leer los datos del video");
            return imp.update(id, |i| {
                i.state = "failed";
                i.error = Some("No se pudo leer el video (¿es privado o lo borraron?)".into());
            });
        }
    };
    imp.update(id, |i| {
        i.title = Some(song.title.clone());
        i.artist = Some(song.artist.clone());
    });
    let on = |p: taki_media::Progress| {
        imp.update(id, |i| {
            i.stage = Some(p.stage);
            i.pct = p.pct;
        })
    };
    match st.pipeline.prepare(&song, on).await {
        Ok(s) => {
            tracing::info!(video = %id, title = %s.song.title, lyrics = s.song.has_lyrics, "carga: canción lista en la biblioteca");
            imp.update(id, |i| {
                i.state = "ready";
                i.title = Some(s.song.title.clone());
                i.artist = Some(s.song.artist.clone());
                i.error = (!s.song.has_lyrics).then(|| "Lista, pero sin letra".to_string());
            });
        }
        Err(e) => {
            tracing::error!(video = %id, error = %format!("{e:#}"), "carga: no se pudo preparar la canción");
            imp.update(id, |i| {
                i.state = "failed";
                i.error = Some(crate::state::friendly(&e));
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_pasted_links() {
        let text = "https://www.youtube.com/watch?v=jO5CV3IKAMk\nhttps://youtu.be/jO5CV3IKAMk, https://youtu.be/AxsCf3RZXfQ\n\nhola";
        let got = parse(text);
        assert_eq!(got.len(), 3, "{got:?}");
        assert_eq!(got[0].1.as_deref(), Some("jO5CV3IKAMk"));
        assert_eq!(got[1].1.as_deref(), Some("AxsCf3RZXfQ"));
        assert_eq!(got[2], ("hola".to_string(), None));
    }

    #[test]
    fn survives_closing_taki() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Arc::new(Library::open(&dir.path().join("taki.db")).unwrap());
        let imp = Imports::load(lib.clone());
        imp.add("https://youtu.be/jO5CV3IKAMk https://youtu.be/AxsCf3RZXfQ https://youtu.be/PFmDD1TPhmE");
        {
            let mut items = imp.items.lock().unwrap();
            items[0].state = "ready";
            items[1].state = "working";
            items[2].state = "stopped";
            imp.save(&items);
        }
        // Se cerró Taki: al abrir, la que se preparaba vuelve a la fila.
        let again = Imports::load(lib);
        let states: Vec<&str> = again.items.lock().unwrap().iter().map(|i| i.state).collect();
        assert_eq!(states, ["ready", "waiting", "stopped"]);
        assert!(again.pending());
    }

    #[test]
    fn stopped_ones_can_resume() {
        let imp = Imports::default();
        imp.add("https://youtu.be/jO5CV3IKAMk https://youtu.be/AxsCf3RZXfQ");
        for i in imp.items.lock().unwrap().iter_mut() {
            i.state = "stopped";
        }
        assert_eq!(imp.resume(), 2);
        assert!(imp.items.lock().unwrap().iter().all(|i| i.state == "waiting"));
    }

    #[test]
    fn adding_twice_does_not_repeat() {
        let imp = Imports::default();
        assert_eq!(imp.add("https://youtu.be/jO5CV3IKAMk x"), (1, 1));
        assert_eq!(imp.add("https://youtu.be/jO5CV3IKAMk"), (0, 0));
        assert_eq!(imp.items.lock().unwrap().len(), 2);
        imp.clear_done();
        assert_eq!(imp.items.lock().unwrap().len(), 1, "queda la que espera");
    }
}
