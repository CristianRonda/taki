//! Registro de uso y de errores en PostHog (región EE. UU.).
//!
//! - **Eventos** (`/batch/`): lo que pasa en la noche (sala abierta, canciones
//!   cantadas, letras transcritas, trivia…). Salen de tres lados: los
//!   manejadores del servidor ([`Telemetry::capture`]), los cambios de la sala
//!   ([`Telemetry::observe`], tras cada `broadcast_room`) y los otros crates
//!   ([`taki_logging::metric`]).
//! - **Latido** (`room_heartbeat`, cada minuto con gente en la sala): cuántas
//!   personas hay conectadas. Con él se cuentan los usuarios simultáneos.
//! - **Logs** (`/i/v1/logs`, OTLP): solo avisos y errores, limpios de rutas,
//!   IP, correos y campos con nombres o títulos.
//!
//! Nada sale sin aceptar los términos ([`crate::terms`]). Está apagado sin
//! clave, en las pruebas y en el modo demo (salvo `TAKI_TELEMETRY=1`). Todo va
//! en segundo plano: sin internet, se reintenta y la noche nunca espera.

use crate::terms::Terms;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use taki_core::{Phase, Room};

const DEFAULT_HOST: &str = "https://us.i.posthog.com";
/// La encuesta «Feedback de Taki» (tipo API) del proyecto de PostHog.
const FEEDBACK_SURVEY: &str = "01a2a858-b4ee-0000-289c-05ffa3ce3d5f";
/// Las preguntas de esa encuesta (sus respuestas van por id).
const Q_KIND: &str = "acc57e2f-d948-41c2-947c-a5ace9c3e924";
const Q_MESSAGE: &str = "78ca39e7-8c89-4bf7-bc58-d68e8c19b87e";
const Q_EMAIL: &str = "b7f1ce1e-c5f1-454c-8a7c-3f088768f834";

fn survey_id() -> String {
    std::env::var("TAKI_FEEDBACK_SURVEY").unwrap_or_else(|_| FEEDBACK_SURVEY.into())
}
/// Si PostHog no responde por un buen rato, se guardan hasta estos.
const MAX_QUEUE: usize = 2_000;
const FLUSH_EVERY: Duration = Duration::from_secs(30);
const HEARTBEAT_EVERY: Duration = Duration::from_secs(60);

/// A dónde y con qué clave se manda.
#[derive(Debug, Clone, PartialEq)]
pub struct Sink {
    pub key: String,
    pub host: String,
}

pub struct Telemetry {
    sink: Option<Sink>,
    terms: Arc<Terms>,
    /// Código al azar de esta compu (el «usuario» de PostHog).
    pub install_id: String,
    base: Map<String, Value>,
    events: Mutex<Vec<Value>>,
    logs: Mutex<Vec<Value>>,
    seen: Mutex<Seen>,
}

impl Telemetry {
    pub fn new(sink: Option<Sink>, terms: Arc<Terms>, install_id: String, demo: bool) -> Self {
        let mut base = Map::new();
        base.insert("$lib".into(), json!("taki"));
        base.insert("app_version".into(), json!(env!("CARGO_PKG_VERSION")));
        base.insert("os".into(), json!(std::env::consts::OS));
        base.insert("arch".into(), json!(std::env::consts::ARCH));
        base.insert("build".into(), json!(if cfg!(debug_assertions) { "debug" } else { "release" }));
        base.insert("demo".into(), json!(demo));
        if let Some(s) = &sink {
            tracing::info!(host = %s.host, install = %install_id, "registro de uso con PostHog listo (sale solo con los términos aceptados)");
        } else {
            tracing::info!("registro de uso apagado (sin clave de PostHog, modo demo o pruebas)");
        }
        Self { sink, terms, install_id, base, events: Mutex::default(), logs: Mutex::default(), seen: Mutex::default() }
    }

    /// Apagado del todo (pruebas).
    pub fn off(terms: Arc<Terms>) -> Self {
        Self::new(None, terms, "sin-registro".into(), true)
    }

