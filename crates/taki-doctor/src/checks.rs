use crate::{Check, DoctorCtx, Status};
use std::time::Duration;
use taki_media::tools::{self, Tool};

const T: Duration = Duration::from_secs(5);

/// Versión más nueva de yt-dlp, leída de la redirección de GitHub
/// (`/releases/latest/download/X` → `/releases/download/<versión>/X`).
/// No usa la API, así que no tiene límite de consultas.
pub async fn latest_ytdlp(http: &reqwest::Client) -> anyhow::Result<String> {
    let url = std::env::var("TAKI_YTDLP_LATEST_URL")
        .unwrap_or_else(|_| "https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS".into());
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(T).build().unwrap_or_else(|_| http.clone());
    let res = client.head(url).send().await?;
    let loc = res
        .headers()
        .get("location")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| anyhow::anyhow!("GitHub no respondió con la versión (HTTP {})", res.status()))?;
    tag_from_location(loc).ok_or_else(|| anyhow::anyhow!("no entendí la versión en {loc}"))
}

pub fn tag_from_location(loc: &str) -> Option<String> {
    let after = loc.split("/releases/download/").nth(1)?;
    Some(after.split('/').next()?.to_string()).filter(|s| !s.is_empty())
}

pub async fn ytdlp(ctx: &DoctorCtx) -> Check {
    let title = "yt-dlp (bajar de YouTube)";
    if ctx.demo {
        return Check::new("ytdlp", title, Status::Info, "Modo demo: no hace falta");
    }
    let Some(exe) = tools::find(Tool::YtDlp, &ctx.paths.bin()) else {
        return Check::new("ytdlp", title, Status::Error, "No está instalado. Sin esto no se pueden bajar canciones.")
            .blocking()
            .with_fix("install-ytdlp", "Instalar");
    };
    let current = match tools::version(Tool::YtDlp, &exe).await {
        Ok(v) => v,
        Err(e) => {
            return Check::new("ytdlp", title, Status::Error, format!("Está en {} pero no arranca: {e}", exe.display()))
                .blocking()
                .with_fix("install-ytdlp", "Reinstalar");
        }
    };
    match latest_ytdlp(&ctx.http).await {
        Ok(latest) if latest != current && latest.as_str() > current.as_str() => Check::new(
            "ytdlp",
            title,
            Status::Warn,
            format!("Versión {current}, hay una nueva ({latest}). YouTube cambia seguido: conviene actualizar."),
        )
        .with_fix("install-ytdlp", "Actualizar"),
        Ok(_) => Check::new("ytdlp", title, Status::Ok, format!("Versión {current} (la más nueva)")),
        Err(e) => {
            tracing::debug!(error = %e, "no se pudo consultar la última versión de yt-dlp");
            Check::new("ytdlp", title, Status::Ok, format!("Versión {current} (no pude comprobar si hay una más nueva)"))
        }
    }
}

pub async fn ffmpeg(ctx: &DoctorCtx) -> Check {
    let title = "ffmpeg (quitar la voz)";
    if ctx.demo {
        return Check::new("ffmpeg", title, Status::Info, "Modo demo: no hace falta");
    }
    match tools::find(Tool::Ffmpeg, &ctx.paths.bin()) {
        None => Check::new("ffmpeg", title, Status::Warn, "No está instalado: las canciones sonarán con la voz original.")
            .with_fix("install-ffmpeg", "Instalar"),
        Some(exe) => match tools::version(Tool::Ffmpeg, &exe).await {
            Ok(v) => Check::new("ffmpeg", title, Status::Ok, format!("Versión {v}")),
            Err(e) => Check::new("ffmpeg", title, Status::Warn, format!("No arranca: {e}")).with_fix("install-ffmpeg", "Reinstalar"),
        },
    }
}

pub async fn data_dir(ctx: &DoctorCtx) -> Check {
    let title = "Carpeta de Taki";
    let dir = ctx.paths.data.clone();
    let probe = dir.join(".write-test");
    let res = ctx.paths.ensure().and_then(|_| std::fs::write(&probe, b"ok")).and_then(|_| std::fs::remove_file(&probe));
    match res {
        Ok(()) => Check::new("data_dir", title, Status::Ok, dir.display().to_string()),
        Err(e) => Check::new("data_dir", title, Status::Error, format!("No se puede escribir en {}: {e}", dir.display())).blocking(),
    }
}

