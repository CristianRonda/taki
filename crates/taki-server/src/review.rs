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
use taki_media::library::{AdminRow, StoredReview, STALE_REVIEW};
use taki_media::pipeline::LyricsFix;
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
    fixing_now: AtomicBool,
    /// «Arreglar todas»: cómo va (para la burbuja y la tarjeta).
    pub fixing: Mutex<Option<FixAll>>,
    stop: AtomicBool,
    paused: AtomicBool,
    ignore_busy: AtomicBool,
    pub progress: Mutex<Progress>,
}

impl Reviews {
    pub fn running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
    pub fn fixing(&self) -> bool {
        self.fixing_now.load(Ordering::SeqCst)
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
    review_song_as(st, id, only_saved, "whisper").await
}

/// Quién guarda «ninguna versión calza con la melodía» cuando no hay Whisper.
pub const BY_MELODY: &str = "melody";

/// Después de `fix_lyrics` (que ya escuchó la voz): revisa la letra que quedó,
/// guarda que ya se probó ([`AFTER_FIX`]) y pone al día la sala. Sin Whisper no
/// hay revisión: si ninguna versión calzó con la melodía (`Kept`), igual queda
/// guardado que no calza, para que la canción salga «por revisar» al agregarla.
pub async fn after_fix(st: &AppState, id: &str, fix: Option<&LyricsFix>) -> Option<Review> {
    let r = match review_song_as(st, id, true, AFTER_FIX).await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(id, error = %format!("{e:#}"), "no se pudo revisar la letra después de elegirla");
            None
        }
    };
    if r.is_none() && matches!(fix, Some(LyricsFix::Kept)) {
        if let Err(e) = save_no_fit(st, id) {
            tracing::warn!(id, error = %format!("{e:#}"), "no se pudo guardar que la letra no calza");
        }
    }
    crate::admin::refresh_room(st, id);
    r
}

/// «No calza con el audio», sin palabras oídas que lo digan mejor.
fn save_no_fit(st: &AppState, id: &str) -> anyhow::Result<()> {
    let Some(s) = st.library.song(id)? else { return Ok(()) };
    if s.lyrics.is_empty() {
        // Sin letra ya sale «por revisar»: no hay huella que guardar.
        return Ok(());
    }
    let offset = st.library.lyrics_offset(id)?.unwrap_or(0);
    let r = Review { verdict: Verdict::OtherVersion, matched: 0.0, shift_ms: None, on_time: None, first_bad_ms: None };
    st.library.save_lyrics_review(id, &rv::fingerprint(&s.lyrics, offset), &r, BY_MELODY)?;
    tracing::info!(id, "ninguna versión de la letra calza con la melodía: queda por revisar");
    Ok(())
}

async fn review_song_as(st: &AppState, id: &str, only_saved: bool, by: &str) -> anyhow::Result<Option<Review>> {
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
    st.library.save_lyrics_review(id, &rv::fingerprint(&s.lyrics, offset), &r, by)?;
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
    if st.library.song_report(id)?.is_some_and(|r| r.reason.about_lyrics()) {
        st.library.forget_report(id)?;
    }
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

// ---------- «Arreglar todas»: los arreglos seguros, sin que nadie escuche ----------

/// Con al menos esta parte de las palabras oídas, los tiempos de otra versión se
/// pueden rehacer con el audio sin miedo: la letra es la correcta.
pub const RESYNC_MATCHED: f32 = 0.8;

/// Lo que se puede arreglar solo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutoFix {
    /// Toda la letra va corrida lo mismo: se corre (ms).
    Shift(i64),
    /// La letra es la correcta pero con los tiempos de otra versión: se sincroniza con el audio.
    Resync,
    /// No calza, es de otra canción o no hay: se prueban las versiones de LRCLIB,
    /// se alinea la que calza y, si ninguna, se saca del audio (`fix_lyrics`).
    Choose,
}

impl AutoFix {
    /// Para la burbuja (`what` de la tarea).
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Shift(_) => "shift",
            Self::Resync => "resync",
            Self::Choose => "choose",
        }
    }
}

/// ¿Esta letra se puede arreglar sola? Solo con una revisión de Whisper que valga
/// para la letra de hoy; nunca una que alguien escuchó o marcó, ni una letra
/// hecha a mano o sacada del audio. Las equivocadas o que no se entendieron
/// quedan para que las escuche alguien.
pub fn auto_fix(review: Option<&StoredReview>, lyrics_fp: &str, lyrics_by: Option<&str>) -> Option<AutoFix> {
    let x = review.filter(|x| x.current(lyrics_fp) && x.by == "whisper")?;
    if matches!(lyrics_by, Some("manual" | "audio")) {
        return None;
    }
    match x.review.verdict {
        Verdict::Shifted => x.review.shift_ms.filter(|ms| *ms != 0).map(AutoFix::Shift),
        Verdict::OtherVersion if x.review.matched >= RESYNC_MATCHED => Some(AutoFix::Resync),
        _ => None,
    }
}