    fn on(&self) -> bool {
        self.sink.is_some() && self.terms.ok()
    }

    /// Anota un evento. Sin términos aceptados o sin clave, no hace nada.
    pub fn capture(&self, event: &str, props: Value) {
        if !self.on() {
            return;
        }
        let mut properties = self.base.clone();
        if let Value::Object(p) = props {
            properties.extend(p);
        }
        let e = json!({
            "event": event,
            "distinct_id": self.install_id,
            "uuid": uuid::Uuid::new_v4().to_string(),
            "timestamp": chrono::Utc::now().to_rfc3339(),
            "properties": properties,
        });
        push_capped(&mut self.events.lock().unwrap(), vec![e]);
    }

    /// Manda ya una respuesta a la encuesta «Feedback de Taki». `Ok(false)`: el
    /// registro está apagado (demo, pruebas): no sale, pero no es un error.
    pub async fn feedback(
        &self,
        kind: &str,
        message: &str,
        email: Option<&str>,
        from: &str,
        http: &reqwest::Client,
    ) -> anyhow::Result<bool> {
        if self.sink.is_none() {
            return Ok(false);
        }
        anyhow::ensure!(self.terms.ok(), "{}", crate::terms::NOT_ACCEPTED);
        let label = if kind == "bug" { "Algo falló" } else { "Una opinión o idea" };
        self.capture(
            "survey sent",
            json!({
                "$survey_id": survey_id(),
                "$survey_submission_id": uuid::Uuid::new_v4().to_string(),
                "$survey_questions": [
                    { "id": Q_KIND, "question": "¿Qué nos quieres contar?" },
                    { "id": Q_MESSAGE, "question": "Cuéntanos" },
                    { "id": Q_EMAIL, "question": "Tu correo, si quieres que te respondamos" },
                ],
                format!("$survey_response_{Q_KIND}"): label,
                format!("$survey_response_{Q_MESSAGE}"): message,
                format!("$survey_response_{Q_EMAIL}"): email.unwrap_or(""),
                "$survey_completed": true,
                "feedback_kind": kind,
                "feedback_from": from,
            }),
        );
        self.flush(http).await;
        // Si no salió, queda en la cola y se reintenta con el resto.
        Ok(true)
    }

    /// Mira la sala después de cada cambio y anota lo que pasó desde la última vez.
    pub fn observe(&self, room: &Room) {
        if !self.on() {
            return;
        }
        let found = self.seen.lock().unwrap().diff(room);
        for (event, props) in found {
            self.capture(event, props);
        }
    }

    /// Un aviso o error del log, ya limpio, para PostHog Logs.
    fn log(&self, e: &taki_logging::LogEntry) {
        if !self.on() || !matches!(e.level.as_str(), "WARN" | "ERROR") || e.target.starts_with(module_path!()) {
            return;
        }
        push_capped(&mut self.logs.lock().unwrap(), vec![otlp_record(e)]);
    }

    /// Manda lo pendiente. Si falla, lo devuelve a la cola para la próxima.
    pub async fn flush(&self, http: &reqwest::Client) {
        let Some(sink) = &self.sink else { return };
        let events = std::mem::take(&mut *self.events.lock().unwrap());
        if !events.is_empty() {
            let n = events.len();
            let body = json!({ "api_key": sink.key, "batch": events });
            match send(http.post(format!("{}/batch/", sink.host)).json(&body)).await {
                Ok(()) => tracing::debug!(eventos = n, "registro de uso enviado"),
                Err(e) => {
                    tracing::debug!(error = %e, eventos = n, "no se pudo mandar el registro de uso; lo intento después");
                    let Value::Array(back) = body["batch"].clone() else { return };
                    requeue(&mut self.events.lock().unwrap(), back);
                }
            }
        }
        let logs = std::mem::take(&mut *self.logs.lock().unwrap());
        if !logs.is_empty() {
            let n = logs.len();
            let body = otlp_body(&self.install_id, &logs);
            match send(http.post(format!("{}/i/v1/logs", sink.host)).bearer_auth(&sink.key).json(&body)).await {
                Ok(()) => tracing::debug!(logs = n, "logs enviados a PostHog"),
                Err(e) => {
                    tracing::debug!(error = %e, logs = n, "no se pudieron mandar los logs; los intento después");
                    requeue(&mut self.logs.lock().unwrap(), logs);
                }
            }
        }
    }

