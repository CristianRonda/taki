//! «Revisar letras» (Biblioteca → Con problemas → Letras): Whisper escucha la
//! voz separada de cada canción y se compara con la letra (`taki_media::review`).
//!
//! - De a una y en segundo plano: espera mientras alguien canta, mientras se
//!   cargan canciones o si la compu está ocupada.
//! - Lo que oyó Whisper se guarda al lado de la canción: después de un arreglo
//!   la letra se vuelve a revisar al instante (`quick`).
//! - Una revisión vale para la letra con esa huella: si la letra cambia, la
//!   canción vuelve a quedar pendiente. «Está bien» a mano también.

use crate::census::{self, Wait};
use crate::state::AppState;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use taki_media::library::{AdminRow, STALE_REVIEW};
use taki_media::review::{self as rv, Review, Verdict};
use taki_media::separate;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Las que había por revisar al empezar esta tanda.
    pub total: usize,
    pub done: usize,
    /// Cuántas de las revisadas en esta tanda tienen algo.
    pub found: usize,
    /// La que está escuchando Whisper ahora.
    pub current: Option<Current>,
    /// Por qué está en pausa (`paused`: la pausó alguien; `singing`, `busy`, `importing`).
    pub waiting_for: Option<&'static str>,
    /// La pausó alguien desde el admin (sigue cuando le dan «Seguir»).
    pub paused: bool,
    /// «Seguir ya»: no espera a que la compu se desocupe (sí a que dejen de cantar).
    pub ignore_busy: bool,
    /// Si se detuvo por un error (por ejemplo, falta Whisper).
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Current {
    pub id: String,
    pub title: String,
    pub artist: String,
    /// Cuándo empezó (ms): para mostrar cuánto lleva.
    pub since_ms: u64,
}

#[derive(Default)]
pub struct Reviews {
    running: AtomicBool,
    stop: AtomicBool,
    paused: AtomicBool,
    ignore_busy: AtomicBool,
    pub progress: Mutex<Progress>,
}

impl Reviews {
    pub fn running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
    pub fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }
    /// Pausar o seguir. La canción que Whisper está escuchando termina; la pausa es antes de la siguiente.
    pub fn set_paused(&self, on: bool) {
        self.paused.store(on, Ordering::SeqCst);
        self.set(|p| p.paused = on);
    }
    /// «Seguir ya» (o volver a esperar a que la compu se desocupe).
    pub fn set_ignore_busy(&self, on: bool) {
        self.ignore_busy.store(on, Ordering::SeqCst);
        self.set(|p| p.ignore_busy = on);
    }
    fn set(&self, f: impl FnOnce(&mut Progress)) {
        f(&mut self.progress.lock().unwrap());
    }
}

/// ¿Esta fila espera revisión? Letra con tiempos, voz separada y sin una
/// revisión que valga para la letra de hoy.
pub fn pending(r: &AdminRow) -> bool {
    r.lyric_lines > 0
        && r.song.synced_lyrics
        && separate::vocals_path(&r.audio).is_file()
        && !r.review.as_ref().is_some_and(|x| x.current(&r.lyrics_fp))
}

/// Revisa una canción con lo que oye Whisper (lo escucha si hace falta).
/// `only_saved`: solo si ya se había escuchado (no espera a Whisper).
/// `None`: no se pudo (sin letra, sin voz separada o sin Whisper).
pub async fn review_song(st: &AppState, id: &str, only_saved: bool) -> anyhow::Result<Option<Review>> {
    let Some(s) = st.library.song(id)? else { return Ok(None) };
    if s.lyrics.is_empty() || !s.song.synced_lyrics {
        return Ok(None);
    }
    let lang = rv::guess_language(&s.lyrics);
    let heard = if only_saved { st.pipeline.heard_saved(&s) } else { st.pipeline.heard(&s, lang).await? };
    let Some(mut heard) = heard else { return Ok(None) };
    // La letra como la ve quien canta (con el desfase; la primera vez se calcula).
    let lines = st.lyrics_for(&s).await;
    let offset = st.library.lyrics_offset(id)?.unwrap_or(0);
    let Some(mut r) = rv::review(&lines, &heard.words) else { return Ok(None) };
    // Antes de decir «letra equivocada»: si Whisper adivinó el idioma (y a veces
    // oye portugués o se inventa frases), se escucha otra vez en el de la letra.
    if !only_saved && matches!(r.verdict, Verdict::Wrong | Verdict::Unclear) && lang.is_some() && heard.lang.as_deref() != lang {
        tracing::info!(id, verdict = r.verdict.as_str(), lang, "revisión de letras: la escucho otra vez en el idioma de la letra");
        if let Some(again) = st.pipeline.hear(&s, lang).await? {
            heard = again;
            if let Some(again) = rv::review(&lines, &heard.words) {
                r = again;
            }
        }
    }
    st.library.save_lyrics_review(id, &rv::fingerprint(&s.lyrics, offset), &r, "whisper")?;
    tracing::info!(
        id, verdict = r.verdict.as_str(), matched = format!("{:.0}%", r.matched * 100.0), shift_ms = ?r.shift_ms,
        on_time = ?r.on_time.map(|v| format!("{:.0}%", v * 100.0)), "letra revisada con Whisper"
    );
    Ok(Some(r))
}

