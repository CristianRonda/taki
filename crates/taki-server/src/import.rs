//! Cargar muchas canciones a la biblioteca de una vez (`/admin` → «Agregar
//! canciones»). Se pegan los links y se preparan de una en una, igual que las
//! de la cola (audio, letra, voz separada, letra revisada con la voz), con una
//! pausa entre cada una para no saturar YouTube.

use crate::state::AppState;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use taki_core::PrepStage;

/// Pausa entre canciones (YouTube corta a los que piden demasiado seguido).
const PAUSE: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    pub url: String,
    pub id: Option<String>,
    pub title: Option<String>,
    pub artist: Option<String>,
    /// waiting · working · ready · exists · failed
    pub state: &'static str,
    pub stage: Option<PrepStage>,
    pub pct: u8,
    pub error: Option<String>,
}

#[derive(Default)]
pub struct Imports {
    pub items: Mutex<Vec<ImportItem>>,
    running: AtomicBool,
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
            });
            if ok {
                added += 1;
            } else {
                bad += 1;
            }
        }
        (added, bad)
    }

    /// Quita de la lista las que ya terminaron (listas, ya estaban o fallaron).
    pub fn clear_done(&self) {
        self.items.lock().unwrap().retain(|i| matches!(i.state, "waiting" | "working"));
    }

    pub fn running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    fn update(&self, id: &str, f: impl FnOnce(&mut ImportItem)) {
        if let Some(i) = self.items.lock().unwrap().iter_mut().find(|i| i.id.as_deref() == Some(id) && i.state == "working") {
            f(i);
        }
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
                items.iter_mut().find(|i| i.state == "waiting").map(|i| {
                    i.state = "working";
                    i.id.clone().unwrap_or_default()
                })
            };
            let Some(id) = next else { break };
            if done > 0 {
                tokio::time::sleep(PAUSE).await;
            }
            one(&st, &id).await;
            done += 1;
        }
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
    fn adding_twice_does_not_repeat() {
        let imp = Imports::default();
        assert_eq!(imp.add("https://youtu.be/jO5CV3IKAMk x"), (1, 1));
        assert_eq!(imp.add("https://youtu.be/jO5CV3IKAMk"), (0, 0));
        assert_eq!(imp.items.lock().unwrap().len(), 2);
        imp.clear_done();
        assert_eq!(imp.items.lock().unwrap().len(), 1, "queda la que espera");
    }
}