pub async fn disk(ctx: &DoctorCtx) -> Check {
    let title = "Espacio en disco";
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let data = ctx.paths.data.canonicalize().unwrap_or_else(|_| ctx.paths.data.clone());
    let best = disks.list().iter().filter(|d| data.starts_with(d.mount_point())).max_by_key(|d| d.mount_point().as_os_str().len());
    let Some(d) = best else { return Check::new("disk", title, Status::Info, "No pude medir el espacio libre") };
    let free_gb = d.available_space() as f64 / 1e9;
    let detail = format!("{free_gb:.1} GB libres (cada canción ocupa ~5 MB)");
    if free_gb < 0.2 {
        Check::new("disk", title, Status::Error, detail).blocking()
    } else if free_gb < 1.0 {
        Check::new("disk", title, Status::Warn, detail)
    } else {
        Check::new("disk", title, Status::Ok, detail)
    }
}

/// Dirección por la que entran los celulares: `TAKI_PUBLIC_HOST` (si está
/// definida, por ejemplo en Docker) o la IP de esta compu en la red local.
pub fn public_host() -> Option<String> {
    match std::env::var("TAKI_PUBLIC_HOST") {
        Ok(h) if !h.trim().is_empty() => Some(h.trim().to_string()),
        _ => lan_ip().map(|i| i.to_string()),
    }
}

/// Dirección para escribir en el navegador de una TV (Android TV, Smart TV): siempre
/// una IP de la red. `localhost` apunta a la propia TV, y un nombre como `taki.local`
/// depende del DNS de cada casa, así que no se sugiere.
pub fn tv_host(public: Option<&str>, lan: Option<std::net::IpAddr>) -> Option<String> {
    let usable = |ip: &std::net::IpAddr| !ip.is_loopback() && !ip.is_unspecified();
    match public.and_then(|h| h.parse::<std::net::IpAddr>().ok()).filter(usable) {
        Some(ip) => Some(ip.to_string()),
        None => lan.filter(usable).map(|ip| ip.to_string()),
    }
}