/// Después de cambiar la letra: si Whisper ya la había escuchado, se revisa al
/// instante (así el arreglo se ve en la lista sin esperar).
pub async fn quick(st: &AppState, id: &str) {
    if let Err(e) = review_song(st, id, true).await {
        tracing::warn!(id, error = %format!("{e:#}"), "no se pudo revisar la letra al instante");
    }
}

/// «Está bien»: alguien la escuchó. No vuelve a la lista mientras la letra no cambie.
pub async fn mark_ok(st: &AppState, id: &str) -> anyhow::Result<bool> {
    let Some(s) = st.library.song(id)? else { return Ok(false) };
    let _ = st.lyrics_for(&s).await;
    let offset = st.library.lyrics_offset(id)?.unwrap_or(0);
    let prev = st.library.lyrics_review(id)?;
    let r = Review {
        verdict: Verdict::Ok,
        matched: prev.as_ref().map_or(1.0, |p| p.review.matched),
        shift_ms: None,
        on_time: prev.and_then(|p| p.review.on_time),
        first_bad_ms: None,
    };
    st.library.save_lyrics_review(id, &rv::fingerprint(&s.lyrics, offset), &r, "user")?;
    tracing::info!(id, title = %s.song.title, "letra marcada como bien a mano");
    Ok(true)
}

/// Arranca la revisión si no está corriendo. `Err`: falta Whisper.
pub fn spawn(st: &Arc<AppState>) -> Result<(), &'static str> {
    if !st.pipeline.can_hear() {
        return Err("Para revisar letras hace falta Whisper (Doctor → «Letras con IA» → Instalar whisper.cpp)");
    }
    if st.reviews.running.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    st.reviews.stop.store(false, Ordering::SeqCst);
    let st = st.clone();
    tokio::spawn(async move {
        run(&st).await;
        st.reviews.set(|p| {
            p.current = None;
            p.waiting_for = None;
        });
        st.reviews.running.store(false, Ordering::SeqCst);
    });
    Ok(())
}

/// ¿Hay que rehacerla primero? Las que tenían un problema con los tiempos de
/// antes y las que ya se habían resincronizado con ellos.
fn urgent(r: &AdminRow) -> bool {
    r.review.as_ref().is_some_and(|x| x.by == STALE_REVIEW && x.review.verdict != Verdict::Ok) || resynced_before(r)
}

/// La letra la puso «Sincronizar con el audio» con los tiempos de antes: se
/// vuelve a sincronizar sola (no la tocó nadie a mano después).
fn resynced_before(r: &AdminRow) -> bool {
    r.lyrics_by.as_deref() == Some("resync") && r.review.as_ref().is_none_or(|x| x.by == STALE_REVIEW)
}

/// Las pendientes: primero las que tenían problemas, después las que ya se
/// escucharon (salen al instante) y después las más cantadas.
fn queue(st: &AppState) -> anyhow::Result<Vec<AdminRow>> {
    let mut rows: Vec<AdminRow> = st.library.admin_list()?.into_iter().filter(pending).collect();
    rows.sort_by_cached_key(|r| (!urgent(r), !rv::heard_current(&separate::vocals_path(&r.audio)), std::cmp::Reverse(r.plays)));
    Ok(rows)
}