/// Quién guarda la revisión que se hace justo después de elegir la versión de la
/// letra: así «Arreglar todas» no vuelve a probar una que ya probó y no calzó.
pub const AFTER_FIX: &str = "autofix";

/// Qué hace «Arreglar todas» con una fila. `ai`: tiene la voz separada con IA
/// (sin ella no se puede comparar con la voz). `suspect`: por la duración, la
/// letra parece de otra versión. Las corridas se corren al instante; las demás
/// con problemas de letra pasan por elegir la versión que calza. Nunca toca lo
/// hecho a mano, lo que alguien escuchó ni lo que ya se probó. `hear`: Whisper
/// está instalado; entonces se vuelven a probar las que sin él solo se compararon
/// con la melodía ([`BY_MELODY`]): con la voz oída la elección es mucho mejor.
pub fn fix_for(r: &AdminRow, ai: bool, suspect: bool, hear: bool) -> Option<AutoFix> {
    if let Some(f) = auto_fix(r.review.as_ref(), &r.lyrics_fp, r.lyrics_by.as_deref()) {
        return Some(if f == AutoFix::Resync && ai { AutoFix::Choose } else { f });
    }
    if !ai || matches!(r.lyrics_by.as_deref(), Some("manual" | "audio")) {
        return None;
    }
    let review = r.review.as_ref().filter(|x| x.current(&r.lyrics_fp));
    let retry = |by: &str| by == "whisper" || by == STALE_REVIEW || (hear && by == BY_MELODY);
    if review.is_some_and(|x| !retry(&x.by)) {
        return None;
    }
    let bad = match review.map(|x| x.review.verdict) {
        Some(Verdict::Ok) => false,
        Some(_) => true,
        None => r.lyric_lines == 0 || !r.song.synced_lyrics || suspect,
    };
    (bad || r.reported_lyrics()).then_some(AutoFix::Choose)
}

/// Las que se pueden arreglar solas ahora. `suspect` y `hear`: ver [`fix_for`].
pub fn fixable(rows: &[AdminRow], suspect: impl Fn(&AdminRow) -> bool, hear: bool) -> Vec<(&AdminRow, AutoFix)> {
    rows.iter().filter_map(|r| fix_for(r, separate::vocals_path(&r.audio).is_file(), suspect(r), hear).map(|f| (r, f))).collect()
}

/// Cómo va «Arreglar todas».
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FixAll {
    pub total: usize,
    pub done: usize,
    /// Las que quedaron bien después del arreglo (se revisan otra vez al instante).
    pub fixed: usize,
    pub current: Option<Current>,
    /// Qué arreglo lleva la de ahora (`shift` · `resync`).
    pub what: Option<&'static str>,
}

/// Arranca «Arreglar todas» en segundo plano. Devuelve cuántas va a arreglar.
pub fn spawn_fix_all(st: &Arc<AppState>) -> anyhow::Result<usize> {
    let rows = st.library.admin_list()?;
    let todo: Vec<(String, AutoFix)> =
        fixable(&rows, crate::admin::needs_resync, st.pipeline.can_hear()).into_iter().map(|(r, f)| (r.song.id.clone(), f)).collect();
    if todo.is_empty() || st.reviews.fixing_now.swap(true, Ordering::SeqCst) {
        return Ok(todo.len());
    }
    let total = todo.len();
    *st.reviews.fixing.lock().unwrap() = Some(FixAll { total, ..Default::default() });
    tracing::info!(songs = total, "arreglar todas: empieza");
    let st = st.clone();
    tokio::spawn(async move {
        for (id, fix) in todo {
            if st.reviews.stop.load(Ordering::SeqCst) {
                break;
            }
            let ok = fix_one(&st, &id, fix).await;
            if let Some(p) = st.reviews.fixing.lock().unwrap().as_mut() {
                p.done += 1;
                p.fixed += usize::from(ok);
            }
        }
        let p = st.reviews.fixing.lock().unwrap().take().unwrap_or_default();
        tracing::info!(done = p.done, fixed = p.fixed, "arreglar todas: terminada");
        st.reviews.fixing_now.store(false, Ordering::SeqCst);
    });
    Ok(total)
}

