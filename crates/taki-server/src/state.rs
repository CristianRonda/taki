use crate::Config;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use taki_core::protocol::{ServerInfo, ServerMsg};
use taki_core::{ItemStatus, Room};
use taki_doctor::{DoctorCtx, DoctorReport};
use taki_media::pipeline::{DemoSource, YoutubeSource};
use taki_media::{Library, Pipeline};
use tokio::sync::{broadcast, RwLock};

/// A quién va un mensaje que sale por el broadcast.
#[derive(Debug, Clone)]
pub enum Audience {
    All,
    Tv,
    /// Solo el celular de esa persona, que además queda fuera de la sala.
    Kick(taki_core::Id),
}

#[derive(Debug, Clone)]
pub struct Outbound {
    pub to: Audience,
    pub json: Arc<str>,
}

pub struct AppState {
    pub cfg: Config,
    pub room: Mutex<Room>,
    pub tx: broadcast::Sender<Outbound>,
    pub library: Arc<Library>,
    pub pipeline: Arc<Pipeline>,
    pub http: reqwest::Client,
    pub doctor: RwLock<Option<DoctorReport>>,
    pub started: Instant,
    port: AtomicU16,
    /// Puerto HTTPS (para el micrófono de los celulares), si se pudo abrir.
    https_port: AtomicU16,
    host_gone_since: Mutex<Option<u64>>,
    /// Cuántas conexiones abiertas tiene cada persona: al reconectar, la vieja
    /// puede cerrarse después y no debe marcarla como ida.
    links: Mutex<std::collections::HashMap<String, usize>>,
    /// Canciones de la noche ya guardadas en la biblioteca (récords y estadísticas).
    persisted: Mutex<std::collections::HashSet<String>>,
    last_host: Mutex<Option<String>>,
    /// Canción cuya melodía de referencia se está cargando.
    loading_ref: Mutex<Option<String>>,
    /// Canciones que se están cargando a la biblioteca desde `/admin`.
    pub imports: crate::import::Imports,
    /// Paquetes `.taki` que se están armando o importando.
    pub jobs: crate::jobs::Jobs,
    /// «Revisar letras» con Whisper, en segundo plano.
    pub reviews: crate::review::Reviews,
    /// Lo demás que corre en segundo plano (para la burbuja de actividad).
    pub activity: crate::activity::Activity,
    pub youtube: crate::youtube::YoutubeCache,
    /// Se están armando las preguntas de la trivia.
    pub trivia_building: AtomicBool,
    /// Partida de trivia en el banco y cuántas preguntas ya se guardaron.
    pub trivia_rec: Mutex<Option<(i64, usize)>>,
    /// La IA (Groq): consultas, costo, tope y modelos.
    pub ai: Arc<taki_media::ai::Ai>,
    /// Términos de uso: sin aceptarlos no se instala nada ni se abre la sala.
    pub terms: Arc<crate::terms::Terms>,
    /// Registro de uso y de errores en PostHog.
    pub telemetry: crate::telemetry::Telemetry,
}

pub fn now_ms() -> u64 {
    chrono::Utc::now().timestamp_millis() as u64
}

impl AppState {
    /// Una conexión nueva de `player`.
    pub fn link(&self, player: &str) {
        *self.links.lock().unwrap_or_else(|e| e.into_inner()).entry(player.to_string()).or_default() += 1;
    }

    /// ¿Tiene alguna conexión abierta?
    pub fn linked(&self, player: &str) -> bool {
        self.links.lock().unwrap_or_else(|e| e.into_inner()).get(player).is_some_and(|n| *n > 0)
    }

    /// Se cerró una conexión de `player`. `true` si era la última.
    pub fn unlink(&self, player: &str) -> bool {
        let mut links = self.links.lock().unwrap_or_else(|e| e.into_inner());
        let n = links.entry(player.to_string()).or_default();
        *n = n.saturating_sub(1);
        if *n == 0 {
            links.remove(player);
            true
        } else {
            false
        }
    }