    #[cfg(test)]
    fn pending(&self) -> Vec<Value> {
        self.events.lock().unwrap().clone()
    }
}

async fn send(req: reqwest::RequestBuilder) -> anyhow::Result<()> {
    let r = req.timeout(Duration::from_secs(20)).send().await?;
    anyhow::ensure!(r.status().is_success(), "PostHog respondió {}", r.status());
    Ok(())
}

fn push_capped(q: &mut Vec<Value>, mut more: Vec<Value>) {
    q.append(&mut more);
    if q.len() > MAX_QUEUE {
        let extra = q.len() - MAX_QUEUE;
        q.drain(..extra);
    }
}

/// Lo que no se pudo mandar vuelve adelante (es lo más viejo).
fn requeue(q: &mut Vec<Value>, mut back: Vec<Value>) {
    back.append(q);
    *q = back;
    if q.len() > MAX_QUEUE {
        let extra = q.len() - MAX_QUEUE;
        q.drain(..extra);
    }
}

/// La clave y el servidor de PostHog, o `None` si el registro va apagado.
///
/// Clave: `POSTHOG_API_KEY` o `TAKI_POSTHOG_KEY` del entorno, la que se metió
/// al compilar, o (en desarrollo) la del `.env` de la carpeta de Taki.
pub fn sink_from_env(demo: bool) -> Option<Sink> {
    let flag = std::env::var("TAKI_TELEMETRY").ok();
    if cfg!(test) || flag.as_deref() == Some("0") || (demo && flag.as_deref() != Some("1")) {
        return None;
    }
    let key = ["POSTHOG_API_KEY", "TAKI_POSTHOG_KEY"]
        .iter()
        .find_map(|k| std::env::var(k).ok())
        .or_else(|| option_env!("POSTHOG_API_KEY").map(String::from))
        .or_else(|| if cfg!(debug_assertions) { dotenv_key() } else { None })
        .map(|k| k.trim().to_string())
        .filter(|k| k.starts_with("phc_"))?;
    let host = std::env::var("TAKI_POSTHOG_HOST").unwrap_or_else(|_| DEFAULT_HOST.into()).trim_end_matches('/').to_string();
    Some(Sink { key, host })
}

/// `POSTHOG_API_KEY=…` del `.env` de esta carpeta o de una de arriba.
fn dotenv_key() -> Option<String> {
    let cwd = std::env::current_dir().ok()?;
    cwd.ancestors().take(4).find_map(|d| std::fs::read_to_string(d.join(".env")).ok().and_then(|s| parse_dotenv(&s, "POSTHOG_API_KEY")))
}

fn parse_dotenv(s: &str, name: &str) -> Option<String> {
    s.lines().find_map(|l| {
        let (k, v) = l.trim().strip_prefix("export ").unwrap_or(l.trim()).split_once('=')?;
        (k.trim() == name).then(|| v.trim().trim_matches(['"', '\'']).to_string())
    })
}

/// El código de esta compu: se crea al azar la primera vez y queda en `file`.
pub fn install_id(file: &std::path::Path) -> String {
    if let Some(id) = std::fs::read_to_string(file).ok().map(|s| s.trim().to_string()).filter(|s| s.len() >= 8) {
        return id;
    }
    let id = uuid::Uuid::new_v4().to_string();
    if let Err(e) = std::fs::write(file, &id) {
        tracing::warn!(error = %e, "no se pudo guardar el código de la compu");
    }
    id
}

