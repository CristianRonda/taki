use crate::Config;
use std::sync::atomic::{AtomicU16, Ordering};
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
    host_gone_since: Mutex<Option<u64>>,
}

pub fn now_ms() -> u64 {
    chrono::Utc::now().timestamp_millis() as u64
}

impl AppState {
    pub async fn new(cfg: Config) -> anyhow::Result<Arc<Self>> {
        let http =
            reqwest::Client::builder().user_agent(concat!("Taki/", env!("CARGO_PKG_VERSION"))).timeout(Duration::from_secs(20)).build()?;
        let library = Arc::new(Library::open(&cfg.paths.db())?);
        let source: Arc<dyn taki_media::MediaSource> = if cfg.demo {
            let delay = std::env::var("TAKI_DEMO_DELAY_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(1500);
            Arc::new(DemoSource { delay_ms: delay })
        } else {
            Arc::new(YoutubeSource::new(cfg.paths.clone(), http.clone()))
        };
        let pipeline = Arc::new(Pipeline { library: library.clone(), source, songs_dir: cfg.paths.songs() });
        let code = std::env::var("TAKI_ROOM_CODE").unwrap_or_else(|_| taki_core::room::random_code());
        tracing::info!(code, songs = library.count_songs().unwrap_or(0), "sala creada");
        let (tx, _) = broadcast::channel(256);
        Ok(Arc::new(Self {
            port: AtomicU16::new(cfg.port),
            cfg,
            room: Mutex::new(Room::new(code)),
            tx,
            library,
            pipeline,
            http,
            doctor: RwLock::new(None),
            started: Instant::now(),
            host_gone_since: Mutex::new(None),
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

    pub fn info(&self) -> ServerInfo {
        let host = taki_doctor::public_host().unwrap_or_else(|| "localhost".into());
        let code = self.room().code().to_string();
        ServerInfo { version: crate::VERSION.into(), join_url: format!("http://{host}:{}/join?r={code}", self.port()) }
    }

    pub fn doctor_ctx(&self, server_running: bool) -> DoctorCtx {
        DoctorCtx { paths: self.cfg.paths.clone(), http: self.http.clone(), demo: self.cfg.demo, port: self.port(), server_running }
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
        self.send(Audience::All, &ServerMsg::Room { room: view });
    }

    /// Prepara la canción en segundo plano e informa el avance.
    pub fn spawn_prepare(self: &Arc<Self>, item_id: String, song: taki_core::Song) {
        let st = self.clone();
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
                st.room().set_status(&item_id, ItemStatus::Preparing { stage: p.stage, pct: p.pct }, now_ms());
                st.broadcast_room();
            };
            let res = st.pipeline.prepare(&song, on).await;
            match res {
                Ok(stored) => {
                    let mut room = st.room();
                    room.set_song(&item_id, stored.song);
                    room.set_status(&item_id, ItemStatus::Ready, now_ms());
                }
                Err(e) => {
                    tracing::error!(item = %item_id, song = %song.id, error = %format!("{e:#}"), "no se pudo preparar la canción");
                    st.room().set_status(&item_id, ItemStatus::Failed { reason: friendly(&e) }, now_ms());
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
fn friendly(e: &anyhow::Error) -> String {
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