    pub async fn new(cfg: Config) -> anyhow::Result<Arc<Self>> {
        let http =
            reqwest::Client::builder().user_agent(concat!("Taki/", env!("CARGO_PKG_VERSION"))).timeout(Duration::from_secs(20)).build()?;
        std::fs::create_dir_all(cfg.songs_dir())?;
        let library = Arc::new(Library::open(&cfg.db_path())?);
        // Modo demo: con TAKI_DEMO_SONGS, una biblioteca de prueba (para la trivia sin internet).
        if cfg.demo {
            if let Some(n) = std::env::var("TAKI_DEMO_SONGS").ok().and_then(|v| v.parse::<usize>().ok()) {
                let added = taki_media::demo::seed(&library, &cfg.songs_dir(), n)?;
                tracing::info!(added, "demo: biblioteca de prueba");
            }
        }
        let ai = Arc::new(taki_media::ai::Ai::new(library.clone(), http.clone()));
        let source: Arc<dyn taki_media::MediaSource> = if cfg.demo {
            let delay = std::env::var("TAKI_DEMO_DELAY_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(1500);
            Arc::new(DemoSource { delay_ms: delay })
        } else {
            Arc::new(YoutubeSource::new(cfg.paths.clone(), http.clone()).with_ai(ai.clone()))
        };
        let pipeline = Arc::new(Pipeline { library: library.clone(), source, songs_dir: cfg.songs_dir() });
        // Lo que quedó bajado por adelantado de una carga anterior se vuelve a bajar.
        pipeline.clear_prefetch();
        let code = std::env::var("TAKI_ROOM_CODE").unwrap_or_else(|_| taki_core::room::random_code());
        tracing::info!(code, songs = library.count_songs().unwrap_or(0), "sala creada");
        let (tx, _) = broadcast::channel(256);
        let mut room = Room::new(code);
        room.set_trivia_secs(
            library.setting(crate::trivia::SECS_KEY).ok().flatten().and_then(|v| v.parse().ok()).unwrap_or(taki_core::trivia::DEFAULT_SECS),
        );
        // En el demo los términos vienen aceptados, salvo con TAKI_ASK_TERMS=1 (la e2e de los términos).
        let ask = !cfg.demo || std::env::var("TAKI_ASK_TERMS").is_ok_and(|v| v == "1");
        let terms_file = if cfg.demo { cfg.paths.data.join("demo").join("terms.json") } else { cfg.paths.data.join("terms.json") };
        let terms = Arc::new(crate::terms::Terms::load(ask.then_some(terms_file)));
        let telemetry = crate::telemetry::Telemetry::new(
            crate::telemetry::sink_from_env(cfg.demo),
            terms.clone(),
            crate::telemetry::install_id(&cfg.paths.data.join("install-id")),
            cfg.demo,
        );
        Ok(Arc::new(Self {
            terms,
            telemetry,
            port: AtomicU16::new(cfg.port),
            https_port: AtomicU16::new(0),
            last_host: Mutex::new(library.setting("last_host").ok().flatten()),
            persisted: Mutex::new(Default::default()),
            links: Mutex::new(Default::default()),
            loading_ref: Mutex::new(None),
            imports: crate::import::Imports::load(library.clone()),
            reviews: Default::default(),
            activity: Default::default(),
            youtube: Default::default(),
            jobs: Default::default(),
            ai,
            cfg,
            room: Mutex::new(room),
            tx,
            library,
            pipeline,
            http,
            doctor: RwLock::new(None),
            started: Instant::now(),
            host_gone_since: Mutex::new(None),
            trivia_building: AtomicBool::new(false),
            trivia_rec: Mutex::new(None),
        }))
    }

    pub fn room(&self) -> std::sync::MutexGuard<'_, Room> {
        self.room.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn set_port(&self, p: u16) {
        self.port.store(p, Ordering::Relaxed);
    }
    pub fn port(&self) -> u16 {
        self.port.load(Ordering::Relaxed)
    }

    pub fn set_https_port(&self, p: u16) {
        self.https_port.store(p, Ordering::Relaxed);
    }
    pub fn https_port(&self) -> Option<u16> {
        Some(self.https_port.load(Ordering::Relaxed)).filter(|p| *p != 0)
    }

    pub fn info(&self) -> ServerInfo {
        let public = taki_doctor::public_host();
        let host = public.clone().unwrap_or_else(|| "localhost".into());
        let code = self.room().code().to_string();
        ServerInfo {
            version: crate::VERSION.into(),
            join_url: format!("http://{host}:{}/join?r={code}", self.port()),
            secure_join_url: self.https_port().map(|p| format!("https://{host}:{p}/join?r={code}")),
            tv_url: taki_doctor::tv_host(public.as_deref(), taki_doctor::lan_ip()).map(|h| format!("http://{h}:{}/tv", self.port())),
            last_host: self.last_host.lock().unwrap().clone(),
            library_songs: self.library.count_songs().unwrap_or(0) as u32,
            trivia_secs: crate::trivia::secs_setting(self),
        }
    }

    pub fn doctor_ctx(&self, server_running: bool) -> DoctorCtx {
        DoctorCtx {
            paths: self.cfg.paths.clone(),
            http: self.http.clone(),
            demo: self.cfg.demo,
            port: self.port(),
            https_port: self.https_port(),
            server_running,
        }
    }

    pub async fn run_doctor(&self, server_running: bool) -> DoctorReport {
        let r = taki_doctor::run_all(&self.doctor_ctx(server_running)).await;
        *self.doctor.write().await = Some(r.clone());
        r
    }

    pub fn send(&self, to: Audience, msg: &ServerMsg) {
        match serde_json::to_string(msg) {
            Ok(s) => {
                let _ = self.tx.send(Outbound { to, json: s.into() });
            }
            Err(e) => tracing::error!(error = %e, "no se pudo serializar un mensaje"),
        }
    }

    /// Manda la sala actualizada a todos.
    pub fn broadcast_room(&self) {
        let view = self.room().view(now_ms());
        {
            let room = self.room();
            self.telemetry.observe(&room);
        }
        self.send(Audience::All, &ServerMsg::Room { room: view });
        self.persist();
        crate::trivia::persist_results(self);
    }

    /// Guarda en la biblioteca lo que vale la pena recordar para otra noche:
    /// quién fue anfitrión, canciones cantadas, récords y estadísticas.
    fn persist(&self) {
        struct Done {
            id: String,
            song_id: String,
            skipped: bool,
            singers: Vec<(String, Option<u32>)>,
        }
        let (host, done) = {
            let room = self.room();
            let host = room.host_id().and_then(|h| room.player(h)).map(|p| p.name.clone());
            let seen = self.persisted.lock().unwrap();
            let done: Vec<Done> = room
                .history()
                .iter()
                .filter(|h| (h.skipped || !h.scores.is_empty()) && !seen.contains(&h.id))
                .map(|h| Done {
                    id: h.id.clone(),
                    song_id: h.song.id.clone(),
                    skipped: h.skipped,
                    singers: h
                        .scores
                        .iter()
                        .filter_map(|s| Some((room.player(&s.player)?.name.clone(), s.voice.map(|v| v.points))))
                        .collect(),
                })
                .collect();
            (host, done)
        };
        if let Some(h) = host {
            let mut last = self.last_host.lock().unwrap();
            if last.as_deref() != Some(h.as_str()) {
                if let Err(e) = self.library.set_setting("last_host", &h) {
                    tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar el último anfitrión");
                }
                *last = Some(h);
            }
        }
        for d in done {
            self.persisted.lock().unwrap().insert(d.id.clone());
            if d.skipped {
                continue;
            }
            let _ = self.library.mark_played(&d.song_id);
            for (name, voice) in d.singers {
                if let Err(e) = self.library.player_sang(&name, voice) {
                    tracing::warn!(error = %format!("{e:#}"), "no se pudieron guardar las estadísticas del jugador");
                }
                if let Some(points) = voice {
                    if self.library.record_score(&d.song_id, points, &name).unwrap_or(false) {
                        tracing::info!(song = %d.song_id, player = %name, points, "¡récord nuevo de la canción!");
                    }
                }
            }
        }
    }

    /// La letra con el desfase ya aplicado. La primera vez lo calcula solo
    /// comparando la letra con dónde hay voz en el audio (y lo guarda).
    pub async fn lyrics_for(&self, s: &taki_media::library::StoredSong) -> Vec<taki_core::LyricLine> {
        if !s.song.synced_lyrics || s.lyrics.is_empty() {
            return s.lyrics.clone();
        }
        let offset = match self.library.lyrics_offset(&s.song.id) {
            Ok(Some(ms)) => ms,
            // Sin voz separada no se puede alinear bien: se deja como viene (y sin
            // guardar, para calcularlo cuando llegue la separación).
            Ok(None) if !self.pipeline.has_vocals(s) => 0,
            Ok(None) => {
                // Primero lo que mide Whisper (si ya escuchó la canción); si no, los
                // arranques de voz, que solo sirven para adelantarla.
                let heard = self.pipeline.heard_saved(s).and_then(|h| taki_media::review::whisper_offset(&s.lyrics, &h.words));
                let (ms, by) = match heard {
                    Some(ms) => (ms, "whisper"),
                    None => match self.pipeline.melody(s).await {
                        Some(track) => (taki_core::sync::onset_offset(&track, &s.lyrics).unwrap_or(0), "voz"),
                        None => (0, "nada"),
                    },
                };
                if ms != 0 {
                    tracing::info!(id = %s.song.id, offset_ms = ms, by, "letra alineada sola con el audio");
                }
                if let Err(e) = self.library.set_lyrics_offset(&s.song.id, ms) {
                    tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo guardar el desfase de la letra");
                }
                ms
            }
            Err(e) => {
                tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo leer el desfase de la letra");
                0
            }
        };
        taki_core::sync::shift(&s.lyrics, offset)
    }

    /// Canciones preparadas antes de instalar la separación con IA: se separan
    /// de a una, en segundo plano. La que suena ahora se cambia en la próxima vuelta.
    /// Las pistas de la IA de antes se guardaban con más calidad de la que se
    /// oye: se achican una vez, en segundo plano (las de la cola, otro día).
    pub fn spawn_compact_library(self: &Arc<Self>) {
        if self.cfg.demo {
            return;
        }
        let st = self.clone();
        tokio::spawn(async move {
            let Ok(ids) = st.library.song_ids() else { return };
            let (mut saved, mut songs) = (0u64, 0);
            for id in ids {
                if st.room().queue().iter().any(|i| i.song.id == id) {
                    continue;
                }
                let Ok(Some(s)) = st.library.song(&id) else { continue };
                match st.pipeline.compact_song(&s).await {
                    Ok(0) => {}
                    Ok(b) => {
                        saved += b;
                        songs += 1;
                        tracing::debug!(id, saved_kb = b / 1024, "pistas achicadas");
                    }
                    Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "no se pudieron achicar las pistas"),
                }
            }
            if songs > 0 {
                tracing::info!(songs, saved_mb = saved / 1_048_576, "pistas de la IA achicadas (misma calidad que se oye)");
            }
        });
    }