/// Arregla una y la vuelve a revisar con lo que ya oyó Whisper. `true` si quedó bien.
async fn fix_one(st: &AppState, id: &str, fix: AutoFix) -> bool {
    let Ok(Some(s)) = st.library.song(id) else { return false };
    if let Some(p) = st.reviews.fixing.lock().unwrap().as_mut() {
        p.current =
            Some(Current { id: id.into(), title: s.song.title.clone(), artist: s.song.artist.clone(), since_ms: crate::state::now_ms() });
        p.what = Some(fix.as_str());
    }
    let changed = match fix {
        AutoFix::Shift(ms) => {
            let _ = st.lyrics_for(&s).await;
            let now = st.library.lyrics_offset(id).ok().flatten().unwrap_or(0);
            match st.library.set_lyrics_offset(id, now + ms) {
                Ok(_) => {
                    tracing::info!(id, title = %s.song.title, from_ms = now, to_ms = now + ms, "arreglar todas: letra corrida");
                    true
                }
                Err(e) => {
                    tracing::warn!(id, error = %format!("{e:#}"), "arreglar todas: no se pudo correr la letra");
                    false
                }
            }
        }
        AutoFix::Choose => {
            return match st.pipeline.fix_lyrics(&s).await {
                Ok(fix) => {
                    tracing::info!(id, title = %s.song.title, ?fix, "arreglar todas: letra elegida");
                    after_fix(st, id, Some(&fix)).await.is_some_and(|r| r.verdict == Verdict::Ok)
                }
                Err(e) => {
                    tracing::warn!(id, error = %format!("{e:#}"), "arreglar todas: no se pudo elegir la letra");
                    false
                }
            };
        }
        AutoFix::Resync => match st.pipeline.resync_lyrics(&s).await {
            Ok(Some(o)) if o.saved => {
                tracing::info!(id, title = %s.song.title, matched = format!("{:.0}%", o.matched * 100.0), "arreglar todas: letra sincronizada con el audio");
                true
            }
            Ok(_) => {
                tracing::info!(id, title = %s.song.title, "arreglar todas: no calzó con el audio; se queda como estaba");
                false
            }
            Err(e) => {
                tracing::warn!(id, error = %format!("{e:#}"), "arreglar todas: no se pudo sincronizar");
                false
            }
        },
    };
    if !changed {
        return false;
    }
    crate::admin::refresh_room(st, id);
    match review_song(st, id, true).await {
        Ok(Some(r)) => r.verdict == Verdict::Ok,
        Ok(None) => false,
        Err(e) => {
            tracing::warn!(id, error = %format!("{e:#}"), "arreglar todas: no se pudo revisar otra vez");
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stored(verdict: Verdict, matched: f32, shift_ms: Option<i64>, by: &str) -> StoredReview {
        StoredReview {
            fp: "fp".into(),
            review: Review { verdict, matched, shift_ms, on_time: Some(0.5), first_bad_ms: None },
            by: by.into(),
            at: String::new(),
        }
    }

    #[test]
    fn only_safe_fixes_are_automatic() {
        let f = |r: &StoredReview, by: Option<&str>| auto_fix(Some(r), "fp", by);
        // Corrida: se corre lo que midió Whisper.
        assert_eq!(f(&stored(Verdict::Shifted, 0.95, Some(800), "whisper"), Some("lrclib")), Some(AutoFix::Shift(800)));
        // Otra versión con la letra correcta: se sincroniza; con pocas palabras, no.
        assert_eq!(f(&stored(Verdict::OtherVersion, 0.9, None, "whisper"), Some("lrclib")), Some(AutoFix::Resync));
        assert_eq!(f(&stored(Verdict::OtherVersion, 0.7, None, "whisper"), Some("lrclib")), None);
        // Equivocadas, parciales o que no se entendieron: para que las escuche alguien.
        for v in [Verdict::Wrong, Verdict::Partial, Verdict::Unclear, Verdict::Ok] {
            assert_eq!(f(&stored(v, 0.9, Some(800), "whisper"), Some("lrclib")), None);
        }
    }

    fn row(review: Option<StoredReview>, lyrics_by: Option<&str>, lines: u32) -> AdminRow {
        AdminRow {
            song: taki_core::Song {
                id: "abc".into(),
                title: "Una".into(),
                artist: "Alguien".into(),
                duration_s: 200,
                has_lyrics: lines > 0,
                synced_lyrics: lines > 0,
                has_instrumental: true,
                genre: None,
                genre_label: None,
                year: None,
                album: None,
                cover: None,
                style: None,
                voices: vec![],
            },
            plays: 0,
            best_score: None,
            best_by: None,
            added_at: String::new(),
            lyric_lines: lines,
            lyrics_preview: vec![],
            lyrics_offset_ms: None,
            audio: "abc.m4a".into(),
            labels: vec![],
            has_parts: false,
            lyrics_src_s: None,
            lyrics_by: lyrics_by.map(Into::into),
            lyrics_fp: "fp".into(),
            review,
            report: None,
        }
    }

    #[test]
    fn fix_all_chooses_a_version_for_lyrics_that_do_not_fit() {
        let lrclib = Some("lrclib");
        // De otra canción, parcial o sin entender: se prueban las versiones.
        for v in [Verdict::Wrong, Verdict::Partial, Verdict::Unclear, Verdict::OtherVersion] {
            assert_eq!(
                fix_for(&row(Some(stored(v, 0.3, None, "whisper")), lrclib, 30), true, false, false),
                Some(AutoFix::Choose),
                "{v:?}"
            );
        }
        // Otra versión con la letra correcta: también (elegir incluye resincronizar).
        assert_eq!(
            fix_for(&row(Some(stored(Verdict::OtherVersion, 0.9, None, "whisper")), lrclib, 30), true, false, false),
            Some(AutoFix::Choose)
        );
        // Corrida: se corre al instante, sin escuchar otra vez.
        assert_eq!(
            fix_for(&row(Some(stored(Verdict::Shifted, 0.95, Some(800), "whisper")), lrclib, 30), true, false, false),
            Some(AutoFix::Shift(800))
        );
        // Sin letra, o sospechosa por la duración sin revisar: se busca.
        assert_eq!(fix_for(&row(None, None, 0), true, false, false), Some(AutoFix::Choose));
        assert_eq!(fix_for(&row(None, lrclib, 30), true, true, false), Some(AutoFix::Choose));
        // Bien, o sin nada que la haga sospechar: nada.
        assert_eq!(fix_for(&row(Some(stored(Verdict::Ok, 0.9, None, "whisper")), lrclib, 30), true, false, false), None);
        assert_eq!(fix_for(&row(None, lrclib, 30), true, false, false), None);
    }

    #[test]
    fn fix_all_does_not_retry_or_touch_what_someone_did() {
        let wrong = |by: &str| Some(stored(Verdict::Wrong, 0.2, None, by));
        // Ya se probó y no calzó: no se vuelve a probar. Si cambia la letra, primero
        // se revisa otra vez (sin revisión vigente, nada la hace sospechosa).
        assert_eq!(fix_for(&row(wrong(AFTER_FIX), Some("lrclib"), 30), true, false, false), None);
        let changed = wrong(AFTER_FIX).map(|mut x| {
            x.fp = "otra".into();
            x
        });
        assert_eq!(fix_for(&row(changed, Some("lrclib"), 30), true, false, false), None);
        // Alguien la escuchó, o la hizo a mano o del audio.
        assert_eq!(fix_for(&row(wrong("user"), Some("lrclib"), 30), true, false, false), None);
        assert_eq!(fix_for(&row(wrong("whisper"), Some("manual"), 30), true, false, false), None);
        assert_eq!(fix_for(&row(wrong("whisper"), Some("audio"), 30), true, false, false), None);
        // Sin Whisper solo se comparó con la melodía: se vuelve a probar cuando se instala.
        assert_eq!(fix_for(&row(wrong(BY_MELODY), Some("lrclib"), 30), true, false, false), None);
        assert_eq!(fix_for(&row(wrong(BY_MELODY), Some("lrclib"), 30), true, false, true), Some(AutoFix::Choose));
        // Ya con Whisper se probó y no calzó: aunque esté instalado, no se repite.
        assert_eq!(fix_for(&row(wrong(AFTER_FIX), Some("lrclib"), 30), true, false, true), None);
        // Sin la voz separada con IA no se puede comparar con la voz.
        assert_eq!(fix_for(&row(wrong("whisper"), Some("lrclib"), 30), false, false, false), None);
    }

    #[test]
    fn never_touches_what_someone_did() {
        let r = stored(Verdict::Shifted, 0.95, Some(800), "whisper");
        // Hecha a mano o sacada del audio.
        assert_eq!(auto_fix(Some(&r), "fp", Some("manual")), None);
        assert_eq!(auto_fix(Some(&r), "fp", Some("audio")), None);
        // Alguien la escuchó y la marcó.
        assert_eq!(auto_fix(Some(&stored(Verdict::Shifted, 0.95, Some(800), "user")), "fp", Some("lrclib")), None);
        // La revisión es de otra letra (cambió después).
        assert_eq!(auto_fix(Some(&r), "otra", Some("lrclib")), None);
        assert_eq!(auto_fix(None, "fp", Some("lrclib")), None);
    }
}