async fn run(st: &Arc<AppState>) {
    let total = match queue(st) {
        Ok(q) => q.len(),
        Err(e) => return tracing::warn!(error = %format!("{e:#}"), "no se pudo leer la biblioteca para revisar letras"),
    };
    st.reviews.set(|p| {
        *p = Progress {
            total,
            paused: st.reviews.paused.load(Ordering::SeqCst),
            ignore_busy: st.reviews.ignore_busy.load(Ordering::SeqCst),
            ..Default::default()
        }
    });
    tracing::info!(songs = total, "revisión de letras: empieza");
    let mut failed = std::collections::HashSet::new();
    loop {
        if st.reviews.stop.load(Ordering::SeqCst) {
            tracing::info!("revisión de letras: detenida");
            return;
        }
        // Se vuelve a mirar cada vez: las que se arreglan o se agregan mientras tanto también cuentan.
        let next = match queue(st) {
            Ok(q) => q.into_iter().find(|r| !failed.contains(&r.song.id)),
            Err(e) => return tracing::warn!(error = %format!("{e:#}"), "no se pudo leer la biblioteca para revisar letras"),
        };
        let Some(row) = next else {
            let p = st.reviews.progress.lock().unwrap().clone();
            tracing::info!(done = p.done, found = p.found, "revisión de letras: terminada");
            return;
        };
        // Comparar con lo que ya se escuchó no cuesta nada; Whisper sí: solo él
        // espera a la compu. La pausa a mano vale para todas.
        let heard = rv::heard_current(&separate::vocals_path(&row.audio));
        if !wait_while_paused(st).await || (!heard && !wait_for_room(st).await) {
            return;
        }
        let id = row.song.id.clone();
        st.reviews.set(|p| {
            p.current = Some(Current {
                id: id.clone(),
                title: row.song.title.clone(),
                artist: row.song.artist.clone(),
                since_ms: crate::state::now_ms(),
            });
        });
        if resynced_before(&row) {
            resync_again(st, &id).await;
        }
        match review_song(st, &id, false).await {
            Ok(Some(r)) => st.reviews.set(|p| {
                p.done += 1;
                p.found += usize::from(r.verdict != Verdict::Ok);
                p.total = p.total.max(p.done);
            }),
            Ok(None) => {
                failed.insert(id);
                if !st.pipeline.can_hear() {
                    st.reviews.set(|p| p.error = Some("Whisper ya no está instalado".into()));
                    return;
                }
            }
            Err(e) => {
                tracing::warn!(id, error = %format!("{e:#}"), "revisión de letras: no se pudo revisar esta canción");
                failed.insert(id);
            }
        }
    }
}

/// Vuelve a sincronizar con el audio una letra que se había sincronizado con
/// los tiempos de antes. Si no calza, se queda como estaba.
async fn resync_again(st: &AppState, id: &str) {
    let Ok(Some(s)) = st.library.song(id) else { return };
    match st.pipeline.resync_lyrics(&s).await {
        Ok(Some(o)) if o.saved => {
            crate::admin::refresh_room(st, id);
            tracing::info!(id, title = %s.song.title, "letra resincronizada otra vez, con los tiempos DTW");
        }
        Ok(_) => tracing::info!(id, "no se pudo resincronizar otra vez: se queda como estaba"),
        Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "no se pudo resincronizar otra vez"),
    }
}

/// Espera mientras esté pausada a mano. `false` si la detuvieron mientras tanto.
async fn wait_while_paused(st: &Arc<AppState>) -> bool {
    let mut logged = false;
    while st.reviews.paused.load(Ordering::SeqCst) {
        if st.reviews.stop.load(Ordering::SeqCst) {
            return false;
        }
        if !logged {
            tracing::info!("revisión de letras: en pausa (la pausaron desde el admin)");
            logged = true;
        }
        st.reviews.set(|p| p.waiting_for = Some("paused"));
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
    if logged {
        tracing::info!("revisión de letras: sigue");
        st.reviews.set(|p| p.waiting_for = None);
    }
    true
}

/// Espera a que la compu esté libre. `false` si la detuvieron mientras tanto.
async fn wait_for_room(st: &Arc<AppState>) -> bool {
    let started = std::time::Instant::now();
    loop {
        if st.reviews.stop.load(Ordering::SeqCst) {
            return false;
        }
        let wait = if st.someone_singing() {
            Some("singing")
        } else if st.imports.running() {
            // La carga también usa Whisper y la IA: primero que termine.
            Some("importing")
        } else if st.reviews.paused.load(Ordering::SeqCst) {
            Some("paused")
        } else if started.elapsed() < census::BUSY_MAX && !st.reviews.ignore_busy.load(Ordering::SeqCst) {
            census::heavy(&census::now(), false).map(Wait::as_str)
        } else {
            None
        };
        st.reviews.set(|p| p.waiting_for = wait);
        if wait.is_none() {
            return true;
        }
        tokio::time::sleep(census::RECHECK).await;
    }
}