    /// ¿Alguien está cantando ahora? (bloquea la sala solo aquí).
    pub fn someone_singing(&self) -> bool {
        let room = self.room();
        matches!(room.phase(), taki_core::Phase::Playing { .. })
    }

    /// Una sola vez: los desfases que la app puso sola para atrasar la letra
    /// (por arranques de voz) casi siempre la empeoraban. Se olvidan para que
    /// se calculen de nuevo con la regla de ahora. Los que alguien ajustó a mano
    /// no coinciden con ese cálculo y se quedan.
    /// Una sola vez: las revisiones de letras hechas con los tiempos de Whisper
    /// sin corregir (cada palabra empezaba en el silencio de antes) se vuelven a
    /// hacer. Las que alguien marcó «Está bien» se quedan.
    pub fn forget_old_reviews(&self) {
        const DONE: &str = "reviews_word_starts_fixed";
        if self.library.setting(DONE).ok().flatten().is_some() {
            return;
        }
        match self.library.forget_auto_reviews() {
            Ok(n) => tracing::info!(forgotten = n, "revisiones de letras con los tiempos viejos de Whisper: se vuelven a hacer"),
            Err(e) => return tracing::warn!(error = %format!("{e:#}"), "no se pudieron borrar las revisiones viejas"),
        }
        if let Err(e) = self.library.set_setting(DONE, "1") {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar que ya se borraron las revisiones viejas");
        }
    }