/// IP de esta compu en la red local.
pub fn lan_ip() -> Option<std::net::IpAddr> {
    // No manda nada: solo le pregunta al sistema qué interfaz usaría.
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.168.1.1:80").or_else(|_| s.connect("8.8.8.8:80")).ok()?;
    Some(s.local_addr().ok()?.ip()).filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

pub async fn lan(ctx: &DoctorCtx) -> Check {
    let title = "Red WiFi";
    match public_host() {
        Some(h) => Check::new("lan", title, Status::Ok, format!("Los celulares entran por http://{h}:{}", ctx.port)),
        None => Check::new("lan", title, Status::Error, "No encuentro una red. Conecta la compu al mismo WiFi que los celulares."),
    }
}

async fn reachable(http: &reqwest::Client, url: &str) -> Result<(), String> {
    match http.get(url).timeout(T).send().await {
        Ok(r) if r.status().is_success() || r.status().as_u16() == 204 => Ok(()),
        Ok(r) => Err(format!("respondió HTTP {}", r.status())),
        Err(e) => Err(if e.is_timeout() { "no respondió en 5 s".into() } else { e.to_string() }),
    }
}

pub async fn internet(ctx: &DoctorCtx) -> Check {
    let title = "Internet (YouTube)";
    if ctx.demo {
        return Check::new("internet", title, Status::Info, "Modo demo: no hace falta");
    }
    match reachable(&ctx.http, "https://www.youtube.com/generate_204").await {
        Ok(()) => Check::new("internet", title, Status::Ok, "YouTube responde"),
        Err(e) => {
            Check::new("internet", title, Status::Warn, format!("No llego a YouTube ({e}). Solo se podrán cantar canciones ya bajadas."))
        }
    }
}

pub async fn lyrics(ctx: &DoctorCtx) -> Check {
    let title = "Letras (LRCLIB)";
    if ctx.demo {
        return Check::new("lyrics", title, Status::Info, "Modo demo: letras incluidas");
    }
    match reachable(&ctx.http, "https://lrclib.net/api/search?q=camisa%20negra").await {
        Ok(()) => Check::new("lyrics", title, Status::Ok, "LRCLIB responde"),
        Err(e) => {
            Check::new("lyrics", title, Status::Warn, format!("No llego a lrclib.net ({e}). Las canciones nuevas saldrán sin letra."))
        }
    }
}

pub async fn port(ctx: &DoctorCtx) -> Check {
    let title = "Puerto";
    if ctx.server_running {
        return Check::new("port", title, Status::Ok, format!("Taki está escuchando en el puerto {}", ctx.port));
    }
    match std::net::TcpListener::bind(("0.0.0.0", ctx.port)) {
        Ok(_) => Check::new("port", title, Status::Ok, format!("El puerto {} está libre", ctx.port)),
        // Ocupado… ¿por el mismo Taki? Entonces está bien: ya está abierto.
        Err(_) if taki_answers(&ctx.http, ctx.port).await => {
            Check::new("port", title, Status::Ok, format!("Taki ya está abierto en el puerto {}", ctx.port))
        }
        Err(e) => Check::new(
            "port",
            title,
            Status::Error,
            format!("El puerto {} está ocupado ({e}). ¿Taki ya está abierto? Cierra la otra ventana o usa TAKI_PORT.", ctx.port),
        )
        .blocking(),
    }
}

/// ¿Quien escucha en ese puerto es Taki? (su `/api/health` dice la versión).
async fn taki_answers(http: &reqwest::Client, port: u16) -> bool {
    let url = format!("http://127.0.0.1:{port}/api/health");
    match http.get(url).timeout(Duration::from_secs(2)).send().await {
        Ok(r) if r.status().is_success() => {
            r.json::<serde_json::Value>().await.map(|v| v.get("version").is_some() && v.get("ok").is_some()).unwrap_or(false)
        }
        _ => false,
    }
}

/// Cosas que llegan en próximas versiones o consejos según el sistema.
pub fn later() -> Vec<Check> {
    let mut v = vec![];
    if cfg!(any(target_os = "macos", target_os = "windows")) {
        v.push(Check::new(
            "firewall",
            "Firewall",
            Status::Info,
            "Si los celulares no cargan la página, permite «Taki» en el firewall cuando el sistema lo pregunte.",
        ));
    }
    v
}

/// Letra con IA cuando LRCLIB no la tiene: Groq (nube) o whisper.cpp (local).
/// whisper.cpp hace falta aunque esté Groq: escucha la voz separada para elegir
/// la versión de la letra que calza y dejarla a tiempo.
pub fn ai_lyrics(ctx: &DoctorCtx) -> Check {
    let title = "Letras con IA";
    if ctx.demo {
        return Check::new("ai-lyrics", title, Status::Info, "Modo demo: letras incluidas");
    }
    let whisper = taki_media::transcribe::LocalWhisper::find(&ctx.paths.bin()).is_some();
    let (status, msg) = ai_lyrics_status(taki_media::transcribe::groq_key().is_some(), taki_media::transcribe::keyring_waiting(), whisper);
    let check = Check::new("ai-lyrics", title, status, msg);
    if whisper {
        check
    } else {
        check.with_fix("install-whisper", "Instalar whisper.cpp")
    }
}

fn ai_lyrics_status(groq: bool, keyring_waiting: bool, whisper: bool) -> (Status, &'static str) {
    match (groq, keyring_waiting, whisper) {
        (true, _, true) => (Status::Ok, "Groq saca las letras que no están en LRCLIB y whisper.cpp revisa que calcen con la voz y las alinea."),
        (true, _, false) => (
            Status::Info,
            "Groq configurado: si LRCLIB no tiene la letra, la saca la IA en segundos. Instala whisper.cpp para que Taki escuche la voz y elija y alinee sola la letra que calza.",
        ),
        (false, true, _) => (
            Status::Warn,
            "No pude leer la key de Groq del llavero: si la compu muestra un aviso de Taki, toca «Permitir siempre» y vuelve a revisar.",
        ),
        (false, false, true) => {
            (Status::Ok, "whisper.cpp en esta compu: saca las letras que faltan y revisa que calcen con la voz (un par de minutos por canción).")
        }
        (false, false, false) => (
            Status::Info,
            "Sin IA: las canciones que no estén en LRCLIB salen sin letra. Pon una key gratis de Groq aquí abajo o instala whisper.cpp (también elige y alinea sola la letra que calza).",
        ),
    }
}

#[cfg(test)]
mod ai_lyrics_tests {
    use super::*;

    #[test]
    fn whisper_is_offered_even_with_groq() {
        // Con Groq y sin whisper.cpp no había cómo instalarlo, y sin él no se revisa ninguna letra.
        let (status, msg) = ai_lyrics_status(true, false, false);
        assert_eq!(status, Status::Info);
        assert!(msg.contains("Instala whisper.cpp"), "{msg}");
        assert_eq!(ai_lyrics_status(true, false, true).0, Status::Ok);
        assert_eq!(ai_lyrics_status(false, true, false).0, Status::Warn);
    }
}

/// Quitar la voz con IA: la pista sin voz sale limpia y la guía de tono sigue solo a la voz.
pub fn separator(ctx: &DoctorCtx) -> Check {
    let title = "Quitar la voz con IA";
    if ctx.demo {
        return Check::new("separator", title, Status::Info, "Modo demo: pistas incluidas");
    }
    if let Some(s) = taki_media::separate::Separator::find(&ctx.paths.bin()) {
        let voices = if taki_media::voices::VoiceDetector::find(&ctx.paths.bin()).is_some() {
            " También reconoce quién canta cada línea en canciones de varios artistas."
        } else {
            " Para reconocer quién canta cada línea en los dúos, vuelve a tocar «Instalar separación de voz»."
        };
        return Check::new(
            "separator",
            title,
            Status::Ok,
            format!(
                "Listo ({}). Las canciones quedan listas al toque y la IA les quita la voz en segundo plano (~1 min cada una).{voices}",
                s.model()
            ),
        );
    }
    Check::new(
        "separator",
        title,
        Status::Info,
        "Sin IA la voz se quita con un filtro simple: suena robótica y se oye la voz de fondo. Instálala para que salga limpia (baja ~2 GB).",
    )
    .with_fix("install-separator", "Instalar separación de voz")
}

pub fn mic(ctx: &DoctorCtx) -> Check {
    let title = "Celular como micrófono";
    match ctx.https_port {
        Some(p) => Check::new(
            "mic",
            title,
            Status::Ok,
            format!("Por HTTPS (puerto {p}). La primera vez el celular dice «La conexión no es privada»: toca «Avanzado» y «Continuar»."),
        ),
        None if ctx.server_running => Check::new(
            "mic",
            title,
            Status::Warn,
            "No se pudo abrir HTTPS: se puede cantar, pero sin puntaje de voz. Mira el detalle en Debug.",
        ),
        None => Check::new("mic", title, Status::Info, "Se activa cuando arranca el servidor."),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn tv_gets_an_ip_never_localhost_or_a_name() {
        let lan = Some("192.168.0.10".parse().unwrap());
        assert_eq!(tv_host(Some("10.0.0.5"), lan).as_deref(), Some("10.0.0.5"));
        assert_eq!(tv_host(Some("localhost"), lan).as_deref(), Some("192.168.0.10"));
        assert_eq!(tv_host(Some("127.0.0.1"), lan).as_deref(), Some("192.168.0.10"));
        assert_eq!(tv_host(Some("taki.local"), lan).as_deref(), Some("192.168.0.10"));
        assert_eq!(tv_host(None, lan).as_deref(), Some("192.168.0.10"));
        assert_eq!(tv_host(Some("localhost"), None), None);
        assert_eq!(tv_host(None, Some("127.0.0.1".parse().unwrap())), None);
    }

    use super::*;

    #[test]
    fn reads_tag_from_redirect() {
        assert_eq!(
            tag_from_location("https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/SHA2-256SUMS").as_deref(),
            Some("2026.12.12")
        );
        assert_eq!(tag_from_location("https://example.com/"), None);
    }
}
