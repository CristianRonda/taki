//! Taki para Mac, Windows y Linux. Al abrir:
//! 1. Prende los logs (carpeta de datos del sistema → `logs/`).
//! 2. Arranca el servidor (Doctor, actualización de yt-dlp, puerto 7777).
//! 3. Abre una ventana con la pantalla de la TV.
//! 4. Pone a Taki en la bandeja del sistema (la barra de menú en la Mac, junto al
//!    reloj en Windows y Linux).
//!
//! Cerrar la ventana no apaga Taki: el servidor sigue para la TV en el navegador o en
//! un Android TV y para los celulares. Se apaga con «Salir de Taki» en la bandeja.
//!
//! Si algo falla al arrancar, la ventana muestra el error y dónde están los logs.
//!
//! `Taki mcp` no abre nada de eso: es el servidor MCP para agentes (ver
//! `taki_server::mcp`), así quien solo instaló la app no necesita el comando `taki`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::atomic::{AtomicU16, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Puerto del servidor, o 0 si no arrancó (ahí cerrar la ventana sí cierra Taki: no
/// hay nada corriendo que valga la pena dejar abierto).
static PORT: AtomicU16 = AtomicU16::new(0);

fn show_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn open_browser() {
    let port = PORT.load(Ordering::Relaxed);
    if let Err(e) = taki_doctor::open_in_browser(&format!("http://localhost:{port}/tv")) {
        tracing::error!(error = %format!("{e:#}"), "no se pudo abrir el navegador desde la bandeja");
    }
}

/// El ícono de la bandeja: avisa que Taki sigue corriendo y deja volver o salir.
fn tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir Taki", true, None::<&str>)?;
    let browser = MenuItem::with_id(app, "browser", "Abrir la TV en el navegador", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Salir de Taki", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &browser, &quit])?;
    let mut b = TrayIconBuilder::with_id("taki")
        .tooltip("Taki está corriendo")
        .menu(&menu)
        // En Windows y Linux un clic abre la ventana; el menú sale con el clic derecho.
        // En la Mac la costumbre es que el clic muestre el menú.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_window(app),
            "browser" => open_browser(),
            "quit" => {
                tracing::info!("salir desde la bandeja");
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                if !cfg!(target_os = "macos") {
                    show_window(tray.app_handle());
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    Ok(())
}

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

/// `Taki mcp`: un agente (Claude, Codex…) lo abre y conversa por stdio con el Taki
/// que ya está abierto. Devuelve el código de salida.
fn run_mcp() -> i32 {
    let port = std::env::var("TAKI_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7777);
    let r = tauri::async_runtime::block_on(async { taki_server::mcp::serve_stdio(taki_server::mcp::Http::new(port)?).await });
    match r {
        Ok(()) => 0,
        Err(e) => {
            // stdout es del protocolo: el error va por stderr, que el agente muestra.
            eprintln!("Taki MCP se cerró: {e:#}");
            1
        }
    }
}

fn main() {
    // Antes de los logs y de la instancia única: si no, esta copia solo mostraría la
    // ventana de la que ya está abierta y el agente se quedaría sin respuesta.
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        std::process::exit(run_mcp());
    }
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
        // Con Taki escondido en la bandeja es fácil abrirlo otra vez desde el menú Inicio:
        // la segunda copia no arranca (chocaría por el puerto 7777) y muestra la ventana de la primera.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_window(app)))
        .setup(move |app| {
            let web_dir = app
                .path()
                .resource_dir()
                .ok()
                .map(|d| d.join("web"))
                .filter(|d| d.join("index.html").is_file())
                .or_else(taki_server::find_web_dir);
            let port = std::env::var("TAKI_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7777);
            let cfg = taki_server::Config {
                port,
                demo: std::env::var("TAKI_DEMO").is_ok_and(|v| v == "1"),
                paths: paths.clone(),
                web_dir,
                auto_update: true,
            };
            let url = match tauri::async_runtime::block_on(taki_server::start(cfg)) {
                Ok(r) => {
                    PORT.store(r.addr.port(), Ordering::Relaxed);
                    // `app=1`: la web sabe que está en la ventana de Taki y ofrece abrir el navegador.
                    format!("http://localhost:{}/tv?app=1", r.addr.port())
                }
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
            if PORT.load(Ordering::Relaxed) != 0 {
                tray(app)?;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Cerrar la ventana la esconde: Taki sigue en la bandeja.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if PORT.load(Ordering::Relaxed) != 0 {
                    api.prevent_close();
                    let _ = window.hide();
                    tracing::info!("ventana cerrada: Taki sigue en la bandeja");
                }
            }
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(error = %e, "la ventana de Taki se cerró con error");
            std::process::exit(1);
        })
        .run(|app, event| {
            // Mac: un clic en el ícono del Dock vuelve a mostrar la ventana escondida.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                show_window(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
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