/// Envía cada 30 s, late cada minuto con gente en la sala y recoge las
/// métricas de los otros crates y los avisos del log.
pub fn spawn(st: &Arc<crate::state::AppState>) {
    if st.telemetry.sink.is_none() {
        return;
    }
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    taki_logging::set_metric_sink(tx);
    let s = st.clone();
    tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            s.telemetry.capture(m.event, m.props);
        }
    });
    let s = st.clone();
    tokio::spawn(async move {
        let mut logs = taki_logging::buffer().subscribe();
        loop {
            match logs.recv().await {
                Ok(e) => s.telemetry.log(&e),
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => break,
            }
        }
    });
    let s = st.clone();
    tokio::spawn(async move {
        let mut flush = tokio::time::interval(FLUSH_EVERY);
        let mut beat = tokio::time::interval(HEARTBEAT_EVERY);
        loop {
            tokio::select! {
                _ = flush.tick() => s.telemetry.flush(&s.http).await,
                _ = beat.tick() => {
                    let hb = heartbeat(&s.room());
                    if let Some(props) = hb {
                        s.telemetry.capture("room_heartbeat", props);
                    }
                }
            }
        }
    });
}

/// `room_heartbeat`: solo si hay alguien conectado.
pub fn heartbeat(room: &Room) -> Option<Value> {
    let players = room.players().iter().filter(|p| p.connected && !p.removed).count();
    (players > 0).then(|| {
        json!({
            "players": players,
            "phase": phase_name(room.phase()),
            "mode": mode(room),
            "open": room.is_open(),
            "songs_sung": room.history().iter().filter(|h| !h.skipped).count(),
        })
    })
}

fn phase_name(p: &Phase) -> &'static str {
    match p {
        Phase::Lobby => "lobby",
        Phase::UpNext { .. } => "up_next",
        Phase::Playing { .. } => "playing",
        Phase::Results { .. } => "results",
        Phase::Reveal { .. } => "reveal",
        Phase::Awards { .. } => "awards",
        Phase::Tribune => "tribune",
    }
}

fn mode(room: &Room) -> Value {
    serde_json::to_value(room.settings().mode).unwrap_or(Value::Null)
}

/// Lo que ya se contó de la noche de ahora.
#[derive(Default)]
struct Seen {
    open: bool,
    started: bool,
    songs: HashSet<String>,
    awards: bool,
    trivia_final: bool,
}

impl Seen {
    /// Lo nuevo desde la última mirada: (evento, propiedades).
    fn diff(&mut self, room: &Room) -> Vec<(&'static str, Value)> {
        let mut out = vec![];
        let players = room.players().iter().filter(|p| !p.removed).count();
        let s = room.settings();
        if room.is_open() && !self.open {
            out.push((
                "night_opened",
                json!({ "mode": mode(room), "categories": s.categories, "scoring": s.scoring, "voting": s.voting, "players": players }),
            ));
        }
        // Se cerró la noche (o empezó otra): se cuenta de nuevo.
        if self.open && !room.is_open() {
            *self = Seen::default();
        }
        self.open = room.is_open();
        let started = room.history().len() + room.queue().len() > 0 && !matches!(room.phase(), Phase::Lobby);
        if started && !self.started {
            out.push(("night_started", json!({ "mode": mode(room), "players": players })));
        }
        self.started |= started;
        for h in room.history() {
            if !self.songs.insert(h.id.clone()) {
                continue;
            }
            let r = &h.reactions;
            out.push((
                "song_sung",
                json!({
                    "mode": mode(room),
                    "battle": h.battle,
                    "duet": h.singers.len() >= 2 && !h.battle,
                    "singers": h.singers.len(),
                    "skipped": h.skipped,
                    "genre": h.song.genre,
                    "duration_s": h.song.duration_s,
                    "synced_lyrics": h.song.synced_lyrics,
                    "reactions": r.fire + r.clap + r.dale + r.boo,
                    "reactions_fire": r.fire, "reactions_clap": r.clap, "reactions_dale": r.dale, "reactions_boo": r.boo,
                    "players": players,
                }),
            ));
        }
        if matches!(room.phase(), Phase::Awards { .. }) && !self.awards {
            self.awards = true;
            out.push(("awards_started", json!({ "players": players, "songs": room.history().len() })));
        }
        match room.trivia() {
            Some(g) if g.stage == taki_core::trivia::TriviaStage::Final && !self.trivia_final => {
                self.trivia_final = true;
                out.push((
                    "trivia_finished",
                    json!({ "questions": g.results.len(), "total": g.total, "teams": g.teams.len(), "versus": g.settings.versus }),
                ));
            }
            Some(g) if g.stage != taki_core::trivia::TriviaStage::Final => self.trivia_final = false,
            _ => {}
        }
        out
    }
}

