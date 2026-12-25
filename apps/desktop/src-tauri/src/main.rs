//! Taki para Mac y Windows. Al abrir:
//! 1. Prende los logs (carpeta de datos del sistema → `logs/`).
//! 2. Arranca el servidor (Doctor, actualización de yt-dlp, puerto 7777).
//! 3. Abre una ventana con la pantalla de la TV.
//!
//! Si algo falla al arrancar, la ventana muestra el error y dónde están los logs.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// Página que se abre si el servidor no arranca. Va como URL `data:`, así que se
/// codifica entera: sin eso el `#` de los colores corta la URL (el resto queda como
/// fragmento) y la ventana sale en blanco.
fn error_page(error: &str, logs: &str) -> String {
    let html = format!(
        "<!doctype html><meta charset=utf-8><body style='background:#0B0A14;color:#F4F2FF;font:18px system-ui;padding:40px'>\
         <h1>Taki no pudo arrancar</h1><p>{}</p><p>Los logs están en <code>{}</code>. Mándale esa carpeta al desarrollador.</p></body>",
        escape_html(error),
        escape_html(logs)
    );
    format!("data:text/html;charset=utf-8,{}", percent_encode(&html))
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn percent_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn main() {
    let paths = taki_media::Paths::from_env();
    let _ = paths.ensure();
    let _guard = taki_logging::init(taki_logging::LogConfig {
        log_dir: paths.logs(),
        app_version: taki_server::VERSION.into(),
        git_commit: taki_server::GIT_COMMIT.into(),
        filter: None,
        keep_days: 14,
        buffer_capacity: 5000,
    })
    .map_err(|e| eprintln!("no se pudieron iniciar los logs: {e:#}"))
    .ok();

    tauri::Builder::default()
        .setup(move |app| {
            let web_dir = app.path().resource_dir().ok().map(|d| d.join("web")).filter(|d| d.join("index.html").is_file()).or_else(taki_server::find_web_dir);
            let port = std::env::var("TAKI_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7777);
            let cfg = taki_server::Config { port, demo: std::env::var("TAKI_DEMO").is_ok_and(|v| v == "1"), paths: paths.clone(), web_dir, auto_update: true };
            let url = match tauri::async_runtime::block_on(taki_server::start(cfg)) {
                Ok(r) => format!("http://localhost:{}/tv", r.addr.port()),
                Err(e) => {
                    tracing::error!(error = %format!("{e:#}"), "Taki no pudo arrancar");
                    error_page(&format!("{e:#}"), &paths.logs().display().to_string())
                }
            };
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse()?))
                .title("Taki")
                .inner_size(1280.0, 760.0)
                .min_inner_size(960.0, 600.0)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(error = %e, "la ventana de Taki se cerró con error");
            std::process::exit(1);
        });
}

#[cfg(test)]
mod tests {
    use super::error_page;

    #[test]
    fn error_page_survives_as_a_url() {
        let url = error_page("Otro programa ya usa el puerto 7777 <ojo> & más", "C:\\Users\\Cris\\Taki\\logs");
        let body = url.strip_prefix("data:text/html;charset=utf-8,").unwrap();
        // Nada que una URL trate distinto: ni `#` (fragmento), ni espacios, ni comillas.
        assert!(body.bytes().all(|b| b.is_ascii_alphanumeric() || b"%-_.~".contains(&b)), "{body}");
        let parsed: tauri::Url = url.parse().unwrap();
        assert!(parsed.fragment().is_none());
        let decoded = percent_decode(body);
        assert!(decoded.contains("background:#0B0A14"));
        assert!(decoded.contains("&lt;ojo&gt; &amp; más"));
        assert!(decoded.contains("C:\\Users\\Cris\\Taki\\logs"));
    }

    fn percent_decode(s: &str) -> String {
        let b = s.as_bytes();
        let mut out = Vec::new();
        let mut i = 0;
        while i < b.len() {
            if b[i] == b'%' {
                out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap());
                i += 3;
            } else {
                out.push(b[i]);
                i += 1;
            }
        }
        String::from_utf8(out).unwrap()
    }
}