    /// Las palabras ahora se escuchan con tiempos DTW (mucho más precisos): las
    /// revisiones hechas con los de antes quedan por rehacer. `true` si recién
    /// se marcaron (hay que arrancar la revisión).
    pub fn mark_reviews_for_dtw(&self) -> bool {
        const DONE: &str = "reviews_dtw_marked";
        if self.cfg.demo || self.library.setting(DONE).ok().flatten().is_some() {
            return false;
        }
        match self.library.mark_auto_reviews_stale() {
            Ok(n) => tracing::info!(stale = n, "revisiones de letras con los tiempos de antes: se vuelven a hacer con DTW"),
            Err(e) => {
                tracing::warn!(error = %format!("{e:#}"), "no se pudieron marcar las revisiones viejas");
                return false;
            }
        }
        if let Err(e) = self.library.set_setting(DONE, "1") {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar que ya se marcaron las revisiones viejas");
        }
        true
    }

    pub fn forget_late_auto_offsets(&self) {
        const DONE: &str = "late_auto_offsets_forgotten";
        if self.cfg.demo || self.library.setting(DONE).ok().flatten().is_some() {
            return;
        }
        let mut forgotten = 0;
        for id in self.library.song_ids().unwrap_or_default() {
            let Ok(Some(s)) = self.library.song(&id) else { continue };
            let Ok(Some(ms)) = self.library.lyrics_offset(&id) else { continue };
            if ms <= 0 {
                continue;
            }
            let path = taki_media::melody::path_for(&taki_media::separate::vocals_path(&s.audio));
            let Some(track) = taki_media::melody::load(&path) else { continue };
            if taki_core::sync::estimate_offset(&track, &s.lyrics) == Some(ms) && self.library.reset_lyrics_offset(&id).is_ok() {
                forgotten += 1;
            }
        }
        tracing::info!(forgotten, "desfases automáticos que atrasaban la letra: se vuelven a calcular");
        if let Err(e) = self.library.set_setting(DONE, "1") {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar que ya se revisaron los desfases");
        }
    }