/// Campos que pueden llevar nombres, títulos, rutas o claves: no salen.
const PRIVATE_FIELDS: &[&str] = &[
    "player",
    "name",
    "title",
    "artist",
    "by",
    "from",
    "to",
    "singer",
    "host",
    "addr",
    "input",
    "audio",
    "path",
    "file",
    "dir",
    "url",
    "query",
    "q",
    "key",
    "token",
    "host_token",
    "team",
    "nominee",
    "lyrics",
    "line",
    "text",
    "album",
    "who",
    "partner",
    "join_url",
    "secure_join_url",
    "web",
    "output",
];

fn otlp_record(e: &taki_logging::LogEntry) -> Value {
    let mut attrs = vec![kv("log.target", &e.target), kv("log.source", &e.source)];
    for (k, v) in &e.fields {
        if !PRIVATE_FIELDS.contains(&k.as_str()) {
            attrs.push(kv(k, &scrub(v)));
        }
    }
    let ns = chrono::DateTime::parse_from_rfc3339(&e.ts)
        .map(|t| t.timestamp_nanos_opt().unwrap_or(0))
        .unwrap_or_else(|_| chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0));
    json!({
        "timeUnixNano": ns.to_string(),
        "severityNumber": if e.level == "ERROR" { 17 } else { 13 },
        "severityText": e.level,
        "body": { "stringValue": scrub(&e.message) },
        "attributes": attrs,
    })
}

fn otlp_body(install_id: &str, records: &[Value]) -> Value {
    json!({ "resourceLogs": [{
        "resource": { "attributes": [
            kv("service.name", "taki"),
            kv("service.version", env!("CARGO_PKG_VERSION")),
            kv("os.type", std::env::consts::OS),
            kv("taki.install_id", install_id),
        ]},
        "scopeLogs": [{ "scope": { "name": "taki" }, "logRecords": records }],
    }]})
}

fn kv(k: &str, v: &str) -> Value {
    json!({ "key": k, "value": { "stringValue": v } })
}

/// Quita de un texto lo que diga quién es o dónde vive: la carpeta del
/// usuario, direcciones IP y correos.
pub fn scrub(s: &str) -> String {
    let mut out = s.to_string();
    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        if home.len() > 3 {
            out = out.replace(&home, "~");
        }
    }
    for root in ["/Users/", "/home/", "C:\\Users\\", "C:/Users/"] {
        out = hide_user_dir(&out, root);
    }
    let words: Vec<String> = out
        .split(' ')
        .map(|w| {
            if let Some((a, b)) = w.split_once('@') {
                if !a.is_empty() && b.contains('.') && !b.starts_with('.') {
                    return "<correo>".to_string();
                }
            }
            w.to_string()
        })
        .collect();
    hide_ipv4(&words.join(" "))
}

/// `/Users/ana/Music` → `/Users/~/Music`.
fn hide_user_dir(s: &str, root: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find(root) {
        out.push_str(&rest[..i + root.len()]);
        let after = &rest[i + root.len()..];
        let end = after.find(['/', '\\', ' ', '"', '\'']).unwrap_or(after.len());
        out.push('~');
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

/// Cambia cada IPv4 (`192.168.1.24`) por `<ip>`.
fn hide_ipv4(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < b.len() {
        if b[i].is_ascii_digit() && (i == 0 || !(b[i - 1].is_ascii_alphanumeric() || b[i - 1] == b'.')) {
            // ¿Cuatro grupos de 1 a 3 cifras separados por puntos?
            let (mut j, mut groups) = (i, 0);
            loop {
                let start = j;
                while j < b.len() && b[j].is_ascii_digit() && j - start < 4 {
                    j += 1;
                }
                let len = j - start;
                if len == 0 || len > 3 {
                    break;
                }
                groups += 1;
                if groups == 4 || j >= b.len() || b[j] != b'.' {
                    break;
                }
                j += 1;
            }
            let ends_clean = j >= b.len() || !(b[j].is_ascii_alphanumeric());
            if groups == 4 && ends_clean {
                out.push_str("<ip>");
                i = j;
                continue;
            }
        }
        let ch = s[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use taki_core::room::Actor;
    use taki_core::{Character, ItemStatus, Song};

    fn song(id: &str) -> Song {
        Song {
            id: id.into(),
            title: "Secreta".into(),
            artist: "Nadie".into(),
            duration_s: 200,
            has_lyrics: true,
            synced_lyrics: true,
            has_instrumental: false,
            genre: Some("salsa".into()),
            genre_label: None,
            year: None,
            album: None,
            cover: None,
            style: None,
            voices: vec![],
        }
    }

    fn accepted() -> Arc<Terms> {
        Arc::new(Terms::load(None))
    }

    fn on() -> Telemetry {
        Telemetry::new(Some(Sink { key: "phc_x".into(), host: "http://127.0.0.1:9".into() }), accepted(), "compu-1".into(), false)
    }

    #[test]
    fn sin_terminos_no_se_anota_nada() {
        let dir = tempfile::tempdir().unwrap();
        let terms = Arc::new(Terms::load(Some(dir.path().join("t.json"))));
        let t = Telemetry::new(Some(Sink { key: "phc_x".into(), host: "h".into() }), terms.clone(), "c".into(), false);
        t.capture("app_started", json!({}));
        assert!(t.pending().is_empty());
        terms.accept(crate::terms::VERSION).unwrap();
        t.capture("app_started", json!({}));
        assert_eq!(t.pending().len(), 1);
    }

    #[test]
    fn la_noche_se_cuenta_sin_nombres_ni_titulos() {
        let t = on();
        let mut r = Room::new("LUNA");
        let (a, _) = r.join("Ana", "#FF4FA3", Character::Oso, 1).unwrap();
        r.join("Diego", "#3FD8FF", Character::Zorro, 2).unwrap();
        let tok = r.host_token().to_string();
        r.claim_host(&a.id, &tok).unwrap();
        t.observe(&r);
        r.open_room(Actor::Player(&a.id)).unwrap();
        let item = r.add_item(Actor::Player(&a.id), song("s1"), ItemStatus::Ready, None).unwrap();
        r.start_night(Actor::Player(&a.id), 10).unwrap();
        t.observe(&r);
        r.ready(&a.id).unwrap();
        r.song_ended(&item, 20);
        t.observe(&r);
        t.observe(&r);
        let ev = t.pending();
        let names: Vec<&str> = ev.iter().map(|e| e["event"].as_str().unwrap()).collect();
        assert_eq!(names, ["night_opened", "night_started", "song_sung"], "cada cosa una sola vez");
        let sung = &ev[2]["properties"];
        assert_eq!(sung["genre"], "salsa");
        assert_eq!(sung["mode"], "free");
        assert_eq!(sung["players"], 2);
        assert_eq!(ev[0]["distinct_id"], "compu-1");
        let all = serde_json::to_string(&ev).unwrap();
        for private in ["Ana", "Diego", "Secreta", "Nadie"] {
            assert!(!all.contains(private), "no debe salir «{private}»: {all}");
        }
    }

    #[test]
    fn el_latido_cuenta_solo_a_los_conectados() {
        let mut r = Room::new("LUNA");
        assert!(heartbeat(&r).is_none(), "sala vacía: no late");
        let (a, _) = r.join("Ana", "#FF4FA3", Character::Oso, 1).unwrap();
        r.join("Diego", "#3FD8FF", Character::Zorro, 2).unwrap();
        r.set_connected(&a.id, false);
        let hb = heartbeat(&r).unwrap();
        assert_eq!(hb["players"], 1);
        assert_eq!(hb["phase"], "lobby");
    }

    #[test]
    fn los_logs_salen_limpios() {
        let s = scrub("no pude abrir /Users/ana/Music/x.m4a desde 192.168.1.24:7801 (ana@correo.com) v1.2.3");
        assert_eq!(s, "no pude abrir /Users/~/Music/x.m4a desde <ip>:7801 <correo> v1.2.3");
        assert_eq!(scrub("C:\\Users\\Ana\\taki"), "C:\\Users\\~\\taki");
        assert_eq!(scrub("versión 0.2.2 y 10.0"), "versión 0.2.2 y 10.0");
        let mut fields = std::collections::BTreeMap::new();
        fields.insert("player".into(), "Ana".into());
        fields.insert("error".into(), "falló en 10.0.0.5".into());
        let e = taki_logging::LogEntry {
            seq: 1,
            ts: "2026-12-24T10:00:00-05:00".into(),
            level: "ERROR".into(),
            source: "server".into(),
            target: "taki_server::ws".into(),
            message: "algo".into(),
            fields,
        };
        let rec = serde_json::to_string(&otlp_record(&e)).unwrap();
        assert!(!rec.contains("Ana") && rec.contains("falló en <ip>") && rec.contains("\"severityNumber\":17"), "{rec}");
    }

    #[test]
    fn la_clave_sale_del_env() {
        assert_eq!(parse_dotenv("A=1\nPOSTHOG_API_KEY=phc_abc\n", "POSTHOG_API_KEY").as_deref(), Some("phc_abc"));
        assert_eq!(parse_dotenv("export POSTHOG_API_KEY=\"phc_q\"", "POSTHOG_API_KEY").as_deref(), Some("phc_q"));
        assert_eq!(parse_dotenv("OTRA=1", "POSTHOG_API_KEY"), None);
        assert!(sink_from_env(false).is_none(), "en las pruebas va apagado");
    }

    /// Contra el PostHog de verdad: `POSTHOG_API_KEY=phc_… cargo test -p taki-server posthog_real -- --ignored`.
    /// Manda un evento `taki_test` y un aviso de log marcados como prueba.
    #[tokio::test]
    #[ignore]
    async fn posthog_real_recibe_eventos_y_logs() {
        let key = std::env::var("POSTHOG_API_KEY").expect("falta POSTHOG_API_KEY");
        let t = Telemetry::new(Some(Sink { key, host: DEFAULT_HOST.into() }), accepted(), "taki-prueba-dev".into(), true);
        t.capture("taki_test", json!({ "test": true }));
        let e = taki_logging::LogEntry {
            seq: 1,
            ts: chrono::Local::now().to_rfc3339(),
            level: "WARN".into(),
            source: "server".into(),
            target: "taki_server::prueba".into(),
            message: "aviso de prueba desde /Users/ana en 192.168.1.24".into(),
            fields: Default::default(),
        };
        t.log(&e);
        t.flush(&reqwest::Client::new()).await;
        assert!(t.pending().is_empty(), "PostHog no aceptó los eventos");
        assert!(t.logs.lock().unwrap().is_empty(), "PostHog no aceptó los logs");
    }

    #[test]
    fn la_cola_no_crece_sin_limite() {
        let mut q = vec![];
        push_capped(&mut q, (0..MAX_QUEUE + 5).map(|i| json!(i)).collect());
        assert_eq!(q.len(), MAX_QUEUE);
        assert_eq!(q[0], json!(5), "se pierden los más viejos");
    }
}