    pub fn spawn_separate_library(self: &Arc<Self>) {
        // Una sola tanda a la vez (al arrancar y después de instalar desde el Doctor).
        static RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if self.cfg.demo || RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }
        let st = self.clone();
        tokio::spawn(async move {
            st.separate_library().await;
            *st.activity.separating.lock().unwrap() = None;
            RUNNING.store(false, Ordering::SeqCst);
        });
    }

    async fn separate_library(self: &Arc<Self>) {
        // Se vuelve a mirar la biblioteca después de cada una: las canciones que
        // se agregan mientras tanto también entran.
        let mut failed = std::collections::HashSet::new();
        loop {
            let ids = match self.library.song_ids() {
                Ok(ids) => ids,
                Err(e) => return tracing::warn!(error = %format!("{e:#}"), "no se pudo leer la biblioteca para separar voces"),
            };
            let todo: Vec<_> = ids
                .into_iter()
                .filter(|id| !failed.contains(id))
                .filter_map(|id| self.library.song(&id).ok().flatten().filter(|s| !self.pipeline.has_vocals(s)))
                .collect();
            let left = todo.len();
            let Some(s) = todo.into_iter().next() else {
                *self.activity.separating.lock().unwrap() = None;
                // Ya separadas: las de varias voces que todavía no saben quién canta qué.
                self.detect_library_voices().await;
                return;
            };
            let id = s.song.id.clone();
            *self.activity.separating.lock().unwrap() =
                Some(crate::activity::Separating { title: s.song.title.clone(), artist: s.song.artist.clone(), since_ms: now_ms(), left });
            // La IA pide la misma compu que está sonando: espera a que nadie cante.
            while self.someone_singing() {
                tokio::time::sleep(crate::census::RECHECK).await;
            }
            match self.pipeline.separate_existing(&s).await {
                Ok(Some(instr)) => {
                    if let Err(e) = self.library.set_instrumental(&id, &instr) {
                        tracing::warn!(id, error = %format!("{e:#}"), "no se pudo guardar la pista de la IA");
                        failed.insert(id);
                        continue;
                    }
                    // La melodía (de la voz) y el desfase de la letra se recalculan.
                    if let Err(e) = self.library.reset_lyrics_offset(&id) {
                        tracing::warn!(id, error = %format!("{e:#}"), "no se pudo reiniciar el desfase de la letra");
                    }
                    // La del filtro rápido ya no hace falta, salvo si la canción está en la
                    // cola: la TV puede estar leyéndola (pide pedazos mientras suena).
                    let in_queue = self.room().queue().iter().any(|i| i.song.id == id);
                    if let Some(old) = s.instrumental.filter(|p| *p != instr && !in_queue) {
                        let _ = std::fs::remove_file(old);
                    }
                    tracing::info!(id, title = %s.song.title, "voz separada con IA en segundo plano");
                    // Con la voz separada ya se puede ver si la letra calza y arreglarla.
                    if let Ok(Some(fresh)) = self.library.song(&id) {
                        let fix = match self.pipeline.fix_lyrics(&fresh).await {
                            Ok(fix) => {
                                tracing::info!(id, ?fix, "letra revisada con la voz");
                                Some(fix)
                            }
                            Err(e) => {
                                tracing::warn!(id, error = %format!("{e:#}"), "no se pudo revisar la letra con la voz");
                                None
                            }
                        };
                        // Lo que oyó Whisper ya está guardado: la revisión queda al día en
                        // la biblioteca y la sala sabe si la letra sigue por revisar.
                        crate::review::after_fix(self, &id, fix.as_ref()).await;
                    }
                }
                // No está instalada: nada que hacer.
                Ok(None) => return,
                Err(e) => {
                    tracing::warn!(id, error = %format!("{e:#}"), "no se pudo separar la voz; queda con el filtro rápido");
                    failed.insert(id);
                }
            }
        }
    }

    /// Reconoce las voces de las canciones con varios artistas que ya tienen la
    /// voz separada y todavía no saben quién canta cada línea.
    async fn detect_library_voices(self: &Arc<Self>) {
        let rows = match self.library.admin_list() {
            Ok(r) => r,
            Err(e) => return tracing::warn!(error = %format!("{e:#}"), "no se pudo leer la biblioteca para reconocer voces"),
        };
        for r in rows.into_iter().filter(|r| r.song.voices.len() >= 2 && !r.has_parts && r.lyric_lines > 0) {
            let Ok(Some(s)) = self.library.song(&r.song.id) else { continue };
            if !self.pipeline.has_vocals(&s) {
                continue;
            }
            let lines = self.lyrics_for(&s).await;
            match self.pipeline.detect_voices(&s, &lines, s.song.voices.len()).await {
                Ok(Some(_)) => {}
                // El reconocedor no está instalado: no hay nada más que hacer.
                Ok(None) => return,
                Err(e) => tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudieron reconocer las voces"),
            }
        }
    }

    /// Carga en la sala la melodía de referencia de la canción que suena.
    fn ensure_reference(self: &Arc<Self>) {
        let Some((item_id, song_id)) = self.room().needs_reference() else { return };
        {
            let mut l = self.loading_ref.lock().unwrap();
            if l.as_deref() == Some(item_id.as_str()) {
                return;
            }
            *l = Some(item_id.clone());
        }
        let st = self.clone();
        tokio::spawn(async move {
            let stored = match st.library.song(&song_id) {
                Ok(Some(s)) => s,
                _ => return,
            };
            let track = st.pipeline.melody(&stored).await.unwrap_or_default();
            tracing::debug!(item = %item_id, notes = track.notes.len(), "melodía de referencia cargada");
            let lyrics = st.lyrics_for(&stored).await;
            st.room().load_reference(&item_id, track, lyrics);
            // En equipos, con la letra se calculan el pedazo y el relevo: que la TV los vea.
            let teams = st.room().teams().is_some();
            if teams {
                st.broadcast_room();
            }
        });
    }

    /// Prepara la canción en segundo plano e informa el avance.
    pub fn spawn_prepare(self: &Arc<Self>, item_id: String, song: taki_core::Song) {
        let st = self.clone();
        let song_id = song.id.clone();
        tokio::spawn(async move {
            let last = Mutex::new((None, Instant::now() - Duration::from_secs(1)));
            let on = |p: taki_media::Progress| {
                let mut l = last.lock().unwrap();
                // Máximo ~4 avisos por segundo, salvo cambio de etapa.
                if l.0 == Some(p.stage) && l.1.elapsed() < Duration::from_millis(250) {
                    return;
                }
                *l = (Some(p.stage), Instant::now());
                drop(l);
                st.room().set_status_for_song(&song_id, ItemStatus::Preparing { stage: p.stage, pct: p.pct }, now_ms());
                st.broadcast_room();
            };
            let res = st.pipeline.prepare(&song, on).await;
            match res {
                Ok(stored) => {
                    let mut room = st.room();
                    room.set_song(&item_id, stored.song.clone());
                    // Si la misma canción está dos veces en la cola, también se actualiza.
                    room.update_song(&stored.song);
                    room.set_status_for_song(&stored.song.id, ItemStatus::Ready, now_ms());
                    drop(room);
                    // Sin letra (o que ya se sabe que no calza): quien la agregó se entera ya.
                    crate::admin::refresh_room(&st, &stored.song.id);
                    // Ya se puede cantar; la IA mejora la pista después, sin hacer esperar.
                    st.spawn_separate_library();
                }
                Err(e) => {
                    tracing::error!(item = %item_id, song = %song.id, error = %format!("{e:#}"), "no se pudo preparar la canción");
                    st.room().set_status_for_song(&song.id, ItemStatus::Failed { reason: friendly(&e) }, now_ms());
                }
            }
            st.broadcast_room();
        });
    }

    /// Plazos de "¿estás listo?" y anfitrión desconectado.
    pub fn spawn_ticker(self: &Arc<Self>) {
        let st = self.clone();
        tokio::spawn(async move {
            let mut iv = tokio::time::interval(Duration::from_millis(500));
            loop {
                iv.tick().await;
                let now = now_ms();
                let mut changed = st.room().tick(now);
                changed |= st.check_host(now);
                st.ensure_reference();
                crate::trivia::spawn_build_if_needed(&st);
                if changed {
                    st.broadcast_room();
                }
            }
        });
    }

    /// Si el anfitrión lleva 30 s desconectado, pasa al siguiente.
    fn check_host(&self, now: u64) -> bool {
        let mut room = self.room();
        let gone = room.host_id().and_then(|h| room.player(h)).is_some_and(|p| !p.connected);
        let mut since = self.host_gone_since.lock().unwrap();
        if !gone {
            *since = None;
            return false;
        }
        let t = *since.get_or_insert(now);
        if now - t < 30_000 {
            return false;
        }
        *since = None;
        if let Some(new) = room.reassign_host_if_gone() {
            tracing::info!(new_host = %new, "el anfitrión se desconectó; pasa a otra persona");
            return true;
        }
        false
    }
}

/// Mensaje corto para el celular; el detalle técnico queda en el log.
pub(crate) fn friendly(e: &anyhow::Error) -> String {
    let s = format!("{e:#}");
    if s.contains("No encuentro yt-dlp") {
        "Falta yt-dlp: ábrelo en el Doctor".into()
    } else if s.contains("Video unavailable") || s.contains("Private video") {
        "Ese video no está disponible".into()
    } else if s.contains("Sign in to confirm") || s.contains("age") {
        "YouTube pide iniciar sesión para ese video".into()
    } else {
        "No se pudo bajar. Mira el detalle en Debug.".into()
    }
}
